// Voice, with the browser's own speech tools: talk instead of typing, and hear an answer read aloud.
// Nothing is recorded or sent anywhere except the text that ends up in the box.
import { useEffect, useRef, useState } from 'react'
import { Mic, Square, Volume2 } from 'lucide-react'

type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null
  start: () => void; stop: () => void
}
const SR = (window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition })
const Recognizer = SR.SpeechRecognition ?? SR.webkitSpeechRecognition
export const canListen = !!Recognizer
export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window

/** A microphone button that fills a text box with what the caregiver says. */
export function MicButton({ onText, onError }: { onText: (t: string) => void; onError?: (msg: string) => void }) {
  const [on, setOn] = useState(false)
  const rec = useRef<Recognition | null>(null)
  useEffect(() => () => rec.current?.stop(), [])
  if (!canListen) return null
  const toggle = () => {
    if (on) { rec.current?.stop(); return }
    const r = new Recognizer!()
    r.lang = 'en-US'
    r.interimResults = true
    r.continuous = false
    r.onresult = (e) => onText(Array.from(e.results).map((x) => x[0].transcript).join(' '))
    r.onend = () => setOn(false)
    r.onerror = (e) => {
      setOn(false)
      onError?.(e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'Voice input needs microphone permission. You can type instead.'
        : "Didn't catch that. Try again or type it.")
    }
    rec.current = r
    try { r.start(); setOn(true) } catch { setOn(false) }
  }
  return (
    <button type="button" className={`mic ${on ? 'mic-on' : ''}`} onClick={toggle}
      aria-label={on ? 'Stop listening' : 'Speak instead of typing'} aria-pressed={on}>
      {on ? <Square size={16} fill="currentColor" /> : <Mic size={19} />}
    </button>
  )
}

/** Reads an answer aloud, for caregivers who would rather listen. */
export function ListenButton({ text }: { text: string }) {
  const [on, setOn] = useState(false)
  useEffect(() => () => { if (on) window.speechSynthesis.cancel() }, [on])
  if (!canSpeak || !text) return null
  const toggle = () => {
    const synth = window.speechSynthesis
    if (on) { synth.cancel(); setOn(false); return }
    synth.cancel()
    const u = new SpeechSynthesisUtterance(text.replace(/\*\*/g, ''))
    u.rate = 0.95
    u.onend = () => setOn(false)
    u.onerror = () => setOn(false)
    synth.speak(u)
    setOn(true)
  }
  return (
    <button type="button" className="listen" onClick={toggle} aria-pressed={on}>
      {on ? <Square size={13} fill="currentColor" aria-hidden /> : <Volume2 size={16} aria-hidden />}
      {on ? 'Stop' : 'Listen'}
    </button>
  )
}
