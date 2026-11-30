# ASHA Awaaz

**ASHA Awaaz** is a voice-first visit reporting prototype built for ASHA and Anganwadi health workers in rural Andhra Pradesh, India. Workers can speak naturally in Telugu, Hindi, or mixed English (for example, *"BP high ayindi, 7 months pregnant"*) to log home visits, get immediate red-flag alerts for danger signs, review and edit extracted fields, and save visits locally.

> **Prototype Notice:** ASHA Awaaz is an early-stage prototype for demonstration and workflow testing only. It is **not** a medical device and must not be used for clinical diagnosis, prescribing, or determining medicine dosages. Always follow official health guidelines and refer patients to the nearest health centre when unsure.

## Project Structure

```
.
├── backend/            # FastAPI service calling Gemini Flash for audio-to-JSON
│   ├── main.py
│   └── requirements.txt
├── frontend/           # React + Vite + Tailwind mobile-first PWA-style UI
├── .env.example        # Environment variable template
├── .gitignore
└── README.md
```

## Quick Start with Docker (One Command)

Start the entire application with one command:

```bash
docker compose up --build
```

Open **http://localhost:3000** in your browser. The app starts and is immediately usable (including full Demo mode) without requiring any secret keys.

---

## Manual Local Setup

### 1. Configure Environment Variables

Copy `.env.example` to `.env` in the project root and add your Gemini API key:

```bash
cp .env.example .env
```

Edit `.env`:
```env
GEMINI_API_KEY=your_actual_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
```

### 2. Run the Backend (FastAPI)

```bash
cd backend
python -m venv .venv
# On Windows PowerShell:
.venv\Scripts\Activate.ps1
# On macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### 3. Run the Frontend (React + Vite)

Open a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite (typically `http://localhost:5173`) on your browser or mobile device emulator.

## Core Flow

1. **Record:** Tap the large microphone button to start/stop recording a visit note.
2. **Process:** Audio is sent to `POST /api/process-visit`, which uses Gemini Flash to transcribe, remove filler words, extract structured fields, and detect danger signs.
3. **Follow-up (if needed):** If `patient_name` or `symptoms` is missing, the app asks one short spoken question and listens for the answer.
4. **Confirm & Edit:** Review the editable form, hear the read-back summary via `speechSynthesis`, and see a prominent red banner if any danger sign is detected by AI or local keyword checks.
5. **Save & Offline Queue:** Tap **Confirm** to save to `localStorage`. If offline or the API fails, the recording is queued locally and retried automatically when connectivity returns.
6. **Demo Mode:** Tap **Demo mode** to load 5 realistic sample visits (Telugu, Hindi, and mixed language, including a high-risk pregnancy case).
