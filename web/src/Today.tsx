import { useState, type FormEvent } from 'react'
import { ArrowRight, Check, Loader2, PhoneCall, Scale, Stethoscope } from 'lucide-react'
import type { Plan, Problem, Reply } from './api'
import { PageHead } from './Bottles'
import { ProblemList, ReplyCard, Sticker } from './Reply'
import { MicButton } from './voice'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const SLOTS = ['Morning', 'Afternoon', 'Evening'] as const

function SomethingWrong({ plan, session, reply, onCheck, limit }: {
  plan: Plan; session: string; reply: Reply | null; limit: number; onCheck: (msg: string) => Promise<void>
}) {
  const { she, him } = plan.pronouns
  const [said, setSaid] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!said.trim() || busy) return
    setBusy(true)
    try { await onCheck(said.trim()); setSaid('') } finally { setBusy(false) }
  }
  return (
    <section className="wrong" aria-labelledby="wrong-title">
      <h2 id="wrong-title"><Stethoscope size={22} aria-hidden /> Something feels wrong?</h2>
      <p>Describe what you're seeing. HomeStretch checks it against {plan.pronouns.her} warning signs and tells you how urgent it is.</p>
      <form onSubmit={submit} className="wrong-form">
        <div className="input-mic">
          <input value={said} onChange={(e) => setSaid(e.target.value)} maxLength={limit}
            placeholder={`${cap(she)}'s dizzy when ${she} stands up`} aria-label="Describe what you're seeing" />
          <MicButton onText={(t) => { setNote(''); setSaid(t.slice(0, limit)) }} onError={setNote} />
        </div>
        <button className="btn btn-primary" disabled={!said.trim() || busy}>
          {busy ? <><Loader2 size={18} className="spin" aria-hidden /> Checking</> : 'Check this now'}
        </button>
      </form>
      {note && <p className="mic-note" role="status">{note}</p>}
      {reply && !busy && <div className="wrong-reply" aria-live="polite"><ReplyCard reply={reply} session={session} them={him} /></div>}
    </section>
  )
}

function Organizer({ plan, given, onGiven }: { plan: Plan; given: Record<string, boolean>; onGiven: (k: string) => void }) {
  const doses = SLOTS.flatMap((slot) => plan.medications.filter((m) => m.slots.includes(slot)).map((m) => `${slot}:${m.id}`))
  const done = doses.filter((k) => given[k]).length
  return (
    <>
    <div className="dose-progress" role="progressbar" aria-valuemin={0} aria-valuemax={doses.length} aria-valuenow={done}
      aria-label="Doses given today">
      <div className="dose-progress-bar"><span style={{ width: `${doses.length ? (100 * done) / doses.length : 0}%` }} /></div>
      <span className="dose-progress-text">{done === doses.length && done > 0 ? 'Every dose given today' : `${done} of ${doses.length} doses given today`}</span>
    </div>
    <div className="organizer">
      {SLOTS.map((slot) => {
        const due = plan.medications.filter((m) => m.slots.includes(slot))
        if (!due.length) return null
        const done = due.filter((m) => given[`${slot}:${m.id}`]).length
        return (
          <section key={slot} className={`compartment compartment-${slot.toLowerCase()} ${done === due.length ? 'compartment-done' : ''}`}>
            <header>
              <h3>{slot}</h3>
              <span className="count">{done === due.length ? <><Check size={15} strokeWidth={3} aria-hidden /> All given</> : `${done} of ${due.length} given`}</span>
            </header>
            <ul>
              {due.map((m) => {
                const k = `${slot}:${m.id}`
                return (
                  <li key={k}>
                    <label className={`dose ${given[k] ? 'dose-given' : ''}`}>
                      <input type="checkbox" checked={!!given[k]} onChange={() => onGiven(k)} />
                      <span className="dose-pill" aria-hidden><Check size={15} strokeWidth={3} /></span>
                      <span className="dose-text">
                        <strong>{cap(m.plain_name)}</strong>
                        <span>{cap(m.name)} {m.dose}</span>
                      </span>
                      {m.changed && <Sticker tone={m.status.startsWith('new') ? 'info' : 'caution'}>{m.status.startsWith('new') ? 'New' : 'Changed'}</Sticker>}
                    </label>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
    </>
  )
}

/** A small line chart of the logged weights, so a jump is visible at a glance. */
function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null
  const w = 220, h = 54, pad = 8
  const lo = Math.min(...values) - 1, hi = Math.max(...values) + 1
  const x = (i: number) => pad + (i * (w - 2 * pad)) / (values.length - 1)
  const y = (v: number) => h - pad - ((v - lo) * (h - 2 * pad)) / (hi - lo)
  const pts = values.map((v, i) => `${x(i)},${y(v)}`).join(' ')
  const jump = values[values.length - 1] - values[values.length - 2] >= 3
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} role="img"
      aria-label={`Weights logged: ${values.map((v) => `${v.toFixed(1)} pounds`).join(', ')}`}>
      <polyline points={pts} fill="none" stroke="var(--teal)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {values.map((v, i) => (
        <circle key={i} cx={x(i)} cy={y(v)} r={i === values.length - 1 ? 5 : 3.5}
          fill={i === values.length - 1 && jump ? 'var(--red)' : 'var(--teal)'} stroke="#fff" strokeWidth="1.5" />
      ))}
    </svg>
  )
}

function Weight({ plan, weights, onLog }: { plan: Plan; weights: number[]; onLog: (w: number) => void }) {
  const [val, setVal] = useState('')
  const clinic = plan.contacts.find((c) => c.id === 'contact-1') ?? plan.contacts[0]
  const last = weights[weights.length - 1]
  const prev = weights[weights.length - 2]
  const jump = weights.length > 1 ? last - prev : 0
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const w = parseFloat(val)
    if (w >= 60 && w <= 400) { onLog(w); setVal('') }
  }
  return (
    <section className="card weight">
      <div className="weight-head">
        <Scale size={22} aria-hidden />
        <div>
          <h3>Morning weight</h3>
          <p className="muted">After the bathroom, before breakfast. Up 3 lb in a day or 5 lb in a week: call the clinic.</p>
        </div>
      </div>
      <form onSubmit={submit} className="weight-form">
        <label className="field">
          <input inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value.replace(/[^\d.]/g, ''))} placeholder="182" aria-label="Weight in pounds" />
          <span>lb</span>
        </label>
        <button className="btn btn-secondary" disabled={!val}>Log weight</button>
      </form>
      <Sparkline values={weights} />
      {weights.length > 0 && (
        jump >= 3 && clinic ? (
          <div className="reply reply-urgent reply-tier-1">
            <div className="reply-flag"><PhoneCall size={16} aria-hidden /> Call today</div>
            <p>Up {jump.toFixed(1)} lb since the last entry. Call {clinic.name} today: <a href={clinic.tel}>{clinic.phone}</a>.</p>
          </div>
        ) : (
          <p className="weight-log">Logged: {weights.map((w) => `${w.toFixed(1)} lb`).join(', ')}</p>
        )
      )}
    </section>
  )
}

function dateTile(when: string) {
  const m = when.match(/^(\w+), (\w+) (\d+), \d{4}(?: at (.*))?$/)
  if (!m) return null
  return { wd: m[1].slice(0, 3), mon: m[2].slice(0, 3), day: m[3], time: m[4] ?? '' }
}

function WhenToCall({ plan }: { plan: Plan }) {
  const groups = [
    { tier: 3, title: 'Call 911', tone: 'stop' },
    { tier: 2, title: 'Call right away', tone: 'caution' },
    { tier: 1, title: 'Call the clinic today', tone: 'caution' },
  ] as const
  return (
    <section className="card call-help" aria-labelledby="call-title">
      <h3 id="call-title">When to call for help</h3>
      <div className="signs">
        {groups.map((g) => {
          const signs = plan.warning_signs.filter((w) => w.tier === g.tier)
          if (!signs.length) return null
          return (
            <div key={g.tier} className={`sign-group sign-${g.tier}`}>
              <Sticker tone={g.tone}>{g.title}</Sticker>
              <ul>{signs.map((s) => <li key={s.id}>{s.sign}</li>)}</ul>
            </div>
          )
        })}
      </div>
      <div className="contact-buttons">
        {plan.contacts.map((c) => (
          <a key={c.id} className="contact" href={c.tel}>
            <PhoneCall size={18} aria-hidden />
            <span><strong>{c.name}</strong><small>{c.phone}{c.hours ? `, ${c.hours}` : ''}</small></span>
          </a>
        ))}
      </div>
    </section>
  )
}

export function TodayPage(props: {
  plan: Plan; session: string; limit: number; wrongReply: Reply | null; openItems: Problem[]; checked: boolean
  given: Record<string, boolean>; weights: number[]
  onCheck: (msg: string) => Promise<void>; onGiven: (k: string) => void; onWeight: (w: number) => void; goBottles: () => void
}) {
  const { plan } = props
  const appt = plan.appointments[0]
  const tile = appt ? dateTile(appt.when) : null
  return (
    <div className="page">
      <PageHead title={`${cap(plan.name)}'s plan for today`} sub={`${plan.today}, day ${plan.day} at home.`} />
      <SomethingWrong plan={plan} session={props.session} reply={props.wrongReply} onCheck={props.onCheck} limit={props.limit} />

      {props.openItems.length > 0 ? (
        <section className="block">
          <h2 className="block-title">To sort out</h2>
          <ProblemList problems={props.openItems} />
        </section>
      ) : !props.checked && (
        <button className="nudge" onClick={props.goBottles}>
          <span><strong>Haven't checked the bottles yet?</strong> It takes a minute and catches stopped or missing medicines.</span>
          <ArrowRight size={18} aria-hidden />
        </button>
      )}

      <section className="block">
        <h2 className="block-title">Medicines today</h2>
        <Organizer plan={plan} given={props.given} onGiven={props.onGiven} />
      </section>

      <div className="two-up">
        <Weight plan={plan} weights={props.weights} onLog={props.onWeight} />
        {appt && (
          <section className="card appt">
            <h3>Coming up</h3>
            <div className="appt-row">
              {tile && <div className="tile" aria-hidden><span>{tile.wd}</span><strong>{tile.day}</strong><span>{tile.mon}</span></div>}
              <div>
                <strong>{appt.with}</strong>
                <p className="muted">{tile?.time ? cap(tile.time) : appt.when}</p>
                <p className="muted">{appt.where}</p>
              </div>
            </div>
          </section>
        )}
      </div>

      <WhenToCall plan={plan} />
    </div>
  )
}
