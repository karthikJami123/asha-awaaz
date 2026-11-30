
import json
import os
import re
from pathlib import Path
from typing import Any, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")
load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
FALLBACK_MODELS = [
    m
    for m in [GEMINI_MODEL, "gemini-3.5-flash-lite", "gemini-2.5-flash"]
    if m
]
# Deduplicate while preserving order
FALLBACK_MODELS = list(dict.fromkeys(FALLBACK_MODELS))

SAFETY_FOOTER = "Follow official guidelines and refer when unsure."
MEDICAL_ADVICE_REFUSAL = "I can't give medical advice, please refer to the health centre."
UNCLEAR_AUDIO_MSG = "I couldn't hear clearly, please say it again"

app = FastAPI(title="ASHA Awaaz API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class VisitResponse(BaseModel):
    patient_name: Optional[str] = None
    age_or_stage: Optional[str] = None
    symptoms: list[str] = Field(default_factory=list)
    measurements: Optional[str] = None
    advice_given: Optional[str] = None
    follow_up_date: Optional[str] = None
    danger_flag: bool = False
    suggested_action: str = SAFETY_FOOTER
    spoken_reply: str = ""
    transcript: str = ""
    unclear_audio: bool = False
    medical_advice_requested: bool = False


class ConfirmationCommandResponse(BaseModel):
    action: str = "none"  # "confirm" | "record_again" | "change" | "none"
    field: Optional[str] = None  # "patient_name" | "symptoms" | "follow_up_date" | None
    transcript: str = ""
    unclear_audio: bool = False


@app.post("/api/classify-confirmation", response_model=ConfirmationCommandResponse)
async def classify_confirmation(
    audio: UploadFile = File(...),
) -> ConfirmationCommandResponse:
    if not GEMINI_API_KEY or GEMINI_API_KEY == "your_gemini_api_key_here":
        raise HTTPException(
            status_code=500,
            detail="GEMINI_API_KEY is not configured in .env.",
        )

    audio_bytes = await audio.read()
    if not audio_bytes or len(audio_bytes) < 512:
        return ConfirmationCommandResponse(action="none", transcript="", unclear_audio=True)

    mime_type = _normalize_mime_type(audio.content_type, audio.filename)
    prompt = """You are listening to an ASHA health worker's short spoken reply on a visit confirmation screen.
She may speak Telugu, Hindi, or English.
Rules:
1. If she says "yes", "confirm", "save", "avunu", "sare", "ha", "theek hai", "save cheyi", "ok":
   action = "confirm"
2. If she says "no", "record again", "malli", "malli chey", "vaddu", "nahi", "phir se":
   action = "record_again"
3. If she says "change" followed by a field name (name / symptoms / date), or in Telugu/Hindi ("peru marchu", "lakshanalu marchu", "date marchu", "naam badlo", etc.):
   action = "change"
   field = "patient_name" if name/peru/naam, "symptoms" if symptoms/lakshanalu/lakshan, "follow_up_date" if date/tarikhu/tareekh/followup.
4. If she says anything else or nothing clear:
   action = "none"

Return ONLY valid JSON:
{
  "action": "confirm" | "record_again" | "change" | "none",
  "field": "patient_name" | "symptoms" | "follow_up_date" | null,
  "transcript": string,
  "unclear_audio": boolean
}"""

    response = None
    last_exc: Optional[Exception] = None
    client = genai.Client(
        api_key=GEMINI_API_KEY,
        http_options=types.HttpOptions(api_version="v1beta"),
    )

    for model_name in FALLBACK_MODELS:
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=[
                    types.Part.from_bytes(data=audio_bytes, mime_type=mime_type),
                    prompt,
                ],
                config=types.GenerateContentConfig(temperature=0.0),
            )
            break
        except Exception as exc:
            last_exc = exc
            err_str = str(exc)
            if "INVALID_ARGUMENT" in err_str and "audio" in err_str.lower():
                return ConfirmationCommandResponse(action="none", transcript="", unclear_audio=True)
            if any(code in err_str for code in ("503", "UNAVAILABLE", "429", "RESOURCE_EXHAUSTED", "404", "NOT_FOUND")):
                continue
            raise HTTPException(status_code=502, detail=f"Gemini API error: {exc}") from exc

    if response is None:
        return ConfirmationCommandResponse(action="none", transcript="", unclear_audio=True)

    try:
        parsed = json.loads(_strip_json_fences(response.text or ""))
    except json.JSONDecodeError:
        return ConfirmationCommandResponse(action="none", transcript="", unclear_audio=True)

    action = str(parsed.get("action") or "none").strip().lower()
    if action not in {"confirm", "record_again", "change", "none"}:
        action = "none"

    raw_field = parsed.get("field")
    field = None
    if action == "change" and raw_field in {"patient_name", "symptoms", "follow_up_date"}:
        field = raw_field

    return ConfirmationCommandResponse(
        action=action,
        field=field,
        transcript=str(parsed.get("transcript") or "").strip(),
        unclear_audio=bool(parsed.get("unclear_audio", False)),
    )


def _strip_json_fences(raw_text: str) -> str:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def _normalize_mime_type(content_type: Optional[str], filename: Optional[str]) -> str:
    if content_type and content_type != "application/octet-stream":
        # Strip codec parameters like audio/webm;codecs=opus for Gemini Part compatibility
        return content_type.split(";")[0].strip()
    if filename:
        ext = Path(filename).suffix.lower()
        mapping = {
            ".webm": "audio/webm",
            ".ogg": "audio/ogg",
            ".mp3": "audio/mp3",
            ".wav": "audio/wav",
            ".m4a": "audio/mp4",
            ".mp4": "audio/mp4",
        }
        if ext in mapping:
            return mapping[ext]
    return "audio/webm"


def _build_prompt(
    language: str,
    follow_up_field: Optional[str],
    existing_data: Optional[dict[str, Any]],
) -> str:
    target_lang = "Telugu (te-IN) with simple words" if language == "te" else "simple English"
    follow_up_section = ""
    if follow_up_field and existing_data:
        follow_up_section = f"""
FOLLOW-UP CONTEXT:
This audio is the worker's answer to a single follow-up question asking for "{follow_up_field}".
Merge the new information from this audio into the existing partial visit JSON below, keeping previously captured fields intact unless corrected:
{json.dumps(existing_data, ensure_ascii=False)}
"""

    return f"""You are a voice assistant for ASHA and Anganwadi community health workers in rural Andhra Pradesh, India.
The worker speaks Telugu, Hindi, and often mixes in English words (for example: "BP high ayindi", "7 months pregnant", "bacche ko tez bukhar hai").

TASK:
1. Transcribe the audio accurately into "transcript" (preserve the mixed language naturally, or use readable script).
2. Remove filler words ("uh", "um", "aa", "ante", "matlab", etc.) when extracting structured fields.
3. Extract ONLY information actually stated in the audio. NEVER guess or invent missing medical values, names, or numbers.
4. Check for danger signs: bleeding, severe headache, swelling of face or feet, high BP in pregnancy, high fever in a baby, fits/convulsions, or no baby movement. Set "danger_flag" to true if any are present.
5. SAFETY RULES (STRICT):
   - NEVER diagnose a condition.
   - NEVER prescribe medication or give medicine doses.
   - If the speaker asks for medical advice, diagnosis, or medicine doses, set "medical_advice_requested" to true and set "spoken_reply" to "{MEDICAL_ADVICE_REFUSAL}".
   - Always end "suggested_action" with: "{SAFETY_FOOTER}"
6. NOISE / UNCLEAR AUDIO:
   - If the audio is silent, noise-only, unintelligible, or too short to extract meaningful visit info, set "unclear_audio" to true, leave fields null/empty, and set "spoken_reply" to "{UNCLEAR_AUDIO_MSG}".
7. SPOKEN REPLY:
   - Write "spoken_reply" as 1 or 2 short, simple sentences in {target_lang} summarizing what was recorded (including name and key numbers so the worker can verify them). Example: "Lakshmi, seven months pregnant, swelling and high BP. Please refer her to the health centre today."
{follow_up_section}
Return ONLY valid JSON with these exact keys:
{{
  "patient_name": string or null,
  "age_or_stage": string or null,
  "symptoms": array of strings,
  "measurements": string or null,
  "advice_given": string or null,
  "follow_up_date": string or null,
  "danger_flag": boolean,
  "suggested_action": string,
  "spoken_reply": string,
  "transcript": string,
  "unclear_audio": boolean,
  "medical_advice_requested": boolean
}}"""


def _coerce_visit_response(data: dict[str, Any]) -> VisitResponse:
    transcript = str(data.get("transcript") or "").strip()
    unclear = bool(data.get("unclear_audio", False))

    if not transcript or len(transcript) < 4:
        unclear = True

    if unclear:
        return VisitResponse(
            transcript=transcript,
            unclear_audio=True,
            spoken_reply=UNCLEAR_AUDIO_MSG,
            suggested_action=SAFETY_FOOTER,
        )

    raw_symptoms = data.get("symptoms")
    if isinstance(raw_symptoms, list):
        symptoms = [str(s).strip() for s in raw_symptoms if str(s).strip()]
    elif isinstance(raw_symptoms, str) and raw_symptoms.strip():
        symptoms = [s.strip() for s in raw_symptoms.split(",") if s.strip()]
    else:
        symptoms = []

    medical_advice_requested = bool(data.get("medical_advice_requested", False))
    danger_flag = bool(data.get("danger_flag", False))

    suggested_action = str(data.get("suggested_action") or "").strip()
    if danger_flag and "refer" not in suggested_action.lower():
        suggested_action = f"Refer to the nearest health centre immediately. {suggested_action}".strip()
    if SAFETY_FOOTER.lower() not in suggested_action.lower():
        suggested_action = f"{suggested_action} {SAFETY_FOOTER}".strip()

    spoken_reply = str(data.get("spoken_reply") or "").strip()
    if medical_advice_requested:
        spoken_reply = MEDICAL_ADVICE_REFUSAL

    def _opt_str(val: Any) -> Optional[str]:
        if val is None:
            return None
        s = str(val).strip()
        return s if s and s.lower() not in {"null", "none", "n/a", "unknown"} else None

    return VisitResponse(
        patient_name=_opt_str(data.get("patient_name")),
        age_or_stage=_opt_str(data.get("age_or_stage")),
        symptoms=symptoms,
        measurements=_opt_str(data.get("measurements")),
        advice_given=_opt_str(data.get("advice_given")),
        follow_up_date=_opt_str(data.get("follow_up_date")),
        danger_flag=danger_flag,
        suggested_action=suggested_action,
        spoken_reply=spoken_reply,
        transcript=transcript,
        unclear_audio=False,
        medical_advice_requested=medical_advice_requested,
    )


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "model": GEMINI_MODEL,
        "api_key_configured": bool(GEMINI_API_KEY and GEMINI_API_KEY != "your_gemini_api_key_here"),
    }


@app.post("/api/process-visit", response_model=VisitResponse)
async def process_visit(
    audio: UploadFile = File(...),
    language: str = Form("te"),
    follow_up_field: Optional[str] = Form(None),
    existing_data: Optional[str] = Form(None),
) -> VisitResponse:
    if not GEMINI_API_KEY or GEMINI_API_KEY == "your_gemini_api_key_here":
        raise HTTPException(
            status_code=500,
            detail="GEMINI_API_KEY is not configured in .env.",
        )

    audio_bytes = await audio.read()
    if not audio_bytes or len(audio_bytes) < 512:
        return VisitResponse(
            unclear_audio=True,
            spoken_reply=UNCLEAR_AUDIO_MSG,
            suggested_action=SAFETY_FOOTER,
        )

    parsed_existing: Optional[dict[str, Any]] = None
    if existing_data:
        try:
            parsed_existing = json.loads(existing_data)
        except json.JSONDecodeError:
            parsed_existing = None

    mime_type = _normalize_mime_type(audio.content_type, audio.filename)
    prompt = _build_prompt(language=language, follow_up_field=follow_up_field, existing_data=parsed_existing)

    response = None
    last_exc: Optional[Exception] = None
    client = genai.Client(
        api_key=GEMINI_API_KEY,
        http_options=types.HttpOptions(api_version="v1beta"),
    )

    for model_name in FALLBACK_MODELS:
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=[
                    types.Part.from_bytes(data=audio_bytes, mime_type=mime_type),
                    prompt,
                ],
                config=types.GenerateContentConfig(
                    temperature=0.1,
                ),
            )
            break
        except Exception as exc:
            last_exc = exc
            err_str = str(exc)
            print(f"Gemini API error ({model_name}): {err_str}", flush=True)
            if "INVALID_ARGUMENT" in err_str and "audio" in err_str.lower():
                return VisitResponse(
                    unclear_audio=True,
                    spoken_reply=UNCLEAR_AUDIO_MSG,
                    suggested_action=SAFETY_FOOTER,
                )
            # Retry next fallback model on transient 503/429 or unavailable 404 errors
            if any(code in err_str for code in ("503", "UNAVAILABLE", "429", "RESOURCE_EXHAUSTED", "404", "NOT_FOUND")):
                continue
            raise HTTPException(status_code=502, detail=f"Gemini API error: {exc}") from exc

    if response is None:
        raise HTTPException(status_code=502, detail=f"Gemini API error: {last_exc}") from last_exc

    raw_text = response.text or ""
    try:
        parsed_json = json.loads(_strip_json_fences(raw_text))
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=502, detail=f"Invalid JSON from Gemini: {exc}") from exc

    if not isinstance(parsed_json, dict):
        raise HTTPException(status_code=502, detail="Gemini returned non-object JSON.")

    return _coerce_visit_response(parsed_json)



