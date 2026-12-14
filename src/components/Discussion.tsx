import { useState, type FormEvent } from 'react'
import { useRouter } from '@tanstack/react-router'
import { addComment, deleteComment, toggleAmen } from '~/fns/topics'
import { Avatar, timeAgo } from '~/components/Avatar'
import { FormError, errorText } from '~/components/AuthShell'
import { LineIcon } from '~/components/LineIcon'
import { ReportDialog } from '~/components/ReportDialog'

type Reflection = { id: string; body: string; at: string; mine: boolean; name: string; avatar: string | null; private: boolean; amens: number; amened: boolean; replies: Reflection[] }

/** Reflections on a day's reading: what readers learned, shared with everyone reading (or their circle), or kept
 *  just for themselves. Others can reply and say Amen. `canReply` lets the plan's writer answer readers. */
export function Discussion({
  kind,
  targetId,
  day,
  comments,
  inCircle,
  reading,
  canReply,
}: {
  kind: 'topic' | 'book'
  targetId: string
  day: number
  comments: Reflection[]
  inCircle: boolean
  reading: boolean
  canReply?: boolean
}) {
  const router = useRouter()
  const [body, setBody] = useState('')
  const [mineOnly, setMineOnly] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [report, setReport] = useState<string | null>(null)
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const mayReply = reading || !!canReply

  async function post(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      await addComment({ data: { kind, targetId, day, body, private: mineOnly } })
      setBody('')
      await router.invalidate()
    } catch (x) {
      setErr(errorText(x))
    } finally {
      setBusy(false)
    }
  }

  const shared = comments.filter((c) => !c.private).length
  return (
    <section className="card">
      <p className="flex items-center gap-2 font-semibold"><LineIcon name="chat" className="h-5 w-5 text-accent" />Reflections on day {day}</p>
      <p className="mt-0.5 text-xs text-muted">
        {inCircle ? 'Shared reflections are seen by your reading circle.' : 'Shared reflections are seen by everyone reading this.'} Be kind; don’t share phone numbers or bank details.
      </p>

      {reading ? (
        <form onSubmit={post} className="mt-3">
          <textarea className="input min-h-24" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} placeholder="What did you learn today? What is God saying to you?" aria-label="Your reflection" />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full bg-surface-2 p-1 text-sm font-semibold" role="radiogroup" aria-label="Who can see it">
              <button type="button" role="radio" aria-checked={!mineOnly} onClick={() => setMineOnly(false)} className={`rounded-full px-3.5 py-1.5 ${!mineOnly ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}>
                {inCircle ? 'Share with my circle' : 'Share'}
              </button>
              <button type="button" role="radio" aria-checked={mineOnly} onClick={() => setMineOnly(true)} className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 ${mineOnly ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}>
                <LineIcon name="lock" className="h-3.5 w-3.5" />Just for me
              </button>
            </div>
            <button className="btn-primary ml-auto" disabled={busy || body.trim().length < 2}>{busy ? 'Saving…' : mineOnly ? 'Save' : 'Share'}</button>
          </div>
          <FormError message={err} />
        </form>
      ) : (
        <p className="mt-3 text-sm text-muted">{canReply ? 'You can reply to readers’ reflections below.' : 'Start reading to share your reflection.'}</p>
      )}

      <ul className="mt-4 space-y-4">
        {comments.map((c) => (
          <li key={c.id}>
            <Item c={c} onReport={setReport} />
            <div className="mt-1.5 ml-12 flex flex-wrap items-center gap-3 text-xs font-semibold text-muted">
              {!c.private && <AmenButton c={c} />}
              {!c.private && mayReply && (
                <button type="button" className="hover:text-ink" onClick={() => setReplyTo(replyTo === c.id ? null : c.id)}>
                  Reply{c.replies.length ? ` (${c.replies.length})` : ''}
                </button>
              )}
              {c.private && <span className="inline-flex items-center gap-1"><LineIcon name="lock" className="h-3.5 w-3.5" />Only you can see this</span>}
            </div>
            {c.replies.length > 0 && (
              <ul className="mt-3 ml-12 space-y-3 border-l-2 border-line pl-3">
                {c.replies.map((r) => (
                  <li key={r.id}>
                    <Item c={r} small onReport={setReport} />
                    <div className="mt-1 ml-10 text-xs font-semibold text-muted"><AmenButton c={r} /></div>
                  </li>
                ))}
              </ul>
            )}
            {replyTo === c.id && <ReplyBox kind={kind} targetId={targetId} day={day} parentId={c.id} name={c.name} onDone={() => setReplyTo(null)} />}
          </li>
        ))}
        {comments.length === 0 && <li className="text-sm text-muted">No reflections yet. What spoke to you today?</li>}
      </ul>
      {shared > 1 && <p className="mt-3 text-xs text-muted">{shared} reflections shared on this day.</p>}
      {report && <ReportDialog targetType="comment" targetId={report} onClose={() => setReport(null)} />}
    </section>
  )
}

function Item({ c, small, onReport }: { c: Reflection; small?: boolean; onReport: (id: string) => void }) {
  const router = useRouter()
  return (
    <div className="flex gap-3">
      <Avatar name={c.name} src={c.avatar} small />
      <div className={`min-w-0 flex-1 rounded-2xl px-3.5 py-2.5 ${c.private ? 'border border-dashed border-line bg-surface' : 'bg-surface-2'}`}>
        <p className="flex flex-wrap items-center gap-x-1 text-xs">
          <span className="font-semibold">{c.mine ? 'You' : c.name}</span>
          <span className="text-muted">· {timeAgo(c.at)}</span>
          <span className="ml-auto">
            {c.mine ? (
              <button type="button" className="font-semibold text-muted hover:text-red-600" onClick={async () => { if (confirm('Delete this?')) { await deleteComment({ data: c.id }); await router.invalidate() } }}>Delete</button>
            ) : (
              <button type="button" className="font-semibold text-muted hover:text-ink" onClick={() => onReport(c.id)}>Report</button>
            )}
          </span>
        </p>
        <p className={`mt-0.5 whitespace-pre-line ${small ? 'text-sm' : 'text-[15px]'}`}>{c.body}</p>
      </div>
    </div>
  )
}

function AmenButton({ c }: { c: Reflection }) {
  const [state, setState] = useState({ on: c.amened, n: c.amens })
  return (
    <button
      type="button"
      aria-pressed={state.on}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${state.on ? 'bg-accent-soft text-accent' : 'hover:text-ink'}`}
      onClick={async () => {
        const next = { on: !state.on, n: state.n + (state.on ? -1 : 1) }
        setState(next)
        try {
          await toggleAmen({ data: c.id })
        } catch {
          setState(state)
        }
      }}
    >
      🙏 Amen{state.n ? ` · ${state.n}` : ''}
    </button>
  )
}

function ReplyBox({ kind, targetId, day, parentId, name, onDone }: { kind: 'topic' | 'book'; targetId: string; day: number; parentId: string; name: string; onDone: () => void }) {
  const router = useRouter()
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <form
      className="mt-2 ml-12"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setErr(null)
        try {
          await addComment({ data: { kind, targetId, day, body, parentId } })
          setBody('')
          onDone()
          await router.invalidate()
        } catch (x) {
          setErr(errorText(x))
        } finally {
          setBusy(false)
        }
      }}
    >
      <textarea className="input min-h-16 text-sm" autoFocus value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} placeholder={`Reply to ${name.split(' ')[0]}…`} aria-label="Your reply" />
      <div className="mt-1.5 flex gap-2">
        <button className="btn-primary !px-4 !py-2 text-sm" disabled={busy || body.trim().length < 2}>{busy ? 'Sending…' : 'Reply'}</button>
        <button type="button" className="btn-ghost !px-4 !py-2 text-sm" onClick={onDone}>Cancel</button>
      </div>
      <FormError message={err} />
    </form>
  )
}
