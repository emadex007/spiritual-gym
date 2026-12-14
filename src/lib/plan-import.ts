// Turn a whole plan written in a document (Word, PDF or pasted text) into days.
// The writer starts each day with "Day 1", "Day 2"… on a line of its own; inside a day, lines starting
// "Scripture:", "Reflect:", "Prayer:" or "Today's step:" go to those boxes, everything else is the reading.
// Word files keep their bold, italic, headings, quotes and lists (as the marks in `~/lib/rich`).
import { findReferences } from '~/lib/bible'

export type ImportedDay = { day: number; title: string; scripture: string; body: string; reflect: string; prayer: string; step: string }
export type Imported = { intro: string; days: ImportedDay[] }

// ---------------- Reading the file ----------------

/** Read one file out of a .docx (a zip) using the browser's own unzip; no library needed */
async function unzipEntry(buf: ArrayBuffer, name: string): Promise<string | null> {
  const v = new DataView(buf)
  const u8 = new Uint8Array(buf)
  // find the end-of-central-directory record
  let eocd = -1
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('This doesn’t look like a Word (.docx) file.')
  const count = v.getUint16(eocd + 10, true)
  let p = v.getUint32(eocd + 16, true)
  const dec = new TextDecoder()
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break
    const method = v.getUint16(p + 10, true)
    const size = v.getUint32(p + 20, true)
    const nameLen = v.getUint16(p + 28, true)
    const extra = v.getUint16(p + 30, true)
    const comment = v.getUint16(p + 32, true)
    const local = v.getUint32(p + 42, true)
    const fname = dec.decode(u8.subarray(p + 46, p + 46 + nameLen))
    if (fname === name) {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
      const data = u8.subarray(start, start + size)
      if (method === 0) return dec.decode(data)
      if (method !== 8) throw new Error('This Word file is packed in a way we can’t open. Save it again as .docx and retry.')
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
      return await new Response(stream).text()
    }
    p += 46 + nameLen + extra + comment
  }
  return null
}

const xmlText = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

/** A Word document as text with marks: **bold**, *italic*, ## headings, > quotes, - lists */
export async function docxToText(buf: ArrayBuffer): Promise<string> {
  const xml = await unzipEntry(buf, 'word/document.xml')
  if (!xml) throw new Error('Couldn’t find the text in this Word file.')
  const body = xml.slice(xml.indexOf('<w:body'))
  const out: { text: string; list: boolean }[] = []
  for (const pm of body.matchAll(/<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g)) {
    const p = pm[0]
    const style = p.match(/<w:pStyle w:val="([^"]+)"/)?.[1] ?? ''
    const list = /<w:numPr>/.test(p) || /^List/i.test(style)
    // runs, merged when they have the same look so we don't get "**a****b**"
    const runs: { t: string; b: boolean; i: boolean }[] = []
    for (const rm of p.matchAll(/<w:r[ >][\s\S]*?<\/w:r>/g)) {
      const r = rm[0]
      const props = r.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? ''
      const on = (tag: string) => new RegExp(`<w:${tag}(?: w:val="(?:true|1|on)")?\\s*/>`).test(props)
      let t = ''
      for (const part of r.matchAll(/<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g)) {
        if (part[0] === '<w:tab/>') t += ' '
        else if (part[0] === '<w:br/>' || part[0] === '<w:cr/>') t += '\n'
        else t += xmlText(part[1] ?? '')
      }
      if (!t) continue
      const b = on('b'), i = on('i')
      const last = runs[runs.length - 1]
      if (last && last.b === b && last.i === i) last.t += t
      else runs.push({ t, b, i })
    }
    const heading = /^(Heading|Title|Subtitle)/i.test(style)
    let text = runs
      .map(({ t, b, i }) => {
        if (heading || (!b && !i) || !t.trim()) return t
        // keep spaces outside the marks
        const [, lead, core, trail] = t.match(/^(\s*)([\s\S]*?)(\s*)$/)!
        const m = b && i ? '***' : b ? '**' : '*'
        return `${lead}${m}${core}${m}${trail}`
      })
      .join('')
      .replace(/[ \t]+/g, ' ')
      .trim()
    if (!text) {
      out.push({ text: '', list: false })
      continue
    }
    if (heading) text = `## ${text.replace(/^#+\s*/, '')}`
    else if (/Quote/i.test(style)) text = `> ${text}`
    else if (list) text = `- ${text}`
    out.push({ text, list })
  }
  // paragraphs with an empty line between; list items stay together
  let s = ''
  out.forEach((p, k) => {
    if (!p.text) return
    const prev = out.slice(0, k).reverse().find((x) => x.text)
    s += !prev ? p.text : p.list && prev.list ? `\n${p.text}` : `\n\n${p.text}`
  })
  return s
}

/** A PDF's text (bold and italic aren't kept by PDFs) */
export async function pdfToText(buf: ArrayBuffer): Promise<string> {
  const { openPdf, pageText } = await import('~/lib/pdf')
  const doc = await openPdf({ data: buf })
  const parts: string[] = []
  for (let n = 1; n <= doc.numPages; n++) parts.push(await pageText(await doc.getPage(n)))
  await doc.destroy()
  // join pages; a page break in the middle of a sentence becomes a space
  return parts.reduce((acc, t) => (!acc ? t : /[.!?:;”"']\s*$/.test(acc) ? `${acc}\n\n${t}` : `${acc} ${t}`), '')
}

export async function fileToText(file: File): Promise<string> {
  const name = file.name.toLowerCase()
  const buf = await file.arrayBuffer()
  if (name.endsWith('.docx')) return docxToText(buf)
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return pdfToText(buf)
  if (name.endsWith('.doc')) throw new Error('Old Word (.doc) files can’t be read. In Word, choose Save As → Word Document (.docx), then upload that.')
  return new TextDecoder().decode(buf)
}

// ---------------- Splitting into days ----------------

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
function numberOf(s: string): number | null {
  const t = s.toLowerCase().replace(/[-\s]+/g, ' ').trim()
  if (/^\d{1,3}$/.test(t)) return Number(t)
  const i = WORDS.indexOf(t)
  if (i > 0) return i
  const m = t.match(/^(twenty|thirty) ?(one|two|three|four|five|six|seven|eight|nine)?$/)
  if (m) return (m[1] === 'twenty' ? 20 : 30) + (m[2] ? WORDS.indexOf(m[2]) : 0)
  return null
}

const strip = (s: string) => s.replace(/^#{1,3}\s*/, '').replace(/^[*_]{1,3}|[*_]{1,3}$/g, '').trim()

/** "Day 1", "DAY ONE: Title", "## Day 3 – Title", "**Day 4.** Title" on a line of its own */
export function dayHeading(line: string): { n: number; title: string } | null {
  const t = strip(line)
  if (t.length > 140) return null
  const m = t.match(/^day\s+(\d{1,3}|[a-z]+(?:[-\s][a-z]+)?)\s*(?:[:.)\-–—|]\s*|\*{1,3}\s*|$)(.*)$/i)
  if (!m) return null
  const n = numberOf(m[1])
  if (!n) return null
  return { n, title: strip(m[2].replace(/^[:.\-–—|\s]+/, '')) }
}

type Field = 'scripture' | 'reflect' | 'prayer' | 'step' | 'body' | 'title'
const LABELS: [RegExp, Field][] = [
  [/^(day\s+title|title|theme|topic)$/i, 'title'],
  [/^(scriptures?|bible\s+readings?|read|text|key\s+verses?|memory\s+verses?|verses?(\s+of\s+the\s+day)?|today'?s\s+scripture)$/i, 'scripture'],
  [/^(reflect(ion)?(\s+questions?)?|questions?(\s+to\s+(think|reflect)\s+(about|on))?|think\s+about\s+it|discuss(ion)?(\s+questions?)?|ponder|meditate|meditation)$/i, 'reflect'],
  [/^(prayers?(\s+points?)?|pray|let\s+us\s+pray|prayer\s+for\s+today)$/i, 'prayer'],
  [/^(today'?s\s+step|step(\s+for\s+today)?|action(\s+steps?|\s+points?)?|apply(\s+it)?|application|challenge|today'?s\s+challenge|take\s+action|do\s+this)$/i, 'step'],
  [/^(reading|message|devotion(al)?|today'?s\s+reading|word\s+for\s+today|teaching)$/i, 'body'],
]

/** "Scripture: John 3:16", "**Prayer**", "## Reflect" → the field and anything written after the label */
export function sectionLabel(line: string): { field: Field; rest: string } | null {
  const t = line.replace(/^#{1,3}\s*/, '').replace(/^>\s*/, '').trim()
  const m = t.match(/^[*_]{0,3}\s*([A-Za-z'’ ]{2,40}?)\s*[*_]{0,3}\s*(?:[:\-–—]\s*[*_]{0,3}\s*([\s\S]*))?$/)
  if (!m) return null
  const word = m[1].replace(/’/g, "'").trim()
  const hasColon = m[2] !== undefined
  for (const [re, field] of LABELS) {
    if (re.test(word)) {
      // a bare word on its own line only counts as a label when it looks like one (no colon is fine for headings)
      if (!hasColon && t.length > word.length + 8) return null
      return { field, rest: strip(m[2] ?? '') }
    }
  }
  return null
}

const tidy = (s: string) => s.replace(/\n{3,}/g, '\n\n').trim()

/** Scripture text: the references go to the Scripture box; any verse words go to the top of the reading as a quote */
function splitScripture(raw: string): { refs: string; quote: string } {
  const text = raw.trim()
  if (!text) return { refs: '', quote: '' }
  const found = findReferences(text)
  const refs = found.map((f) => f.ref)
  let rest = text
  for (const f of found) rest = rest.replace(f.text ?? f.ref, ' ')
  rest = rest.replace(/[()[\]\-–—,;:|"“”]+/g, ' ').replace(/\b(KJV|NKJV|NIV|ESV|NLT|AMP|MSG|BSB|ASV)\b/g, ' ').trim()
  const words = (rest.match(/[A-Za-z]{3,}/g) ?? []).length
  return { refs: refs.join(', '), quote: words >= 4 ? text : '' }
}

function finishDay(n: number, title: string, parts: Record<Field, string[]>): ImportedDay {
  const sc = splitScripture(parts.scripture.join('\n'))
  let body = tidy(parts.body.join('\n'))
  let t = title || strip(parts.title.join(' '))
  // no title on the "Day" line: a short first line of the reading (not a sentence) becomes the title
  if (!t) {
    const first = body.split('\n')[0] ?? ''
    const plain = strip(first.replace(/^>\s*/, ''))
    if (plain && plain.length <= 90 && !/[.!?,;]$/.test(plain) && body.includes('\n')) {
      t = plain
      body = tidy(body.slice(first.length))
    }
  }
  if (sc.quote) body = tidy(`${sc.quote.split('\n').map((l) => `> ${l}`).join('\n')}\n\n${body}`)
  const reflect = parts.reflect
    .join('\n')
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-•*]|\d{1,2}[.)])\s+/, '').trim())
    .filter(Boolean)
    .join('\n')
  return { day: n, title: t.slice(0, 140), scripture: sc.refs.slice(0, 300), body, reflect, prayer: tidy(parts.prayer.join('\n')), step: tidy(parts.step.join('\n')).slice(0, 1000) }
}

/** Split a whole plan at its "Day 1", "Day 2"… headings. Days are numbered in the order they appear. */
export function splitPlan(text: string): Imported {
  const lines = text.replace(/\r/g, '').split('\n')
  const intro: string[] = []
  const days: ImportedDay[] = []
  let cur: { title: string; parts: Record<Field, string[]>; field: Field } | null = null
  const fresh = () => ({ scripture: [], reflect: [], prayer: [], step: [], body: [], title: [] }) as Record<Field, string[]>
  const close = () => {
    if (cur) days.push(finishDay(days.length + 1, cur.title, cur.parts))
  }
  for (const line of lines) {
    const h = dayHeading(line)
    if (h) {
      close()
      cur = { title: h.title, parts: fresh(), field: 'body' }
      continue
    }
    if (!cur) {
      intro.push(line)
      continue
    }
    const lab = sectionLabel(line)
    if (lab) {
      cur.field = lab.field
      if (lab.rest) cur.parts[lab.field].push(lab.rest)
      if (lab.field === 'title') cur.field = 'body'
      continue
    }
    // a Scripture line or "Today's step" ends at the next empty line; the reading carries on after it
    if (!line.trim() && (cur.field === 'scripture' || cur.field === 'step') && cur.parts[cur.field].some((l) => l.trim())) {
      cur.field = 'body'
      continue
    }
    cur.parts[cur.field].push(line)
  }
  close()
  return { intro: tidy(intro.join('\n')), days: days.filter((d) => d.title || d.body || d.prayer) }
}

/** For "Split it for me": the text in paragraphs, so the AI only has to say where each day starts */
export function paragraphsOf(text: string) {
  return text.replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
}

/** Build days from paragraph starts chosen by the AI (words kept exactly as written) */
export function daysFromStarts(paras: string[], starts: { start: number; title?: string }[]): ImportedDay[] {
  const s = starts.filter((x) => x.start >= 0 && x.start < paras.length).sort((a, b) => a.start - b.start)
  return s.map((x, i) => {
    const chunk = paras.slice(x.start, s[i + 1]?.start ?? paras.length).join('\n\n')
    const one = splitPlan(`Day ${i + 1}${x.title ? `: ${x.title}` : ''}\n${chunk}`).days[0]
    return one ?? { day: i + 1, title: x.title ?? '', scripture: '', body: chunk, reflect: '', prayer: '', step: '' }
  })
}

export const reflectQuestions = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean)
