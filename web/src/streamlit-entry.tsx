// Entry point when the website runs inside Streamlit (web/streamlit_app.py, Streamlit Community Cloud).
// Streamlit calls this module's default export on every script run. The site is mounted once, on <body>, and each
// call only delivers the answers to pending requests. Requests go one at a time as component trigger values.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { useChannel } from './api'
import './styles.css'

type Answer = { ok: true; body: unknown } | { ok: false; status: number; message: string }
type Component = {
  data: { responses?: Record<string, Answer> } | null
  setTriggerValue: (name: string, value: unknown) => void
}
type Pending = { id: string; op: string; payload: Record<string, unknown>; ok: (v: unknown) => void; fail: (e: unknown) => void }

const FONTS = [
  'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;500;700&display=swap',
  'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&display=swap',
  'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,400..800&display=swap',
]
const TIMEOUT_MS = 150_000

const state = {
  mounted: false,
  send: null as Component['setTriggerValue'] | null,
  queue: [] as Pending[],
  current: null as (Pending & { timer: number }) | null,
}

function pump() {
  if (state.current || !state.queue.length || !state.send) return
  const next = state.queue.shift()!
  const timer = window.setTimeout(() => finish({ ok: false, status: 504, message:
    'This is taking too long. Please try again. In an emergency, call 911.' }), TIMEOUT_MS)
  state.current = { ...next, timer }
  state.send('req', { id: next.id, op: next.op, payload: next.payload })
}

function finish(answer: Answer) {
  const c = state.current
  if (!c) return
  window.clearTimeout(c.timer)
  state.current = null
  if (answer.ok) c.ok(answer.body)
  else c.fail({ status: answer.status, message: answer.message })
  pump()
}

let seq = 0
useChannel((op, payload) => new Promise((ok, fail) => {
  state.queue.push({ id: `${Date.now().toString(36)}-${++seq}`, op, payload, ok, fail })
  pump()
}))

export default function homestretch(component: Component) {
  state.send = component.setTriggerValue
  if (!state.mounted) {
    state.mounted = true
    document.documentElement.classList.add('hs-streamlit')
    for (const href of FONTS) {
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = href
      document.head.appendChild(link)
    }
    const host = document.createElement('div')
    host.id = 'homestretch'
    document.body.appendChild(host)
    createRoot(host).render(<StrictMode><App /></StrictMode>)
  }
  const answer = state.current && component.data?.responses?.[state.current.id]
  if (answer) finish(answer)
  else pump()
  return () => {} // keep the site mounted across Streamlit reruns
}
