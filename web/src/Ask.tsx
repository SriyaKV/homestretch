import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ArrowUp, Loader2 } from 'lucide-react'
import type { Plan, Reply } from './api'
import { ReplyCard } from './Reply'
import { MicButton } from './voice'

export type Turn = { role: 'user'; text: string } | { role: 'assistant'; reply: Reply }
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function AskPage({ plan, session, thread, limit, onAsk }: {
  plan: Plan; session: string; thread: Turn[]; limit: number; onAsk: (msg: string) => Promise<void>
}) {
  const { she, him, her } = plan.pronouns
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const starters = [
    `Does the water pill make ${him} lose potassium?`,
    `Can ${she} take Advil for ${her} knee?`,
    'What should I ask the pharmacy about the bottles?',
  ]
  useEffect(() => {
    // An emergency reply scrolls to its top, so the Call 911 button is never under the question box
    const last = thread[thread.length - 1]
    const urgent = last?.role === 'assistant' && last.reply.kind === 'reply' && last.reply.tier === 3
    const all = document.querySelectorAll('.thread .emergency')
    const el = urgent && all.length ? all[all.length - 1] : end.current
    el?.scrollIntoView({ behavior: 'smooth', block: urgent ? 'start' : 'end' })
  }, [thread, busy])
  useEffect(() => {
    const el = box.current
    if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px` }
  }, [msg])

  const send = async (text: string) => {
    if (!text.trim() || busy) return
    setBusy(true); setMsg('')
    try { await onAsk(text.trim()) } finally { setBusy(false); box.current?.focus() }
  }
  const submit = (e: FormEvent) => { e.preventDefault(); send(msg) }
  const enter = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(msg) }
  }

  return (
    <div className="page page-ask">
      <header className="page-head">
        <h1>Ask about {cap(plan.name)}'s care</h1>
        <p>Medicines, the plan, or how {she}'s feeling. Answers come only from {her} discharge plan and the official drug labels, and say when to call someone instead.</p>
      </header>

      <div className="thread" aria-live="polite">
        {thread.map((t, i) =>
          t.role === 'user'
            ? <div key={i} className="bubble-user"><p>{t.text}</p></div>
            : <div key={i} className="bubble-bot"><ReplyCard reply={t.reply} session={session} them={him} /></div>,
        )}
        {busy && (
          <div className="bubble-bot">
            <div className="thinking"><Loader2 size={18} className="spin" aria-hidden /> Checking {her} plan and the drug labels…</div>
          </div>
        )}
        {!busy && starters.some((s) => !thread.some((t) => t.role === 'user' && t.text === s)) && (
          <div className="starters">
            <p className="muted">{thread.length ? 'Ask something else:' : 'Try one of these:'}</p>
            {starters.filter((s) => !thread.some((t) => t.role === 'user' && t.text === s)).map((s) => (
              <button key={s} className="starter" onClick={() => send(s)} disabled={busy}>{s}</button>
            ))}
          </div>
        )}
        <div ref={end} className="thread-end" />
      </div>

      {note && <p className="mic-note" role="status">{note}</p>}
      <form className="composer" onSubmit={submit}>
        <textarea ref={box} rows={1} value={msg} maxLength={limit} onChange={(e) => setMsg(e.target.value)} onKeyDown={enter}
          placeholder={`Ask a question about ${her} care`} aria-label="Your question" />
        {msg.length > limit - 80 && <span className="count-left">{limit - msg.length}</span>}
        <MicButton onText={(t) => { setNote(''); setMsg(t.slice(0, limit)) }} onError={setNote} />
        <button className="send" disabled={!msg.trim() || busy} aria-label="Send">
          <ArrowUp size={20} strokeWidth={2.5} />
        </button>
      </form>
    </div>
  )
}
