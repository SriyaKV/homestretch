import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Camera, Check, ChevronDown, CircleCheck, ImagePlus, RotateCcw, X } from 'lucide-react'
import { api, type Plan, type Reply } from './api'
import { ProblemList, ReplyCard } from './Reply'
import { Working } from './Working'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function BottlesPage({ session, plan, limit, result, onResult, onNext, onEnded }: {
  session: string; plan: Plan; limit: number; result: Reply | null
  onResult: (r: Reply | null) => void; onNext: () => void; onEnded: (e: unknown) => void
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
    try {
      onResult(await api.bottles(session, [...picked].sort((a, b) => a - b), files))
      setPicked(new Set()); setFiles([])
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (e) {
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
    const ok = result.kind === 'reply' ? result.matches : []
    const problems = result.kind === 'reply' ? result.problems : []
    return (
      <div className="page">
        <PageHead title="What the check found"
          sub={result.kind !== 'reply' ? '' : problems.length
            ? `${problems.length} thing${problems.length > 1 ? 's' : ''} to sort out${ok.length ? `, and ${ok.length} bottle${ok.length > 1 ? 's' : ''} match the plan` : ''}.`
            : `Every bottle matches ${her} plan.`} />
        {problems.length > 0 && <ProblemList problems={problems} />}
        <section className="block">
          <h3 className="block-title">What to do</h3>
          <ReplyCard reply={result} session={session} them={him} />
        </section>
        {ok.length > 0 && (
          <details className="matches">
            <summary>
              <CircleCheck size={19} aria-hidden /> {ok.length} bottle{ok.length > 1 ? 's' : ''} match{ok.length === 1 ? 'es' : ''} the plan
              <ChevronDown size={18} className="chev" aria-hidden />
            </summary>
            <ul>{ok.map((m, i) => <li key={i}>{m}</li>)}</ul>
          </details>
        )}
        <div className="actions">
          <button className="btn btn-primary btn-wide" onClick={onNext}>
            Next: {her} plan for today <ArrowRight size={18} aria-hidden />
          </button>
          <button className="btn btn-quiet" onClick={() => onResult(null)}>
            <RotateCcw size={17} aria-hidden /> Check other bottles
          </button>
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
