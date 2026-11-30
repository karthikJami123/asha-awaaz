// Local danger-sign keyword check across Telugu, Hindi, and English.
// Ensures the red warning banner still triggers even if the AI call fails or misses a keyword.

const DANGER_PATTERNS = [
  // Bleeding
  'bleeding',
  'blood loss',
  'heavy blood',
  'రక్తస్రావం',
  'రక్తం',
  'rakta sravam',
  'raktam',
  'khoon',
  'khun',
  'खून',
  'रक्तस्राव',

  // Severe headache
  'severe headache',
  'bad headache',
  'headache',
  'తీవ్రమైన తలనొప్పి',
  'తలనొప్పి',
  'talanoppi',
  'tez sir dard',
  'sir dard',
  'sar dard',
  'तेज सिरदर्द',
  'सिरदर्द',

  // Swelling of face or feet
  'swelling',
  'swollen',
  'face swelling',
  'feet swelling',
  'waapu',
  'vapu',
  'వాపు',
  'ముఖం వాపు',
  'కాళ్ళ వాపు',
  'sujan',
  'soojan',
  'सूजन',

  // High BP in pregnancy
  'high bp',
  'bp high',
  'bp ekkuva',
  'high blood pressure',
  'బీపీ ఎక్కువ',
  'అధిక బీపీ',
  'బీపీ',
  'bp badh',
  'tez bp',
  'बीपी',

  // High fever in a baby
  'high fever',
  'baby fever',
  'child fever',
  'తీవ్రమైన జ్వరం',
  'జ్వరం',
  'jwaram',
  'jvaram',
  'tez bukhar',
  'bukhar',
  'तेज बुखार',
  'बुखार',

  // Fits / convulsions
  'fits',
  'convulsion',
  'convulsions',
  'seizure',
  'మూర్ఛ',
  'ఫిట్స్',
  'moorcha',
  'daure',
  'mirgi',
  'दौरे',
  'मिर्गी',

  // No baby movement
  'no baby movement',
  'no movement',
  'baby not moving',
  'కదలిక లేదు',
  'కదలడం లేదు',
  'kadalika ledu',
  'baccha nahi hil',
  'movement nahi',
  'बच्चा नहीं हिल',
]

export function checkLocalDangerSigns(visit) {
  if (!visit) return { hasDanger: false, matchedKeywords: [] }

  const fields = [
    visit.transcript,
    Array.isArray(visit.symptoms) ? visit.symptoms.join(' ') : visit.symptoms,
    visit.measurements,
    visit.age_or_stage,
    visit.advice_given,
  ]

  const combined = fields
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  if (!combined) return { hasDanger: false, matchedKeywords: [] }

  const matched = DANGER_PATTERNS.filter((kw) => combined.includes(kw.toLowerCase()))
  return {
    hasDanger: matched.length > 0,
    matchedKeywords: matched,
  }
}
