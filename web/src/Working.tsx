import { useEffect, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'

/** What the pipeline is doing while the visitor waits. Steps advance on a timer: the API answers once, at the end. */
export function Working({ steps, every = 5000 }: { steps: string[]; every?: number }) {
  const [at, setAt] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setAt((a) => Math.min(a + 1, steps.length - 1)), every)
    return () => clearInterval(t)
  }, [steps.length, every])
  return (
    <ol className="working" aria-live="polite">
      {steps.map((s, i) => (
        <li key={s} className={i < at ? 'done' : i === at ? 'now' : ''}>
          <span className="working-dot" aria-hidden>
            {i < at ? <Check size={14} strokeWidth={3} /> : i === at ? <Loader2 size={16} className="spin" /> : null}
          </span>
          {s}
        </li>
      ))}
    </ol>
  )
}
