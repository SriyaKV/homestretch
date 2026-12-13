import { useEffect, useState } from 'react'
import { CalendarCheck, LogOut, MessageCircleQuestion, MessageSquareHeart, Phone, PhoneCall, Pill, X } from 'lucide-react'
import { api, SessionEnded, type Plan, type Problem, type Reply, type Started } from './api'
import { AskPage, type Turn } from './Ask'
import { BottlesPage, type Checked } from './Bottles'
import { Logo } from './Logo'
import { Survey } from './Survey'
import { TodayPage } from './Today'
import { Welcome } from './Welcome'

type Tab = 'bottles' | 'today' | 'ask'
const TABS: { id: Tab; label: string; Icon: typeof Pill }[] = [
  { id: 'bottles', label: 'Bottles', Icon: Pill },
  { id: 'today', label: 'Today', Icon: CalendarCheck },
  { id: 'ask', label: 'Ask', Icon: MessageCircleQuestion },
]

function CallList({ plan }: { plan: Plan }) {
  return (
    <div className="call-list">
      <a className="call-911" href="tel:911"><PhoneCall size={20} aria-hidden /> <span><strong>Emergency: call 911</strong></span></a>
      {plan.contacts.map((c) => (
        <a key={c.id} className="call-row" href={c.tel}>
          <Phone size={17} aria-hidden />
          <span><strong>{c.name}</strong><small>{c.phone}</small></span>
        </a>
      ))}
    </div>
  )
}

function Main({ start, onExit }: { start: Started; onExit: (msg?: string) => void }) {
  const { session, plan, limits } = start
  const [tab, setTab] = useState<Tab>('bottles')
  const [bottleResult, setBottleResult] = useState<Reply | null>(null)
  const [checked, setChecked] = useState<Checked[]>([])
  const [openItems, setOpenItems] = useState<Problem[]>([])
  const [thread, setThread] = useState<Turn[]>([])
  const [wrongReply, setWrongReply] = useState<Reply | null>(null)
  const [given, setGiven] = useState<Record<string, boolean>>({})
  const [weights, setWeights] = useState<number[]>([])
  const [survey, setSurvey] = useState(false)
  const [calls, setCalls] = useState(false)

  useEffect(() => { window.scrollTo({ top: 0 }) }, [tab])
  const ended = (e: unknown) => { if (e instanceof SessionEnded) onExit(e.message) }

  const ask = async (message: string): Promise<Reply> => {
    setThread((t) => [...t, { role: 'user', text: message }])
    let reply: Reply
    try { reply = await api.ask(session, message) } catch (e) {
      ended(e)
      reply = { kind: 'error', text: (e as Error).message }
    }
    setThread((t) => [...t, { role: 'assistant', reply }])
    return reply
  }
  const onBottles = (r: Reply | null, shelf: Checked[]) => {
    checked.forEach((p) => p.url.startsWith('blob:') && URL.revokeObjectURL(p.url))
    setChecked(shelf)
    setBottleResult(r)
    if (r?.kind === 'reply' && r.open_items) setOpenItems(r.open_items)
    else if (r) api.openItems(session).then(setOpenItems).catch(ended)
  }

  return (
    <div className="shell">
      <aside className="rail">
        <Logo />
        <div className="patient">
          <span className="patient-label">Caring for</span>
          <strong className="patient-name">{plan.name}</strong>
          <span className="patient-meta">{plan.age ? `${plan.age} years old` : ''}</span>
          <span className="patient-day"><span className="day-num">Day {plan.day}</span> at home</span>
        </div>
        <nav className="rail-nav" aria-label="Sections">
          {TABS.map(({ id, label, Icon }) => (
            <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
              <Icon size={20} aria-hidden /> {label}
              {id === 'today' && openItems.length > 0 && <span className="badge">{openItems.length}</span>}
            </button>
          ))}
        </nav>
        <div className="rail-calls">
          <h2>Call for help</h2>
          <CallList plan={plan} />
        </div>
        <div className="rail-foot">
          <button className="link-btn" onClick={() => setSurvey(true)}><MessageSquareHeart size={17} aria-hidden /> Give feedback</button>
          <button className="link-btn" onClick={() => onExit()}><LogOut size={17} aria-hidden /> Switch parent</button>
        </div>
      </aside>

      <header className="topbar">
        <div className="topbar-who">
          <span className="patient-label">Caring for</span>
          <strong>{plan.name}<span className="topbar-day">Day {plan.day} at home</span></strong>
        </div>
        <button className="btn btn-call" onClick={() => setCalls(true)}><Phone size={17} aria-hidden /> Call</button>
      </header>

      <main className="main" id="main">
        {tab === 'bottles' && (
          <BottlesPage session={session} plan={plan} limit={limits.photos} result={bottleResult} checked={checked}
            onResult={onBottles} onNext={() => setTab('today')} onEnded={ended} />
        )}
        {tab === 'today' && (
          <TodayPage plan={plan} session={session} limit={limits.chars} wrongReply={wrongReply} openItems={openItems}
            checked={bottleResult?.kind === 'reply' && !bottleResult.fallback} given={given} weights={weights}
            onCheck={async (m) => { setWrongReply(await ask(m)) }}
            onGiven={(k) => setGiven((g) => ({ ...g, [k]: !g[k] }))}
            onWeight={(w) => setWeights((x) => [...x, w])} goBottles={() => setTab('bottles')} />
        )}
        {tab === 'ask' && (
          <AskPage plan={plan} session={session} thread={thread} limit={limits.chars} onAsk={async (m) => { await ask(m) }} />
        )}
        <footer className="main-foot">
          <span>Made-up patients for a class project. Not medical advice.</span>
          <span className="main-foot-links">
            <button className="link-btn" onClick={() => setSurvey(true)}>Give feedback</button>
            <button className="link-btn" onClick={() => onExit()}>Switch parent</button>
          </span>
        </footer>
      </main>

      <nav className="tabbar" aria-label="Sections">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            <span className="tab-icon"><Icon size={22} aria-hidden />{id === 'today' && openItems.length > 0 && <span className="badge">{openItems.length}</span>}</span>
            {label}
          </button>
        ))}
      </nav>

      {calls && (
        <div className="sheet-backdrop" onClick={() => setCalls(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Call for help" onClick={(e) => e.stopPropagation()}>
            <header><h2>Call for help</h2><button className="icon-btn" onClick={() => setCalls(false)} aria-label="Close"><X size={20} /></button></header>
            <CallList plan={plan} />
          </div>
        </div>
      )}
      <Survey session={session} open={survey} onClose={() => setSurvey(false)} />
    </div>
  )
}

export default function App() {
  const [start, setStart] = useState<Started | null>(null)
  const [notice, setNotice] = useState('')
  if (!start) return (
    <>
      {notice && <div className="notice" role="status">{notice}</div>}
      <Welcome onStart={(s) => { setNotice(''); setStart(s); window.scrollTo({ top: 0 }) }} />
    </>
  )
  return <Main key={start.session} start={start} onExit={(msg) => { setNotice(msg ?? ''); setStart(null) }} />
}
