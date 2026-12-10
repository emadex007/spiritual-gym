import type { ReactNode } from 'react'
import { LineIcon } from '~/components/LineIcon'
import { parseRich, spans } from '~/lib/rich'

/** Shows text written with the simple marks in `~/lib/rich` (bold, italic, headings, quotes, lists, prayer boxes).
 *  `link` turns plain words into extra elements (e.g. tappable Scripture). Block `i` gets id `${idPrefix}-${i}`
 *  so read-aloud can highlight and scroll to it (one id per line it reads: list items count one each). */
export function RichText({ text, link, idPrefix, speaking }: { text: string; link?: (t: string) => ReactNode[]; idPrefix?: string; speaking?: number | null }) {
  const blocks = parseRich(text)
  let n = -1
  const nextId = () => {
    n++
    return { id: idPrefix ? `${idPrefix}-${n}` : undefined, on: speaking === n }
  }
  const glow = (on: boolean) => (on ? ' -mx-2 rounded-xl bg-accent-soft/70 px-2 py-1' : '')
  const inline = (t: string) =>
    spans(t).map((s, k) => {
      const body = link ? link(s.text) : s.text
      if (s.b && s.i) return <strong key={k}><em>{body}</em></strong>
      if (s.b) return <strong key={k} className="font-bold">{body}</strong>
      if (s.i) return <em key={k}>{body}</em>
      return <span key={k}>{body}</span>
    })
  return (
    <div className="space-y-3">
      {blocks.map((b, i) => {
        if (b.kind === 'h') {
          const { id, on } = nextId()
          return <h3 key={i} id={id} className={`pt-2 font-display text-xl font-semibold leading-snug transition${glow(on)}`}>{inline(b.text)}</h3>
        }
        if (b.kind === 'quote') {
          const { id, on } = nextId()
          return (
            <blockquote key={i} id={id} className={`border-l-4 border-accent/60 py-1 pl-4 font-display text-[18px] italic whitespace-pre-line text-ink/90 transition${glow(on)}`}>
              {inline(b.text)}
            </blockquote>
          )
        }
        if (b.kind === 'prayer') {
          const { id, on } = nextId()
          return (
            <div key={i} id={id} className={`rounded-2xl bg-surface-2 px-4 py-3 transition${on ? ' ring-2 ring-accent' : ''}`}>
              <p className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.12em] text-muted uppercase"><LineIcon name="prayer" className="h-4 w-4 text-accent" />Pray</p>
              <p className="mt-1.5 font-display text-[17px] leading-relaxed italic whitespace-pre-line">{inline(b.text)}</p>
            </div>
          )
        }
        if (b.kind === 'ul' || b.kind === 'ol') {
          const items = b.items.map((it, k) => {
            const { id, on } = nextId()
            return <li key={k} id={id} className={`pl-1 transition${glow(on)}`}>{inline(it)}</li>
          })
          return b.kind === 'ul'
            ? <ul key={i} className="ml-5 list-disc space-y-1.5 marker:text-accent">{items}</ul>
            : <ol key={i} start={b.start} className="ml-5 list-decimal space-y-1.5 marker:font-semibold marker:text-accent">{items}</ol>
        }
        const { id, on } = nextId()
        return <p key={i} id={id} className={`whitespace-pre-line transition${glow(on)}`}>{inline(b.text)}</p>
      })}
    </div>
  )
}
