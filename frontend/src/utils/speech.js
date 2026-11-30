export function speakText(text, lang = 'te', onEndCallback = null) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) {
    if (typeof onEndCallback === 'function') {
      setTimeout(onEndCallback, 100)
    }
    return
  }

  try {
    window.speechSynthesis.cancel()

    // Resume audio context if browser paused speech synthesis
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume()
    }

    const utterance = new SpeechSynthesisUtterance(text)
    const voices = window.speechSynthesis.getVoices()

    if (lang === 'te') {
      const teluguVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('te'))
      if (teluguVoice) {
        utterance.voice = teluguVoice
        utterance.lang = teluguVoice.lang
      } else {
        const indianEn = voices.find((v) => v.lang && v.lang.toLowerCase() === 'en-in')
        if (indianEn) utterance.voice = indianEn
        utterance.lang = indianEn ? indianEn.lang : 'en-IN'
      }
    } else {
      const indianEn = voices.find((v) => v.lang && v.lang.toLowerCase() === 'en-in')
      const anyEn = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('en'))
      if (indianEn) {
        utterance.voice = indianEn
        utterance.lang = indianEn.lang
      } else if (anyEn) {
        utterance.voice = anyEn
        utterance.lang = anyEn.lang
      } else {
        utterance.lang = 'en-US'
      }
    }

    utterance.rate = 0.95
    utterance.pitch = 1

    let hasEnded = false
    const finish = () => {
      if (!hasEnded) {
        hasEnded = true
        if (typeof onEndCallback === 'function') {
          onEndCallback()
        }
      }
    }

    utterance.onend = finish
    utterance.onerror = finish

    // Chrome bug workaround: force resume if speech hangs
    window.speechSynthesis.speak(utterance)
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume()
    }
  } catch {
    if (typeof onEndCallback === 'function') {
      onEndCallback()
    }
  }
}

export function stopSpeaking() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel()
  }
}
