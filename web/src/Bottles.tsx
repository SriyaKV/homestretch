import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Camera, Check, ChevronDown, CircleCheck, ImagePlus, RotateCcw, X } from 'lucide-react'
import { api, type Plan, type Problem, type Reply } from './api'
import { ProblemList, ReplyCard, Sticker } from './Reply'
import { Working } from './Working'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export type Checked = { url: string; caption: string }

/** The checked photos laid out like a cabinet shelf, each with the sticker the check gave it. Tap one for details. */
function Cabinet({ photos, stickers }: { photos: Checked[]; stickers: Problem[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const byPhoto = new Map(stickers.map((s) => [s.photo!, s]))
  const shown = photos.map((p, i) => ({ ...p, n: i + 1, s: byPhoto.get(i + 1) })).filter((p) => p.s)
  if (!shown.length) return null
  const sel = shown.find((p) => p.n === open)
  return (
    <section className="block cabinet" aria-label="Your bottles, one sticker each">
      <h3 className="block-title">Your bottles</h3>
      <ul className="cabinet-grid slap-in">
        {shown.map((p, i) => (
          <li key={p.n} style={{ '--i': i } as React.CSSProperties}>
            <button className={`bottle bottle-${p.s!.tone}`} aria-pressed={open === p.n} onClick={() => setOpen(open === p.n ? null : p.n)}>
              <img src={api.url(p.url)} alt={`Photo ${p.n}: ${p.caption}`} />
              <Sticker tone={p.s!.tone} tilt={i % 2 ? 2 : -2}>{p.s!.title}</Sticker>
            </button>
          </li>
        ))}
      </ul>
      {sel && (
        <p className={`cabinet-detail cabinet-${sel.s!.tone}`} aria-live="polite">
          <strong>Photo {sel.n}:</strong> {sel.s!.detail.replace(/\s*\(photo \d+\)/i, '')}
        </p>
      )}
    </section>
  )
}

export function BottlesPage({ session, plan, limit, result, checked, onResult, onNext, onEnded }: {
  session: string; plan: Plan; limit: number; result: Reply | null; checked: Checked[]
  onResult: (r: Reply | null, checked: Checked[]) => void; onNext: () => void; onEnded: (e: unknown) => void
}) {
  const { her, him } = plan.pronouns
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])

  const total = picked.size + files.length
  const toggle = (i: number) => setPicked((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n })
  const all = picked.size === plan.samples.length
  const addFiles = (list: FileList | null) => {
    if (!list) return
    setFiles((f) => [...f, ...Array.from(list).filter((x) => /^image\/(png|jpe?g)$/.test(x.type))])
  }

  const check = async () => {
    if (total > limit) { setError(`Up to ${limit} photos at a time.`); return }
    setBusy(true); setError('')
    const order = [...picked].sort((a, b) => a - b)
    // The same order the server numbers them in: sample photos first, then the visitor's own
    const shelf: Checked[] = [
      ...order.map((i) => ({ url: plan.samples[i].url, caption: plan.samples[i].caption })),
      ...files.map((f, i) => ({ url: URL.createObjectURL(f), caption: `Your photo ${i + 1}` })),
    ]
    try {
      onResult(await api.bottles(session, order, files), shelf)
      setPicked(new Set()); setFiles([])
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (e) {
      shelf.forEach((p) => p.url.startsWith('blob:') && URL.revokeObjectURL(p.url))
      setError((e as Error).message); onEnded(e)
    } finally {
      setBusy(false)
    }
  }

  if (busy) {
    return (
      <div className="page">
        <PageHead title={`Checking ${total} bottle${total === 1 ? '' : 's'}`} sub="Most checks take under a minute. Please keep this page open." />
        <Working steps={['Reading each label', 'Checking the medicine names', `Comparing with ${her} discharge list`]} />
      </div>
    )
  }

  if (result) {
    const failed = result.kind !== 'reply' || result.fallback
    const ok = result.kind === 'reply' ? result.matches : []
    const problems = result.kind === 'reply' ? result.problems : []
    const stickers = result.kind === 'reply' ? result.cabinet ?? [] : []
    const missing = problems.filter((p) => !p.photo)
    const sub = failed ? 'Nothing was checked, so nothing below is a result.'
      : problems.length
        ? `${problems.length} thing${problems.length > 1 ? 's' : ''} to sort out${ok.length ? `, and ${ok.length} bottle${ok.length > 1 ? 's' : ''} match the plan` : ''}.`
        : ok.length ? `Every bottle matches ${her} plan.` : 'No medicines could be read from these photos.'
    return (
      <div className="page">
        <PageHead title={failed ? "The check couldn't run" : 'What the check found'} sub={sub} />
        {!failed && (
          <div className="tally" aria-hidden>
            <span className="tally-item tally-stop"><strong>{problems.length}</strong> to sort out</span>
            <span className="tally-item tally-ok"><strong>{ok.length}</strong> match the plan</span>
          </div>
        )}
        {!failed && <Cabinet photos={checked} stickers={stickers} />}
        {!failed && (stickers.length ? missing : problems).length > 0 && (
          <section className="block">
            {stickers.length > 0 && <h3 className="block-title">Not in the cabinet</h3>}
            <ProblemList problems={stickers.length ? missing : problems} slap />
          </section>
        )}
        <section className="block">
          <h3 className="block-title">{failed ? 'What you can do now' : 'What to do'}</h3>
          <ReplyCard reply={result} session={session} them={him} />
        </section>
        {!failed && ok.length > 0 && stickers.length === 0 && (
          <details className="matches">
            <summary>
              <CircleCheck size={19} aria-hidden /> {ok.length} bottle{ok.length > 1 ? 's' : ''} match{ok.length === 1 ? 'es' : ''} the plan
              <ChevronDown size={18} className="chev" aria-hidden />
            </summary>
            <ul>{ok.map((m, i) => <li key={i}>{m}</li>)}</ul>
          </details>
        )}
        <div className="actions">
          {failed
            ? <button className="btn btn-primary btn-wide" onClick={() => onResult(null, [])}><RotateCcw size={17} aria-hidden /> Try again</button>
            : <button className="btn btn-primary btn-wide" onClick={onNext}>Next: {her} plan for today <ArrowRight size={18} aria-hidden /></button>}
          {!failed && (
            <button className="btn btn-quiet" onClick={() => onResult(null, [])}>
              <RotateCcw size={17} aria-hidden /> Check other bottles
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="page">
      <PageHead title={`First, check ${her} bottles`}
        sub={`Take a photo of every medicine bottle at home. HomeStretch reads each label and compares it with ${her} discharge list, so nothing stopped, doubled or missing slips through.`} />

      <div className="upload" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files) }}>
        <input ref={input} type="file" accept="image/png,image/jpeg" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
        <Camera size={30} aria-hidden className="upload-icon" />
        <div>
          <strong>Add label photos</strong>
          <p className="muted">One photo per bottle, label facing the camera. On a phone you can take them with the camera.</p>
        </div>
        <button className="btn btn-secondary" onClick={() => input.current?.click()}>
          <ImagePlus size={18} aria-hidden /> Choose photos
        </button>
      </div>

      {files.length > 0 && (
        <ul className="thumbs thumbs-own" aria-label="Your photos">
          {files.map((_, i) => (
            <li key={i} className="thumb">
              <img src={previews[i]} alt={`Your photo ${i + 1}`} />
              <button className="thumb-x" aria-label={`Remove photo ${i + 1}`} onClick={() => setFiles((x) => x.filter((_, k) => k !== i))}>
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {plan.samples.length > 0 && (
        <section className="samples">
          <div className="samples-head">
            <div>
              <h3>No photos? Use {cap(plan.name)}'s sample bottles</h3>
              <p className="muted">Synthetic label photos, made for testing.</p>
            </div>
            <button className="btn btn-quiet" onClick={() => setPicked(all ? new Set() : new Set(plan.samples.map((s) => s.index)))}>
              {all ? 'Clear' : `Select all ${plan.samples.length}`}
            </button>
          </div>
          <ul className="thumbs">
            {plan.samples.map((s) => (
              <li key={s.index}>
                <button className="thumb thumb-pick" aria-pressed={picked.has(s.index)} onClick={() => toggle(s.index)}>
                  <img src={api.url(s.url)} alt={s.caption} loading="lazy" />
                  <span className="thumb-check" aria-hidden><Check size={14} strokeWidth={3} /></span>
                  <span className="thumb-cap">{s.caption}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="sticky-cta">
        <button className="btn btn-primary btn-wide" disabled={total === 0} onClick={check}>
          {total === 0 ? 'Add or pick photos to check' : `Check ${total} bottle${total === 1 ? '' : 's'}`}
        </button>
      </div>
    </div>
  )
}

export function PageHead({ title, sub }: { title: string; sub?: string }) {
  return (
    <header className="page-head">
      <h1>{title}</h1>
      {sub && <p>{sub}</p>}
    </header>
  )
}
