const VISITS_KEY = 'asha_awaaz_visits_v1'
const PENDING_QUEUE_KEY = 'asha_awaaz_pending_audio_v1'

export function getTodayKey() {
  return new Date().toISOString().slice(0, 10)
}

export function loadVisits() {
  try {
    const raw = localStorage.getItem(VISITS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((v) => v && typeof v === 'object')
      .map((v) => ({
        id: String(v.id || `visit-${Date.now()}`),
        date: String(v.date || getTodayKey()),
        createdAt: String(v.createdAt || new Date().toISOString()),
        status: String(v.status || 'saved'),
        patient_name: v.patient_name ? String(v.patient_name) : '',
        age_or_stage: v.age_or_stage ? String(v.age_or_stage) : '',
        symptoms: Array.isArray(v.symptoms) ? v.symptoms.map(String) : [],
        measurements: v.measurements ? String(v.measurements) : '',
        advice_given: v.advice_given ? String(v.advice_given) : '',
        follow_up_date: v.follow_up_date ? String(v.follow_up_date) : '',
        danger_flag: Boolean(v.danger_flag),
        suggested_action: String(v.suggested_action || ''),
        spoken_reply: String(v.spoken_reply || ''),
        transcript: String(v.transcript || ''),
      }))
  } catch {
    return []
  }
}

export function saveVisits(visits) {
  try {
    localStorage.setItem(VISITS_KEY, JSON.stringify(visits))
  } catch {
    // Storage quota fallback
  }
}

export function loadPendingQueue() {
  try {
    const raw = localStorage.getItem(PENDING_QUEUE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function savePendingQueue(queue) {
  try {
    localStorage.setItem(PENDING_QUEUE_KEY, JSON.stringify(queue))
  } catch {
    // Storage quota fallback
  }
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

export function base64ToBlob(dataUrl) {
  const [header, base64] = dataUrl.split(',')
  const mimeMatch = header.match(/:(.*?);/)
  const mime = mimeMatch ? mimeMatch[1] : 'audio/webm'
  const binary = atob(base64)
  const len = binary.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new Blob([bytes], { type: mime })
}

export function createDemoVisits() {
  const today = getTodayKey()
  const now = Date.now()
  return [
    {
      id: `demo-1-${now}`,
      date: today,
      createdAt: new Date(now - 3600000 * 4).toISOString(),
      status: 'saved',
      patient_name: 'Lakshmi',
      age_or_stage: '7 months pregnant',
      symptoms: ['Swelling of face and feet', 'High BP'],
      measurements: 'BP 150/96 mmHg',
      advice_given: 'Rest and immediate referral',
      follow_up_date: 'Today',
      danger_flag: true,
      suggested_action:
        'Refer to the nearest health centre immediately. Follow official guidelines and refer when unsure.',
      spoken_reply:
        'Saved. Lakshmi, seven months pregnant, swelling and high BP. Please refer her to the health centre today.',
      transcript: 'Lakshmi 7 months pregnant, face and feet వాపు ఉంది, BP high ayindi 150/96.',
    },
    {
      id: `demo-2-${now}`,
      date: today,
      createdAt: new Date(now - 3600000 * 3).toISOString(),
      status: 'saved',
      patient_name: 'సునీత (Sunitha)',
      age_or_stage: '4 months pregnant',
      symptoms: ['Mild tiredness'],
      measurements: 'Weight 52 kg, Hb 10.5',
      advice_given: 'Iron tablets after food, green leafy vegetables',
      follow_up_date: 'Next Tuesday',
      danger_flag: false,
      suggested_action: 'Continue ANC checkups. Follow official guidelines and refer when unsure.',
      spoken_reply: 'సునీత, 4 నెలల గర్భిణి. సాధారణ తనిఖీ పూర్తయింది.',
      transcript: 'సునీత నాలుగు నెలల గర్భిణి, కొంచెం అలసట ఉంది, బరువు 52 కేజీలు.',
    },
    {
      id: `demo-3-${now}`,
      date: today,
      createdAt: new Date(now - 3600000 * 2).toISOString(),
      status: 'saved',
      patient_name: 'రాజు (Raju)',
      age_or_stage: '18 months baby',
      symptoms: ['Cough', 'Mild cold'],
      measurements: 'Temp 99.1 F',
      advice_given: 'Warm fluids and monitor temperature',
      follow_up_date: 'In 2 days',
      danger_flag: false,
      suggested_action: 'Monitor for fever or fast breathing. Follow official guidelines and refer when unsure.',
      spoken_reply: 'Raju, 18 months old, mild cough and cold. Follow up in 2 days.',
      transcript: 'Raju 18 months baby ki chinna cough and cold undi, temp 99.1.',
    },
    {
      id: `demo-4-${now}`,
      date: today,
      createdAt: new Date(now - 3600000).toISOString(),
      status: 'saved',
      patient_name: 'Meena',
      age_or_stage: '26 years, postnatal day 5',
      symptoms: ['Normal recovery', 'Breastfeeding well'],
      measurements: 'BP 118/76 mmHg',
      advice_given: 'Exclusive breastfeeding and hydration',
      follow_up_date: 'In 1 week',
      danger_flag: false,
      suggested_action: 'Routine postnatal visit. Follow official guidelines and refer when unsure.',
      spoken_reply: 'Meena, postnatal day 5, mother and baby doing well.',
      transcript: 'Meena ko delivery ke 5 din hue hain, BP normal hai, bachcha doodh pi raha hai.',
    },
    {
      id: `demo-5-${now}`,
      date: today,
      createdAt: new Date(now - 1800000).toISOString(),
      status: 'saved',
      patient_name: 'కవిత (Kavitha)',
      age_or_stage: '6 months baby',
      symptoms: ['Loose motions (2 times)'],
      measurements: 'Active, drinking well',
      advice_given: 'ORS packets given, continue breastfeeding',
      follow_up_date: 'Tomorrow',
      danger_flag: false,
      suggested_action: 'Check hydration tomorrow. Follow official guidelines and refer when unsure.',
      spoken_reply: 'Kavitha baby, 6 months, ORS given for loose motions. Check tomorrow.',
      transcript: 'కవిత పాపకు 6 నెలలు, రెండుసార్లు విరేచనాలు అయ్యాయి, ORS ఇచ్చాము.',
    },
  ]
}
