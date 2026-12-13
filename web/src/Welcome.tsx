import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, Loader2 } from 'lucide-react'
import { api, type Parent, type Started } from './api'
import { Logo } from './Logo'

/** Three amber pharmacy bottles; the auxiliary stickers land on them one after another. Tap one to see why. */
function Bottles() {
  const [pick, setPick] = useState<number | null>(null)
  const bottles = [
    { tone: 'stop', sticker: 'Stopped at discharge', name: 'Digoxin', dose: '0.125 mg', tilt: -6,
      why: 'The hospital stopped this one, but the old bottle is still in the cabinet. HomeStretch says to set it aside and ask the pharmacist.' },
    { tone: 'caution', sticker: 'Dose changed', name: 'Lasix', dose: '40 mg', tilt: 4,
      why: 'The discharge list has a new dose. The bottle at home still has the old one, so HomeStretch says which dose the plan wants.' },
    { tone: 'ok', sticker: 'Matches the plan', name: 'Lisinopril', dose: '10 mg', tilt: -3,
      why: 'Same medicine, same dose as the discharge list. Nothing to do.' },
  ]
  return (
    <div className="hero-art-wrap">
    <div className="hero-art">
      {bottles.map((b, i) => (
        <button key={i} type="button" className={`vial vial-${i}`} aria-pressed={pick === i}
          aria-label={`${b.name}: ${b.sticker}`} onClick={() => setPick(pick === i ? null : i)}>
          <div className="vial-cap" />
          <div className="vial-body">
            <div className="vial-label">
              <span className="vial-rx">Rx</span>
              <span className="vial-name">{b.name}</span>
              <span className="vial-dose">{b.dose}</span>
              <span className="vial-line" />
              <span className="vial-line short" />
            </div>
          </div>
          <span className={`sticker sticker-${b.tone} vial-sticker`} style={{ '--tilt': `${b.tilt}deg`, '--i': i } as React.CSSProperties}>
            {b.sticker}
          </span>
        </button>
      ))}
    </div>
    <p className="hero-why" aria-live="polite">
      {pick === null ? 'Tap a bottle to see what its sticker means.' : <><strong>{bottles[pick].name}:</strong> {bottles[pick].why}</>}
    </p>
    </div>
  )
}

export function Welcome({ onStart }: { onStart: (s: Started) => void }) {
  const [parents, setParents] = useState<Parent[]>([])
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [waking, setWaking] = useState(false)
  const [ai, setAi] = useState<string>('')

  useEffect(() => {
    const slow = setTimeout(() => setWaking(true), 2500) // a free host may be asleep: say so instead of looking broken
    api.parents()
      .then(setParents)
      .catch(() => setError("Can't reach HomeStretch right now. Please try again in a minute."))
      .finally(() => { clearTimeout(slow); setWaking(false) })
    api.health().then((h) => setAi(h.ai ?? '')).catch(() => {})
    return () => clearTimeout(slow)
  }, [])

  const start = async (by: { code?: string; patient?: string }, key: string) => {
    setBusy(key); setError('')
    try {
      onStart(await api.start(by))
    } catch (e) {
      setError((e as Error).message)
      setBusy(null)
    }
  }
  const submitCode = (e: FormEvent) => {
    e.preventDefault()
    if (!/^t[1-5]$/i.test(code.trim())) { setError('Tester codes are T1 to T5.'); return }
    start({ code: code.trim() }, 'code')
  }

  return (
    <div className="welcome">
      <header className="welcome-top">
        <Logo />
      </header>

      <section className="hero">
        <div className="hero-copy">
          <h1>Home from the hospital. Now let's get the medicines right.</h1>
          <p className="lede">
            After a heart-failure stay, the pills at home rarely match the new discharge list. HomeStretch checks every
            bottle against it, lays out today's plan, and tells you when to call for help.
          </p>
          <ul className="hero-points">
            <li><strong>Check the bottles</strong> with a photo of each label</li>
            <li><strong>Know today's plan:</strong> pills, weight and appointments</li>
            <li><strong>Know when to call,</strong> and whom</li>
          </ul>
        </div>
        <Bottles />
      </section>

      <section className="start" aria-labelledby="start-title">
        <div className="start-parents">
          <h2 id="start-title">Try it with a practice parent</h2>
          <p className="muted">Each one has a made-up discharge plan and a cabinet of bottle photos.</p>
          <div className="parent-grid">
            {parents.length === 0 && !error && (
              <p className="muted waking">
                <Loader2 className="spin" size={18} aria-hidden />
                {waking ? 'Waking up HomeStretch. The first visit can take up to a minute.' : 'Loading…'}
              </p>
            )}
            {parents.map((p) => (
              <button key={p.id} type="button" className="parent" disabled={busy !== null} onClick={() => start({ patient: p.id }, p.id)}>
                <span className="parent-initial" aria-hidden>{p.name[0]}</span>
                <span className="parent-name">{p.name}<small>Age {p.age}</small></span>
                {busy === p.id ? <Loader2 className="spin" size={18} aria-hidden /> : <ArrowRight size={18} aria-hidden />}
              </button>
            ))}
          </div>
        </div>
        <form className="start-code" onSubmit={submitCode}>
          <label htmlFor="code"><strong>Have a tester code?</strong></label>
          <div className="code-row">
            <input id="code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="T3" maxLength={4}
              autoComplete="off" aria-describedby="code-help" />
            <button className="btn btn-primary" disabled={busy !== null}>
              {busy === 'code' ? <Loader2 className="spin" size={18} aria-hidden /> : 'Start'}
            </button>
          </div>
          <small id="code-help" className="muted">Codes T1 to T5 open your tester's parent.</small>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>

      {ai === 'no_key' && (
        <p className="ai-off" role="status">
          The AI isn't connected yet: the host has no API key, so answers will only give the plan's phone numbers.
        </p>
      )}
      <footer className="disclaimer">
        A class project (INFO 7375, Northeastern University). Every parent here is made up: please don't type real
        health information. Not medical advice. In an emergency, call 911.
      </footer>
    </div>
  )
}
