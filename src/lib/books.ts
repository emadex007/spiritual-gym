// Client-safe helpers for Books: splitting a book into daily readings, and tidying PDF text into paragraphs

export const BOOK_PLANS = [7, 14, 30, 60] as const

/** Split pages into `days` readings of similar length (by amount of text, so short pages don't make short days).
 *  Pages with no text (pictures, scanned pages) count as an average page. */
export function splitDays(pageLengths: number[], days: number): { day: number; from: number; to: number }[] {
  const n = pageLengths.length
  if (!n) return []
  const d = Math.max(1, Math.min(days, n))
  const avg = pageLengths.reduce((a, b) => a + b, 0) / n || 1
  const w = pageLengths.map((l) => (l > 40 ? l : avg))
  const total = w.reduce((a, b) => a + b, 0)
  const out: { day: number; from: number; to: number }[] = []
  let page = 0
  let acc = 0
  for (let day = 1; day <= d; day++) {
    const target = (total * day) / d
    const from = page
    // take at least one page, leave at least one page for each remaining day
    while (page < n - (d - day) && (page === from || acc + w[page] / 2 <= target)) acc += w[page++]
    if (day === d) while (page < n) acc += w[page++]
    out.push({ day, from: from + 1, to: page })
  }
  return out
}

/** Does this page's text end at the end of a sentence (or paragraph)? */
export function endsClean(text: string): boolean {
  const t = text.replace(/\s+$/, '')
  return !t || /[.!?…:;]["'”’»)\]]*$/.test(t)
}

/** Day plans are made of whole pages, but a page often ends mid-sentence. When the page before `next` doesn't end
 *  cleanly, the opening of `next` (up to the end of the first paragraph, or else the first sentence) belongs to the
 *  day that read the page before. Returns how many characters of `next` that is (0 = none). Both the day that takes
 *  these words and the day that skips them use this same rule, so nothing is lost or read twice. */
export function carryOver(prev: string, next: string): number {
  if (!prev.trim() || !next.trim()) return 0
  if (endsClean(prev)) {
    // The page ended at a full stop, but often in the middle of a paragraph that carries on over the page.
    // If the next page opens with a short block (the rest of that paragraph, not a heading), finish it today.
    const m = /\n\s*\n/.exec(next)
    if (!m || m.index > 700) return 0
    const first = next.slice(0, m.index).trim()
    // a heading ("Chapter 4", "PART TWO") stands alone on its line: that's a new start, not the rest of a paragraph
    const heading = !first.includes('\n') && first.length < 80 && !/[.!?…]["'”’»)\]]*$/.test(first)
    if (heading || /^[A-Z][A-Z\s\d:.\-–—]{3,}$/.test(first) || !/[.!?…]["'”’»)\]]*$/.test(first)) return 0
    return m.index + m[0].length
  }
  // the end of the first paragraph that finishes a sentence, if it comes soon enough
  const para = /[.!?…]["'”’»)\]]*[ \t]*\n\s*\n/g
  const m = para.exec(next)
  if (m && m.index < 2500) return m.index + m[0].length
  // otherwise the first full stop
  const sent = /[.!?…]["'”’»)\]]*(\s|$)/g
  const s = sent.exec(next)
  if (s && s.index < 1200) return s.index + s[0].length
  return 0
}

/** A day's pages, trimmed so the day starts at the beginning of a sentence or paragraph and ends at the end of one.
 *  `before` is the page just before the day (if any), `after` the page just after (if the day isn't the book's end). */
export function dayText(pages: { page: number; text: string }[], before?: { text: string } | null, after?: { page: number; text: string } | null) {
  const out = pages.map((p) => ({ ...p }))
  if (before && out.length) {
    const cut = carryOver(before.text, out[0].text)
    if (cut) out[0].text = out[0].text.slice(cut).replace(/^\s+/, '')
  }
  const last = pages[pages.length - 1]
  if (after && last) {
    const take = carryOver(last.text, after.text)
    if (take) out.push({ page: after.page, text: after.text.slice(0, take).trimEnd() })
  }
  return out.filter((p) => p.text.trim())
}

/** PDF text often breaks lines mid-sentence: join them into readable paragraphs */
export function paragraphs(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((p) =>
      p
        .replace(/-\n(?=[a-z])/g, '')
        .replace(/\s*\n\s*/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim(),
    )
    .filter(Boolean)
}

/** Which day of the plan you're on (the next unfinished one) and which day the calendar says */
export function bookDay(plan: { days: number; done: number; start_date: string }, today: string) {
  const cal = Math.floor((Date.parse(today + 'T12:00:00Z') - Date.parse(plan.start_date + 'T12:00:00Z')) / 86_400_000) + 1
  return { next: Math.min(plan.days, plan.done + 1), calendar: Math.max(1, Math.min(plan.days, cal)), finished: plan.done >= plan.days }
}

/** Categories an author can choose when sharing a book with the library */
export const BOOK_CATEGORIES = ['Devotional', 'Prayer', 'Christian living', 'Purpose and calling', 'Faith and healing', 'Spiritual growth', 'Bible study', 'Marriage and family', 'Relationships', 'Money and work', 'Testimony and biography', 'Youth', 'Children', 'Leadership and ministry', 'Fiction', 'Poetry'] as const
