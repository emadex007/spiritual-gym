// Simple formatting for text people write (topic plan days): stored as plain text with a few marks, so old plans
// still read the same and nothing unsafe is ever rendered as HTML.
//
//   **bold**   *italic*   ## Heading   > quote   - list item   1. numbered item   🙏 a prayer box
//   Leave an empty line between paragraphs.

export type RichBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h'; text: string }
  | { kind: 'quote'; text: string }
  | { kind: 'prayer'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[]; start: number }

const H = /^#{1,3}\s+/
const Q = /^>\s?/
const P = /^🙏\uFE0F?\s*/
const UL = /^[-•*]\s+/
const OL = /^(\d{1,3})[.)]\s+/

type LineKind = 'blank' | 'h' | 'quote' | 'prayer' | 'ul' | 'ol' | 'text'
function kindOf(line: string): LineKind {
  const t = line.trim()
  if (!t) return 'blank'
  if (H.test(t)) return 'h'
  if (Q.test(t)) return 'quote'
  if (P.test(t)) return 'prayer'
  if (UL.test(t) && !/^\*\*/.test(t)) return 'ul'
  if (OL.test(t)) return 'ol'
  return 'text'
}

export function parseRich(src: string): RichBlock[] {
  const lines = (src ?? '').replace(/\r/g, '').split('\n')
  const out: RichBlock[] = []
  let cur: RichBlock | null = null
  const close = () => {
    if (cur) out.push(cur)
    cur = null
  }
  for (const line of lines) {
    const k = kindOf(line)
    const t = line.trim()
    if (k === 'blank') {
      close()
      continue
    }
    if (k === 'h') {
      close()
      out.push({ kind: 'h', text: t.replace(H, '') })
      continue
    }
    if (k === 'quote') {
      if (cur?.kind === 'quote') cur.text += '\n' + t.replace(Q, '')
      else {
        close()
        cur = { kind: 'quote', text: t.replace(Q, '') }
      }
      continue
    }
    if (k === 'prayer') {
      close()
      cur = { kind: 'prayer', text: t.replace(P, '') }
      continue
    }
    if (k === 'ul') {
      if (cur?.kind === 'ul') cur.items.push(t.replace(UL, ''))
      else {
        close()
        cur = { kind: 'ul', items: [t.replace(UL, '')] }
      }
      continue
    }
    if (k === 'ol') {
      if (cur?.kind === 'ol') cur.items.push(t.replace(OL, ''))
      else {
        close()
        cur = { kind: 'ol', items: [t.replace(OL, '')], start: Number(t.match(OL)?.[1]) || 1 }
      }
      continue
    }
    // ordinary text: carries on a paragraph, a quote or a prayer; follows a list as a new paragraph
    if (cur && (cur.kind === 'p' || cur.kind === 'quote' || cur.kind === 'prayer')) cur.text += '\n' + t
    else {
      close()
      cur = { kind: 'p', text: t }
    }
  }
  close()
  return out
}

export type Span = { text: string; b?: boolean; i?: boolean }

/** **bold** and *italic* (or _italic_) inside a line */
export function spans(text: string): Span[] {
  const out: Span[] = []
  const re = /\*\*((?:[^*]|\*[^*\n]+?\*)+?)\*\*|(?<![*\w])\*([^*\n]+?)\*(?!\*)|(?<![_\w])_([^_\n]+?)_(?![_\w])/g
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index) })
    if (m[1] !== undefined) {
      // italic inside bold: **a *b* c**
      for (const s of spans(m[1])) out.push({ ...s, b: true })
    } else out.push({ text: m[2] ?? m[3], i: true })
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

/** The words only, without the marks (for read-aloud, previews and sharing) */
export function plainText(text: string) {
  return spans(text).map((s) => s.text).join('')
}

/** One line per block, for read-aloud */
export function richLines(src: string): string[] {
  return parseRich(src).flatMap((b) => {
    if (b.kind === 'ul' || b.kind === 'ol') return b.items.map(plainText)
    if (b.kind === 'prayer') return [`Let us pray. ${plainText(b.text)}`]
    return [plainText(b.text)]
  })
}

/** How many words (marks not counted) */
export function wordCount(src: string) {
  return (src.replace(/[*_#>🙏•-]/g, ' ').match(/\S+/g) ?? []).length
}
