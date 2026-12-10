import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { RichText } from '~/components/RichText'
import { wordCount } from '~/lib/rich'

type Tool = { key: string; label: ReactNode; title: string; run: (el: HTMLTextAreaElement) => [string, number, number] }

/** Wrap the selection in marks (**bold**), or put the marks round a placeholder word when nothing is selected */
function wrap(mark: string, placeholder: string) {
  return (el: HTMLTextAreaElement): [string, number, number] => {
    const { value: v, selectionStart: a, selectionEnd: b } = el
    let s = a
    let e = b
    // keep spaces out of the marks ("**word **" doesn't show as bold)
    while (s < e && /\s/.test(v[s])) s++
    while (e > s && /\s/.test(v[e - 1])) e--
    const inner = v.slice(s, e)
    // already wrapped: take the marks off
    if (inner && v.slice(s - mark.length, s) === mark && v.slice(e, e + mark.length) === mark)
      return [v.slice(0, s - mark.length) + inner + v.slice(e + mark.length), s - mark.length, e - mark.length]
    const text = inner || placeholder
    return [v.slice(0, s) + mark + text + mark + v.slice(e), s + mark.length, s + mark.length + text.length]
  }
}

/** Start each selected line (or the current line) with a mark ("> ", "- "…); press again to take it off */
function prefix(make: (i: number) => string, test: RegExp, firstOnly = false, ownBlock = true) {
  return (el: HTMLTextAreaElement): [string, number, number] => {
    const v = el.value
    const ls = v.lastIndexOf('\n', el.selectionStart - 1) + 1
    let le = v.indexOf('\n', el.selectionEnd)
    if (le < 0) le = v.length
    const lines = v.slice(ls, le).split('\n')
    const on = firstOnly ? test.test(lines[0] ?? '') : lines.every((l) => !l.trim() || test.test(l))
    let i = 0
    const next = lines.map((l) => (!l.trim() ? l : on ? l.replace(test, '') : make(i++) + l.replace(/^(#{1,3}\s+|>\s?|[-•]\s+|\d{1,3}[.)]\s+|🙏\uFE0F?\s*)/, ''))).join('\n')
    // a heading, quote or prayer stands on its own (lists can sit right under a line of text): make sure there's an empty line before and after
    let before = v.slice(0, ls)
    let after = v.slice(le)
    if (ownBlock && !on) {
      if (before && !before.endsWith('\n\n')) before = before.replace(/\n?$/, '\n\n')
      if (after && !after.startsWith('\n\n')) after = after.replace(/^\n?/, '\n\n')
    }
    const start = before.length
    return [before + next + after, start, start + next.length]
  }
}

const TOOLS: Tool[] = [
  { key: 'b', label: <b>B</b>, title: 'Bold (select words first)', run: wrap('**', 'bold words') },
  { key: 'i', label: <i className="font-display">I</i>, title: 'Italic (select words first)', run: wrap('*', 'italic words') },
  { key: 'h', label: <span className="font-display font-semibold">H</span>, title: 'Heading', run: prefix(() => '## ', /^#{1,3}\s+/) },
  { key: 'q', label: <span className="font-display text-lg leading-none">“</span>, title: 'Quote', run: prefix(() => '> ', /^>\s?/) },
  { key: 'ul', label: <span aria-hidden>•≡</span>, title: 'List', run: prefix(() => '- ', /^[-•]\s+/, false, false) },
  { key: 'ol', label: <span aria-hidden>1.</span>, title: 'Numbered list', run: prefix((i) => `${i + 1}. `, /^\d{1,3}[.)]\s+/, false, false) },
  { key: 'p', label: <span aria-hidden>🙏</span>, title: 'Prayer box', run: prefix((i) => (i === 0 ? '🙏 ' : ''), /^🙏\uFE0F?\s*/, true) },
]

/** A text box with a formatting bar (bold, italic, heading, quote, lists, prayer box) and a preview of how readers
 *  will see it. Stores plain text with the marks from `~/lib/rich`. No length limit for the writer. */
export function RichEditor({ value, onChange, placeholder, link, minRows = 10 }: { value: string; onChange: (v: string) => void; placeholder?: string; link?: (t: string) => ReactNode[]; minRows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [preview, setPreview] = useState(false)
  const pending = useRef<[number, number] | null>(null)

  // grow with the text so long days are easy to write and read back
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.max(el.scrollHeight + 2, minRows * 28)}px`
    if (pending.current) {
      el.focus()
      el.setSelectionRange(...pending.current)
      pending.current = null
    }
  }, [value, preview, minRows])

  function apply(t: Tool) {
    const el = ref.current
    if (!el) return
    const [next, a, b] = t.run(el)
    pending.current = [a, b]
    onChange(next)
  }

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      const t = e.key.toLowerCase() === 'b' ? TOOLS[0] : e.key.toLowerCase() === 'i' ? TOOLS[1] : null
      if (t) {
        e.preventDefault()
        apply(t)
      }
    }
    el.addEventListener('keydown', onKey)
    return () => el.removeEventListener('keydown', onKey)
  })

  const words = wordCount(value)
  return (
    <div className="mt-1 overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 border-b border-line bg-surface-2/95 px-2 py-1.5 backdrop-blur">
        {!preview &&
          TOOLS.map((t) => (
            <button
              key={t.key}
              type="button"
              title={t.title}
              aria-label={t.title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => apply(t)}
              className="flex h-10 min-w-9 items-center justify-center rounded-lg px-1.5 text-[15px] text-ink hover:bg-surface active:bg-accent-soft"
            >
              {t.label}
            </button>
          ))}
        <span className="flex-1" />
        <button type="button" onClick={() => setPreview((p) => !p)} className={`h-10 rounded-lg px-2.5 text-sm font-semibold ${preview ? 'bg-accent text-white' : 'text-accent hover:bg-surface'}`}>
          {preview ? 'Edit' : 'Preview'}
        </button>
      </div>
      {preview ? (
        <div className="min-h-48 px-4 py-3 text-[17px] leading-relaxed">
          {value.trim() ? <RichText text={value} link={link} /> : <p className="text-muted">Nothing written yet.</p>}
        </div>
      ) : (
        <textarea
          ref={ref}
          className="block w-full resize-none border-0 bg-transparent px-4 py-3 text-[16px] leading-relaxed outline-none"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
        />
      )}
      <p className="border-t border-line px-4 py-1.5 text-xs text-muted">
        {words.toLocaleString()} {words === 1 ? 'word' : 'words'} · Select words, then tap <b>B</b> or <i>I</i>. Leave an empty line between paragraphs.
      </p>
    </div>
  )
}
