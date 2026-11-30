import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Mic,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { UI_TEXT } from './i18n'
import { checkLocalDangerSigns } from './utils/dangerSigns'
import { speakText, stopSpeaking } from './utils/speech'
import {
  base64ToBlob,
  blobToBase64,
  createDemoVisits,
  getTodayKey,
  loadPendingQueue,
  loadVisits,
  savePendingQueue,
  saveVisits,
} from './utils/storage'

const EMPTY_DRAFT = {
  patient_name: '',
  age_or_stage: '',
  symptoms: [],
  measurements: '',
  advice_given: '',
  follow_up_date: '',
  danger_flag: false,
  suggested_action: 'Follow official guidelines and refer when unsure.',
  spoken_reply: '',
  transcript: '',
}

function getFollowUpDayOffset(rawDate) {
  if (!rawDate || !String(rawDate).trim()) return null
  const text = String(rawDate).trim().toLowerCase()

  if (['today', 'ఈ రోజు', 'ఈరోజు', 'aaj', 'आज'].some((k) => text === k || text.includes(k))) {
    return 0
  }
  if (['tomorrow', 'రేపు', 'repu', 'kal', 'कल'].some((k) => text === k || text.includes(k))) {
    return 1
  }

  const now = new Date()
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const dayMs = 24 * 60 * 60 * 1000

  let parsed = null
  const isoMatch = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  const dmyMatch = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/)

  if (isoMatch) {
    parsed = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]))
  } else if (dmyMatch) {
    const year = dmyMatch[3].length === 2 ? 2000 + Number(dmyMatch[3]) : Number(dmyMatch[3])
    parsed = new Date(year, Number(dmyMatch[2]) - 1, Number(dmyMatch[1]))
  } else {
    const timestamp = Date.parse(rawDate)
    if (!Number.isNaN(timestamp)) {
      const d = new Date(timestamp)
      parsed = new Date(d.getFullYear(), d.getMonth(), d.getDate())
    }
  }

  if (!parsed || Number.isNaN(parsed.getTime())) return null
  const diffDays = Math.round((parsed.getTime() - todayMidnight) / dayMs)
  return diffDays === 0 || diffDays === 1 ? diffDays : null
}

export default function App() {
  const [lang, setLang] = useState('te')
  const t = UI_TEXT[lang]

  const [screen, setScreen] = useState('home') // 'home' | 'followup' | 'confirm'
  const [visits, setVisits] = useState(() => loadVisits())
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true))

  const [isRecording, setIsRecording] = useState(false)
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  const [isProcessing, setIsProcessing] = useState(false)

  const [banner, setBanner] = useState(null) // { type: 'info' | 'success' | 'error', text: string }
  const [draft, setDraft] = useState(EMPTY_DRAFT)
  const [symptomsInput, setSymptomsInput] = useState('')
  const [followUpField, setFollowUpField] = useState(null) // 'patient_name' | 'symptoms' | 'follow_up_date' | null
  const [followUpAsked, setFollowUpAsked] = useState(false)

  const mediaRecorderRef = useRef(null)
  const audioChunksRef = useRef([])
  const timerRef = useRef(null)
  const draftRef = useRef(draft)
  const symptomsInputRef = useRef(symptomsInput)

  useEffect(() => {
    draftRef.current = draft
  }, [draft])

  useEffect(() => {
    symptomsInputRef.current = symptomsInput
  }, [symptomsInput])

  useEffect(() => {
    saveVisits(visits)
  }, [visits])

  const showBanner = useCallback((type, text) => {
    setBanner({ type, text })
  }, [])

  const syncPendingQueue = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    const queue = loadPendingQueue()
    if (queue.length === 0) return

    const remaining = []
    let updatedVisits = [...loadVisits()]

    for (const item of queue) {
      try {
        const blob = base64ToBlob(item.audioBase64)
        const formData = new FormData()
        formData.append('audio', blob, 'pending-visit.webm')
        formData.append('language', item.language || 'te')

        const res = await fetch('/api/process-visit', {
          method: 'POST',
          body: formData,
        })

        if (!res.ok) {
          remaining.push(item)
          continue
        }

        const data = await res.json()
        const localDanger = checkLocalDangerSigns(data).hasDanger
        updatedVisits = updatedVisits.map((v) =>
          v.id === item.visitId
            ? {
                ...v,
                status: 'saved',
                patient_name: data.patient_name || v.patient_name,
                age_or_stage: data.age_or_stage || '',
                symptoms: data.symptoms || [],
                measurements: data.measurements || '',
                advice_given: data.advice_given || '',
                follow_up_date: data.follow_up_date || '',
                danger_flag: Boolean(data.danger_flag || localDanger),
                suggested_action: data.suggested_action || v.suggested_action,
                spoken_reply: data.spoken_reply || '',
                transcript: data.transcript || '',
              }
            : v,
        )
      } catch {
        remaining.push(item)
      }
    }

    savePendingQueue(remaining)
    setVisits(updatedVisits)
  }, [])

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true)
      syncPendingQueue()
    }
    const handleOffline = () => setIsOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    if (navigator.onLine) {
      syncPendingQueue()
    }

    const retryInterval = setInterval(() => {
      if (navigator.onLine && loadPendingQueue().length > 0) {
        syncPendingQueue()
      }
    }, 20000)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      clearInterval(retryInterval)
    }
  }, [syncPendingQueue])

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
      stopSpeaking()
    }
  }, [])

  const todayVisits = useMemo(() => {
    const today = getTodayKey()
    return visits.filter((v) => v && v.date === today)
  }, [visits])

  const highRiskCount = useMemo(() => {
    return todayVisits.filter((v) => v && (v.danger_flag || checkLocalDangerSigns(v).hasDanger)).length
  }, [todayVisits])

  const dueFollowUps = useMemo(() => {
    return visits
      .filter((v) => v && v.status !== 'pending' && v.follow_up_date)
      .map((v) => {
        const dayOffset = getFollowUpDayOffset(v.follow_up_date)
        if (dayOffset === null) return null
        const isDanger = Boolean(v.danger_flag || checkLocalDangerSigns(v).hasDanger)
        return { visit: v, dayOffset, isDanger }
      })
      .filter(Boolean)
      .sort((a, b) => {
        if (a.isDanger !== b.isDanger) return a.isDanger ? -1 : 1
        return a.dayOffset - b.dayOffset
      })
  }, [visits])

  const draftDanger = useMemo(() => {
    const withSymptoms = {
      ...draft,
      symptoms: symptomsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    }
    const local = checkLocalDangerSigns(withSymptoms)
    return Boolean(draft.danger_flag || local.hasDanger)
  }, [draft, symptomsInput])

  const saveFinalVisit = useCallback(
    (customDraft = null, customSymptomsInput = null) => {
      const currentDraft = customDraft || draftRef.current
      const currentInput = customSymptomsInput !== null ? customSymptomsInput : symptomsInputRef.current

      const parsedSymptoms = String(currentInput || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)

      const withSymptoms = {
        ...currentDraft,
        symptoms: parsedSymptoms,
      }
      const isDanger = Boolean(withSymptoms.danger_flag || checkLocalDangerSigns(withSymptoms).hasDanger)

      const finalVisit = {
        ...withSymptoms,
        id: `visit-${Date.now()}`,
        date: getTodayKey(),
        createdAt: new Date().toISOString(),
        status: 'saved',
        danger_flag: isDanger,
      }

      setVisits((prev) => [finalVisit, ...prev])
      setScreen('home')
      setFollowUpField(null)
      setFollowUpAsked(false)
      setDraft(EMPTY_DRAFT)
      showBanner('success', t.savedBanner)

      const confirmationSpeech = isDanger
        ? `${t.savedSpeech} ${t.dangerSpeech}`
        : `${t.savedSpeech} ${finalVisit.spoken_reply || finalVisit.patient_name || ''}`
      speakText(confirmationSpeech.trim(), lang)
    },
    [lang, showBanner, t.dangerSpeech, t.savedBanner, t.savedSpeech],
  )

  const handleRecordAgain = useCallback(() => {
    stopSpeaking()
    setDraft(EMPTY_DRAFT)
    setFollowUpField(null)
    setFollowUpAsked(false)
    setScreen('home')
  }, [])

  const enterConfirmScreen = useCallback(
    (data) => {
      const normalized = {
        ...EMPTY_DRAFT,
        ...data,
        patient_name: data.patient_name || '',
        age_or_stage: data.age_or_stage || '',
        symptoms: Array.isArray(data.symptoms) ? data.symptoms : [],
        measurements: data.measurements || '',
        advice_given: data.advice_given || '',
        follow_up_date: data.follow_up_date || '',
        danger_flag: Boolean(data.danger_flag),
        suggested_action: data.suggested_action || t.safetyNote,
        spoken_reply: data.spoken_reply || '',
        transcript: data.transcript || '',
      }
      setDraft(normalized)
      setSymptomsInput(normalized.symptoms.join(', '))
      setScreen('confirm')

      const isDanger = Boolean(normalized.danger_flag || checkLocalDangerSigns(normalized).hasDanger)
      const parts = []
      if (isDanger) {
        parts.push(t.dangerSpeech)
      }
      if (normalized.spoken_reply) {
        parts.push(normalized.spoken_reply)
      } else {
        const namePart = normalized.patient_name || ''
        const stagePart = normalized.age_or_stage || ''
        const measurePart = normalized.measurements || ''
        parts.push([namePart, stagePart, measurePart].filter(Boolean).join(', '))
      }
      parts.push(t.safetyNote)
      speakText(parts.filter(Boolean).join(' '), lang)
    },
    [lang, t.dangerSpeech, t.safetyNote],
  )

  const queueOfflineVisit = useCallback(
    async (audioBlob) => {
      const visitId = `pending-${Date.now()}`
      const audioBase64 = await blobToBase64(audioBlob)
      const pendingVisit = {
        id: visitId,
        date: getTodayKey(),
        createdAt: new Date().toISOString(),
        status: 'pending',
        patient_name: lang === 'te' ? 'పెండింగ్ సందర్శన' : 'Pending visit',
        age_or_stage: '',
        symptoms: [],
        measurements: '',
        advice_given: '',
        follow_up_date: '',
        danger_flag: false,
        suggested_action: t.safetyNote,
        spoken_reply: '',
        transcript: '',
      }

      const queue = loadPendingQueue()
      queue.push({ visitId, audioBase64, language: lang })
      savePendingQueue(queue)

      setVisits((prev) => [pendingVisit, ...prev])
      setScreen('home')
      setFollowUpField(null)
      setFollowUpAsked(false)
      showBanner('info', t.offlineSaved)
      speakText(t.offlineSaved, lang)
    },
    [lang, showBanner, t.offlineSaved, t.safetyNote],
  )

  const handleAudioReady = useCallback(
    async (audioBlob) => {
      setIsProcessing(true)
      setBanner(null)

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueOfflineVisit(audioBlob)
        setIsProcessing(false)
        return
      }

      try {
        const formData = new FormData()
        formData.append('audio', audioBlob, 'visit.webm')
        formData.append('language', lang)
        if (followUpField) {
          formData.append('follow_up_field', followUpField)
          formData.append('existing_data', JSON.stringify(draft))
        }

        const res = await fetch('/api/process-visit', {
          method: 'POST',
          body: formData,
        })

        if (!res.ok) {
          if (res.status === 500) {
            const errData = await res.json().catch(() => ({}))
            if (errData && errData.detail && String(errData.detail).includes('GEMINI_API_KEY')) {
              const msg =
                lang === 'te'
                  ? 'API కీ కాన్ఫిగర్ చేయబడలేదు. దయచేసి GEMINI_API_KEY ని సెట్ చేయండి లేదా డెమో మోడ్ ఉపయోగించండి.'
                  : 'API key is not set. Please add GEMINI_API_KEY or use Demo mode.'
              showBanner('error', msg)
              speakText(msg, lang)
              setIsProcessing(false)
              return
            }
          }
          throw new Error(`HTTP ${res.status}`)
        }

        const data = await res.json()

        if (data.unclear_audio || !data.transcript || !String(data.transcript).trim()) {
          showBanner('error', t.unclearAudio)
          speakText(t.unclearAudio, lang)
          setIsProcessing(false)
          return
        }

        if (data.medical_advice_requested) {
          showBanner('error', data.spoken_reply)
          speakText(data.spoken_reply, lang)
        }

        const missingName = !data.patient_name || !String(data.patient_name).trim()
        const missingSymptoms = !Array.isArray(data.symptoms) || data.symptoms.length === 0

        if (!followUpAsked && (missingName || missingSymptoms)) {
          const nextField = missingName ? 'patient_name' : 'symptoms'
          const questionText = missingName ? t.askPatientName : t.askSymptoms
          setDraft({
            ...EMPTY_DRAFT,
            ...data,
            patient_name: data.patient_name || '',
            symptoms: Array.isArray(data.symptoms) ? data.symptoms : [],
          })
          setFollowUpField(nextField)
          setFollowUpAsked(true)
          setScreen('followup')
          speakText(questionText, lang)
          setIsProcessing(false)
          return
        }

        setFollowUpField(null)
        enterConfirmScreen(data)
      } catch {
        await queueOfflineVisit(audioBlob)
      } finally {
        setIsProcessing(false)
      }
    },
    [
      draft,
      enterConfirmScreen,
      followUpAsked,
      followUpField,
      lang,
      queueOfflineVisit,
      showBanner,
      t.askPatientName,
      t.askSymptoms,
      t.unclearAudio,
    ],
  )

  const startRecording = async () => {
    stopSpeaking()
    setBanner(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg', 'audio/mp4']
      const mimeType = preferredTypes.find((type) => MediaRecorder.isTypeSupported(type)) || ''
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)

      audioChunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data)
        }
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        if (blob.size < 512) {
          showBanner('error', t.unclearAudio)
          speakText(t.unclearAudio, lang)
          return
        }
        handleAudioReady(blob)
      }

      mediaRecorderRef.current = recorder
      recorder.start(250)
      setIsRecording(true)
      setRecordingSeconds(0)
      timerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1)
      }, 1000)
    } catch (err) {
      console.error('Microphone error:', err)
      const errName = err && err.name ? err.name : ''
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        showBanner('error', lang === 'te' ? 'మైక్రోఫోన్ అనుమతి నిరాకరించబడింది. దయచేసి బ్రౌజర్ సెట్టింగ్స్‌లో మైక్ అనుమతించండి.' : 'Microphone permission denied. Please allow microphone in browser settings.')
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        showBanner('error', lang === 'te' ? 'మైక్రోఫోన్ పరికరం కనుగొనబడలేదు.' : 'No microphone found on your device.')
      } else {
        showBanner('error', t.micError)
      }
    }
  }

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    setIsRecording(false)
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
  }

  const toggleRecording = () => {
    if (isProcessing) return
    if (isRecording) {
      stopRecording()
    } else {
      startRecording()
    }
  }

  const handleConfirmSave = (e) => {
    if (e) e.preventDefault()
    saveFinalVisit()
  }

  const handleDeleteVisit = useCallback((visitId) => {
    setVisits((prev) => prev.filter((v) => v && v.id !== visitId))
    showBanner('info', t.visitDeleted)
  }, [showBanner, t.visitDeleted])

  const handleLoadDemo = () => {
    const demo = createDemoVisits()
    setVisits((prev) => {
      const nonDemo = prev.filter((v) => !String(v.id).startsWith('demo-'))
      return [...demo, ...nonDemo]
    })
    showBanner('success', t.demoLoaded)
  }

  const formatDuration = (secs) => {
    const m = String(Math.floor(secs / 60)).padStart(2, '0')
    const s = String(secs % 60).padStart(2, '0')
    return `${m}:${s}`
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center">
      <div className="w-full max-w-md min-h-screen bg-white shadow-sm flex flex-col">
        {/* Top Bar */}
        <header className="bg-teal-700 text-white px-4 py-3 flex items-center justify-between sticky top-0 z-20">
          <div>
            <h1 className="text-xl font-bold leading-tight">{t.appName}</h1>
            <p className="text-xs text-teal-100">{t.appSubtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full font-medium ${
                isOnline ? 'bg-teal-800 text-teal-100' : 'bg-amber-500 text-slate-950'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {isOnline ? t.online : t.offline}
            </span>
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'te' ? 'en' : 'te'))}
              className="bg-white text-teal-800 font-bold text-sm px-3 py-1.5 rounded-lg active:scale-95 transition"
            >
              {t.langToggle}
            </button>
          </div>
        </header>

        {/* Summary Strip */}
        <div className="bg-teal-50 border-b border-teal-100 px-4 py-2 text-sm font-medium text-teal-900 flex items-center justify-between">
          <span>{t.summary(todayVisits.length, highRiskCount)}</span>
        </div>

        {/* Status Banner */}
        {banner && (
          <div
            className={`mx-4 mt-3 p-3 rounded-xl text-sm font-medium flex items-start gap-2 ${
              banner.type === 'error'
                ? 'bg-red-50 text-red-800 border border-red-200'
                : banner.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border border-amber-200'
            }`}
          >
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            )}
            <span>{banner.text}</span>
          </div>
        )}

        {/* HOME SCREEN */}
        {screen === 'home' && (
          <main className="flex-1 flex flex-col p-4 gap-5">
            {/* Follow-ups due */}
            <section className="bg-slate-50 rounded-2xl border border-slate-200 p-3.5">
              <h2 className="text-sm font-bold text-slate-800 mb-2">{t.followUpsDue}</h2>
              {dueFollowUps.length === 0 ? (
                <p className="text-sm text-slate-500">{t.noFollowUpsDue}</p>
              ) : (
                <ul className="space-y-2">
                  {dueFollowUps.map(({ visit, isDanger }) => (
                    <li
                      key={`followup-${visit.id}`}
                      className={`p-3 rounded-xl border ${
                        isDanger ? 'bg-red-50 border-red-300' : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-sm text-slate-900">
                          {visit.patient_name || '—'}
                        </p>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isDanger && (
                            <span className="inline-flex items-center gap-1 text-xs font-bold bg-red-600 text-white px-2 py-0.5 rounded-full">
                              <AlertTriangle className="w-3 h-3" />
                              {t.highRiskBadge}
                            </span>
                          )}
                          <span className="text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full">
                            {visit.follow_up_date}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteVisit(visit.id)}
                            className="p-1 text-slate-400 hover:text-red-600 active:scale-95 transition rounded-md"
                            title={t.deleteVisit}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {Array.isArray(visit.symptoms) && visit.symptoms.length > 0 && (
                        <p className="mt-1 text-xs text-slate-700">
                          {visit.symptoms.join(', ')}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Big Mic Button */}
            <section className="flex flex-col items-center justify-center py-6 bg-slate-50 rounded-2xl border border-slate-200">
              <button
                type="button"
                onClick={toggleRecording}
                disabled={isProcessing}
                className={`w-40 h-40 rounded-full flex flex-col items-center justify-center gap-2 text-white shadow-lg transition active:scale-95 ${
                  isRecording
                    ? 'bg-red-600 ring-8 ring-red-200 animate-pulse'
                    : isProcessing
                      ? 'bg-slate-400 cursor-wait'
                      : 'bg-teal-600 hover:bg-teal-700 ring-8 ring-teal-100'
                }`}
              >
                {isRecording ? (
                  <Square className="w-12 h-12 fill-current" />
                ) : isProcessing ? (
                  <RefreshCw className="w-12 h-12 animate-spin" />
                ) : (
                  <Mic className="w-14 h-14" />
                )}
              </button>

              <p className="mt-4 text-lg font-bold text-slate-900 text-center px-4">
                {isRecording ? t.recordingNow : isProcessing ? t.processing : t.recordVisit}
              </p>

              {isRecording && (
                <p className="mt-1 text-base font-mono font-semibold text-red-600">
                  {formatDuration(recordingSeconds)}
                </p>
              )}
            </section>

            {/* Demo Mode & Visits Header */}
            <section className="flex-1 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-800">{t.todaysVisits}</h2>
                <button
                  type="button"
                  onClick={handleLoadDemo}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 px-3 py-1.5 rounded-lg active:scale-95"
                >
                  <Sparkles className="w-4 h-4" />
                  {t.demoMode}
                </button>
              </div>

              {todayVisits.length === 0 ? (
                <div className="text-center py-8 text-slate-500 text-sm bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  {t.noVisitsYet}
                </div>
              ) : (
                <ul className="space-y-3 pb-6">
                  {todayVisits.map((visit) => {
                    const isDanger = Boolean(visit.danger_flag || checkLocalDangerSigns(visit).hasDanger)
                    return (
                      <li
                        key={visit.id}
                        className={`p-4 rounded-xl border shadow-xs ${
                          isDanger
                            ? 'bg-red-50 border-red-300'
                            : visit.status === 'pending'
                              ? 'bg-amber-50 border-amber-200'
                              : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-base text-slate-900">
                              {visit.patient_name || '—'}
                            </p>
                            {visit.age_or_stage && (
                              <p className="text-sm text-slate-600">{visit.age_or_stage}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isDanger && (
                              <span className="inline-flex items-center gap-1 text-xs font-bold bg-red-600 text-white px-2.5 py-1 rounded-full shrink-0">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                {t.highRiskBadge}
                              </span>
                            )}
                            {visit.status === 'pending' && (
                              <span className="inline-flex items-center gap-1 text-xs font-bold bg-amber-500 text-slate-950 px-2.5 py-1 rounded-full shrink-0">
                                <Clock className="w-3.5 h-3.5" />
                                {t.pendingBadge}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteVisit(visit.id)}
                              className="p-1.5 text-slate-400 hover:text-red-600 active:scale-95 transition rounded-lg"
                              title={t.deleteVisit}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {Array.isArray(visit.symptoms) && visit.symptoms.length > 0 && (
                          <p className="mt-2 text-sm text-slate-800">
                            {visit.symptoms.join(', ')}
                          </p>
                        )}
                        {visit.measurements && (
                          <p className="mt-1 text-sm font-semibold text-teal-800">
                            {visit.measurements}
                          </p>
                        )}
                        {visit.advice_given && (
                          <p className="mt-1 text-xs text-slate-600">
                            <span className="font-semibold">{t.fields.advice_given}:</span> {visit.advice_given}
                          </p>
                        )}
                        {visit.follow_up_date && (
                          <p className="mt-0.5 text-xs text-slate-600">
                            <span className="font-semibold">{t.fields.follow_up_date}:</span> {visit.follow_up_date}
                          </p>
                        )}
                        {visit.suggested_action && (
                          <p className="mt-1 text-xs font-medium text-slate-700">
                            {visit.suggested_action}
                          </p>
                        )}
                        {visit.transcript && (
                          <p className="mt-1.5 text-xs text-slate-500 italic border-t border-slate-100 pt-1.5">
                            “{visit.transcript}”
                          </p>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </main>
        )}

        {/* FOLLOW-UP QUESTION SCREEN (ASKED AT MOST ONCE) */}
        {screen === 'followup' && (
          <main className="flex-1 flex flex-col items-center justify-center p-6 gap-6 text-center">
            <div className="bg-teal-50 border border-teal-200 rounded-2xl p-5 w-full">
              <p className="text-xl font-bold text-teal-950">
                {followUpField === 'patient_name' ? t.askPatientName : t.askSymptoms}
              </p>
            </div>

            <button
              type="button"
              onClick={toggleRecording}
              disabled={isProcessing}
              className={`w-36 h-36 rounded-full flex items-center justify-center text-white shadow-lg transition active:scale-95 ${
                isRecording
                  ? 'bg-red-600 ring-8 ring-red-200 animate-pulse'
                  : isProcessing
                    ? 'bg-slate-400 cursor-wait'
                    : 'bg-teal-600 hover:bg-teal-700 ring-8 ring-teal-100'
              }`}
            >
              {isRecording ? (
                <Square className="w-12 h-12 fill-current" />
              ) : isProcessing ? (
                <RefreshCw className="w-12 h-12 animate-spin" />
              ) : (
                <Mic className="w-12 h-12" />
              )}
            </button>

            <p className="text-base font-semibold text-slate-800">
              {isRecording ? t.recordingNow : isProcessing ? t.processing : t.tapToAnswer}
            </p>

            <button
              type="button"
              onClick={() => enterConfirmScreen(draft)}
              className="text-sm font-semibold text-teal-700 underline py-2"
            >
              {t.editManually}
            </button>
          </main>
        )}

        {/* CONFIRM & EDIT SCREEN */}
        {screen === 'confirm' && (
          <main className="flex-1 flex flex-col p-4 gap-4 pb-8">
            {/* Large Red Danger Banner */}
            {draftDanger && (
              <div className="bg-red-600 text-white p-4 rounded-2xl shadow-md flex items-start gap-3">
                <AlertTriangle className="w-8 h-8 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-lg font-extrabold">{t.dangerBannerTitle}</h2>
                  <p className="text-sm font-medium text-red-50">{t.dangerBannerBody}</p>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">{t.confirmTitle}</h2>
              <button
                type="button"
                onClick={() =>
                  speakText(
                    `${draftDanger ? `${t.dangerSpeech} ` : ''}${draft.spoken_reply || draft.patient_name} ${t.safetyNote}`,
                    lang,
                  )
                }
                className="inline-flex items-center gap-1.5 text-sm font-semibold bg-teal-50 text-teal-800 border border-teal-200 px-3 py-2 rounded-xl active:scale-95"
              >
                <Volume2 className="w-4 h-4" />
                {t.listenAgain}
              </button>
            </div>

            {draft.spoken_reply && (
              <div className="bg-slate-100 border border-slate-200 rounded-xl p-3 text-sm text-slate-800">
                {draft.spoken_reply}
              </div>
            )}

            <form onSubmit={handleConfirmSave} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {t.fields.patient_name}
                </label>
                <input
                  type="text"
                  value={draft.patient_name}
                  onChange={(e) => setDraft({ ...draft, patient_name: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {t.fields.age_or_stage}
                </label>
                <input
                  type="text"
                  value={draft.age_or_stage}
                  onChange={(e) => setDraft({ ...draft, age_or_stage: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {t.fields.symptoms}
                </label>
                <input
                  type="text"
                  value={symptomsInput}
                  onChange={(e) => setSymptomsInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-600">
                    {t.fields.measurements}
                  </label>
                  {draft.measurements && (
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, measurements: '' })}
                      className="text-xs text-red-600 hover:underline font-semibold"
                    >
                      {t.clearField}
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={draft.measurements}
                  onChange={(e) => setDraft({ ...draft, measurements: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-600">
                    {t.fields.advice_given}
                  </label>
                  {draft.advice_given && (
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, advice_given: '' })}
                      className="text-xs text-red-600 hover:underline font-semibold"
                    >
                      {t.clearField}
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={draft.advice_given}
                  onChange={(e) => setDraft({ ...draft, advice_given: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-600">
                    {t.fields.follow_up_date}
                  </label>
                  {draft.follow_up_date && (
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, follow_up_date: '' })}
                      className="text-xs text-red-600 hover:underline font-semibold"
                    >
                      {t.clearField}
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={draft.follow_up_date}
                  onChange={(e) => setDraft({ ...draft, follow_up_date: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {t.fields.suggested_action}
                </label>
                <textarea
                  rows={2}
                  value={draft.suggested_action}
                  onChange={(e) => setDraft({ ...draft, suggested_action: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {t.fields.transcript}
                </label>
                <textarea
                  rows={2}
                  value={draft.transcript}
                  onChange={(e) => setDraft({ ...draft, transcript: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <p className="text-xs font-semibold text-slate-600 text-center py-1">
                {t.safetyNote}
              </p>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleRecordAgain}
                  className="py-3.5 px-4 rounded-xl border-2 border-slate-300 text-slate-700 font-bold text-base active:scale-95"
                >
                  {t.recordAgain}
                </button>
                <button
                  type="submit"
                  className="py-3.5 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-base shadow-sm active:scale-95"
                >
                  {t.confirmSave}
                </button>
              </div>
            </form>
          </main>
        )}
      </div>
    </div>
  )
}
