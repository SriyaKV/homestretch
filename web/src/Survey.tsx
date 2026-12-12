import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { api } from './api'

const QUESTIONS = ['Easy to use', 'Trust the answers', 'Clear answers', 'Would use it']

/** The four A5 survey questions and one comment, once per session. */
export function Survey({ session, open, onClose }: { session: string; open: boolean; onClose: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null)
  const [scores, setScores] = useState<Record<string, number | null>>({})
  const [note, setNote] = useState('')
  const [sent, setSent] = useState(false)
  useEffect(() => {
    const d = dlg.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  const send = async () => {
    await api.survey(session, scores, note).catch(() => {})
    setSent(true)
  }
  return (
    <dialog ref={dlg} className="dialog" onClose={onClose} onClick={(e) => e.target === dlg.current && onClose()}>
      <div className="dialog-body">
        <header>
          <h2>How was it?</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </header>
        {sent ? (
          <p className="thanks">Thank you. Your answers help us fix what's confusing.</p>
        ) : (
          <>
            <p className="muted">1 means not at all, 5 means very.</p>
            {QUESTIONS.map((q) => (
              <fieldset key={q} className="scale">
                <legend>{q}</legend>
                <div>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" aria-pressed={scores[q] === n}
                      onClick={() => setScores((s) => ({ ...s, [q]: s[q] === n ? null : n }))}>{n}</button>
                  ))}
                </div>
              </fieldset>
            ))}
            <label className="note">
              <span>What was most confusing?</span>
              <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <button className="btn btn-primary btn-wide" onClick={send}>Send</button>
          </>
        )}
      </div>
    </dialog>
  )
}
