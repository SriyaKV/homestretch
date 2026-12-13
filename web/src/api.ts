// The website's only door to HomeStretch. Two ways in, same requests:
// - fetch() to the FastAPI web API (api/server.py), when the site is hosted on its own
// - a Streamlit component channel (web/streamlit_app.py), when the site runs inside Streamlit
const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

export type Tone = 'stop' | 'caution' | 'info' | 'ok'
export type Problem = { label: string; title: string; tone: Tone; detail: string; photo?: number | null }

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
      open_items?: Problem[]
      cabinet?: Problem[]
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

/** A host that answers requests by name (the Streamlit channel). Rejects with {status, message} on refusal. */
export type Channel = (op: string, payload: Record<string, unknown>) => Promise<unknown>
let channel: Channel | null = null
export const useChannel = (c: Channel) => { channel = c }

const OFFLINE = "Can't reach HomeStretch right now. Check your connection and try again. In an emergency, call 911."

async function viaChannel<T>(op: string, payload: Record<string, unknown>): Promise<T> {
  try {
    return (await channel!(op, payload)) as T
  } catch (e) {
    const err = e as { status?: number; message?: string }
    if (err.status === 404) throw new SessionEnded(err.message || 'This session has ended. Please start again.')
    throw new Error(err.message || OFFLINE)
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(BASE + path, init)
  } catch {
    throw new Error(OFFLINE)
  }
  if (res.status === 404 && path !== '/api/start') throw new SessionEnded('This session has ended. Please start again.')
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Something went wrong. Please try again.')
  return body as T
}

const json = (data: unknown): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
})

/** Phone photos are often 4000 px and several MB: send at most 1600 px as JPEG. Labels stay readable. */
async function shrink(file: File): Promise<Blob> {
  try {
    const img = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.width * scale)
    canvas.height = Math.round(img.height * scale)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b ?? file), 'image/jpeg', 0.86))
  } catch {
    return file
  }
}

const dataUrl = (b: Blob) => new Promise<string>((ok, fail) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result))
  r.onerror = () => fail(r.error)
  r.readAsDataURL(b)
})

export type Health = { ok: boolean; ai?: 'ready' | 'no_key' | 'mock' }

export const api = {
  url: (path: string) => (path.startsWith('data:') || path.startsWith('blob:') ? path : BASE + path),
  health: () => (channel ? viaChannel<Health>('health', {}) : call<Health>('/api/health')),
  parents: () => (channel ? viaChannel<Parent[]>('parents', {}) : call<Parent[]>('/api/parents')),
  start: (by: { code?: string; patient?: string }) =>
    channel ? viaChannel<Started>('start', by) : call<Started>('/api/start', json(by)),
  ask: (session: string, message: string) =>
    channel ? viaChannel<Reply>('ask', { session, message }) : call<Reply>('/api/ask', json({ session, message })),
  bottles: async (session: string, sample: number[], photos: File[]) => {
    const small = await Promise.all(photos.map(shrink))
    if (channel) return viaChannel<Reply>('bottles', { session, sample, photos: await Promise.all(small.map(dataUrl)) })
    const form = new FormData()
    form.append('session', session)
    form.append('sample', sample.join(','))
    small.forEach((p, i) => form.append('photos', p, `photo-${i + 1}.jpg`))
    return call<Reply>('/api/bottles', { method: 'POST', body: form })
  },
  openItems: (session: string) =>
    channel ? viaChannel<Problem[]>('open_items', { session })
      : call<Problem[]>(`/api/open-items?session_id=${encodeURIComponent(session)}`),
  rate: (session: string, reply: string, thumbs: 'up' | 'down' | null) =>
    channel ? viaChannel<{ ok: boolean }>('feedback', { session, reply, thumbs })
      : call<{ ok: boolean }>('/api/feedback', json({ session, reply, thumbs })),
  survey: (session: string, scores: Record<string, number | null>, comment: string) =>
    channel ? viaChannel<{ ok: boolean }>('survey', { session, scores, comment })
      : call<{ ok: boolean }>('/api/survey', json({ session, scores, comment })),
}
