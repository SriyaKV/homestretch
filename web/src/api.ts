// The website's only door to the HomeStretch API (api/server.py).
const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

export type Tone = 'stop' | 'caution' | 'info' | 'ok'
export type Problem = { label: string; title: string; tone: Tone; detail: string }

export type Reply =
  | {
      kind: 'reply'
      id: string
      tier: number | null
      text: string
      sources: string[]
      problems: Problem[]
      matches: string[]
      by: string
      fallback: boolean
    }
  | { kind: 'error' | 'limit'; text: string }

export type Med = {
  id: string; plain_name: string; name: string; dose: string; when: string; purpose: string
  status: string; changed: boolean; slots: string[]
}
export type Contact = { id: string; name: string; phone: string; hours?: string; tel: string }
export type Plan = {
  id: string; name: string; full_name: string; age: number | null
  pronouns: { she: string; him: string; her: string }
  day: number; today: string; discharged: string
  medications: Med[]
  stopped: { id: string; name: string; note: string }[]
  instructions: { id: string; text: string }[]
  warning_signs: { id: string; tier: number; sign: string; action: string }[]
  contacts: Contact[]
  appointments: { id: string; with: string; when: string; where: string }[]
  samples: { index: number; caption: string; url: string }[]
}
export type Started = { session: string; tester: string; plan: Plan; limits: { chars: number; photos: number } }
export type Parent = { id: string; name: string; age: number | null }

export class SessionEnded extends Error {}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(BASE + path, init)
  } catch {
    throw new Error("Can't reach HomeStretch right now. Check your connection and try again. In an emergency, call 911.")
  }
  if (res.status === 404 && path !== '/api/start') throw new SessionEnded('This session has ended. Please start again.')
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Something went wrong. Please try again.')
  return body as T
}

const json = (data: unknown): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
})

export const api = {
  url: (path: string) => BASE + path,
  health: () => call<{ ok: boolean }>('/api/health'),
  parents: () => call<Parent[]>('/api/parents'),
  start: (by: { code?: string; patient?: string }) => call<Started>('/api/start', json(by)),
  ask: (session: string, message: string) => call<Reply>('/api/ask', json({ session, message })),
  bottles: (session: string, sample: number[], photos: File[]) => {
    const form = new FormData()
    form.append('session', session)
    form.append('sample', sample.join(','))
    photos.forEach((p) => form.append('photos', p))
    return call<Reply>('/api/bottles', { method: 'POST', body: form })
  },
  openItems: (session: string) => call<Problem[]>(`/api/open-items?session_id=${encodeURIComponent(session)}`),
  rate: (session: string, reply: string, thumbs: 'up' | 'down' | null) =>
    call<{ ok: boolean }>('/api/feedback', json({ session, reply, thumbs })),
  survey: (session: string, scores: Record<string, number | null>, comment: string) =>
    call<{ ok: boolean }>('/api/survey', json({ session, scores, comment })),
}
