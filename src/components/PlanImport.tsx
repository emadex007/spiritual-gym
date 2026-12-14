import { useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { aiSplitPlan, importTopicDays } from '~/fns/topics'
import { daysFromStarts, fileToText, paragraphsOf, reflectQuestions, splitPlan, type ImportedDay } from '~/lib/plan-import'
import { RichText } from '~/components/RichText'
import { FormError, errorText } from '~/components/AuthShell'
import { LineIcon } from '~/components/LineIcon'
import { MAX_DAYS } from '~/lib/topics'
import { wordCount } from '~/lib/rich'

export const TEMPLATE_URL = '/templates/TheRenewGym-plan-template.docx'

/** The shape of a good day, and the template, shown at the top of the plan writer */
export function PlanGuide({ onImport }: { onImport: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="card mt-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <p className="font-semibold sm:flex-1"><LineIcon name="pen" className="mr-1.5 inline h-5 w-5 -translate-y-px text-accent" />Already written your plan in Word or a PDF?</p>
        <button type="button" className="btn-primary self-start !px-4 !py-2 text-sm" onClick={onImport}><LineIcon name="upload" className="h-4 w-4" />Import from a document</button>
      </div>
      <p className="mt-1 text-sm text-muted">Upload the whole plan at once and we’ll put each day in its place. Or write it day by day below.</p>
      <button type="button" onClick={() => setOpen(!open)} className="mt-2 text-sm font-semibold text-accent" aria-expanded={open}>{open ? 'Hide' : 'How to write a great plan'} {open ? '▴' : '▾'}</button>
      {open && (
        <div className="mt-3 space-y-3 text-sm leading-relaxed">
          <p>Give every day the same shape, so readers know what to expect:</p>
          <ol className="ml-5 list-decimal space-y-1.5 marker:font-semibold marker:text-accent">
            <li><b>Title</b>: a few words, like “You are not alone”.</li>
            <li><b>Scripture</b>: the verses to read (John 14:27, Ps 23).</li>
            <li><b>Reading</b>: your message. Use bold, italic, headings, quotes and lists.</li>
            <li><b>Reflect</b>: 1 to 3 questions for the reader to think about and answer.</li>
            <li><b>Prayer</b>: a written prayer, or a list of prayer points.</li>
            <li><b>Today’s step</b> <span className="text-muted">(optional)</span>: one small thing to do today.</li>
          </ol>
          <div className="rounded-2xl bg-surface-2 px-4 py-3">
            <p className="font-semibold">Writing it in Word?</p>
            <p className="mt-1 text-muted">Start each day with <b className="text-ink">Day 1</b>, <b className="text-ink">Day 2</b>… on a line of its own, and use the labels <b className="text-ink">Scripture:</b>, <b className="text-ink">Reading:</b>, <b className="text-ink">Reflect:</b>, <b className="text-ink">Prayer:</b> and <b className="text-ink">Today’s step:</b>. The template has it all laid out.</p>
            <a href={TEMPLATE_URL} download className="btn-ghost mt-2 !px-4 !py-2 text-sm"><LineIcon name="file" className="h-4 w-4" />Download the Word template</a>
          </div>
          <p className="text-muted">Readers can share what they learned under each day, and you’ll be told when they do, so you can encourage them and reply.</p>
        </div>
      )}
    </section>
  )
}

/** Upload (Word, PDF, text) or paste a whole plan, check the days, then save them all */
export function PlanImport({ planId, hasDays, summaryEmpty, onClose, onSaved }: { planId: string; hasDays: boolean; summaryEmpty: boolean; onClose: () => void; onSaved: (days: ImportedDay[], summary: string) => void }) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [mode, setMode] = useState<'file' | 'paste'>('file')
  const [days, setDays] = useState<ImportedDay[] | null>(null)
  const [intro, setIntro] = useState('')
  const [useIntro, setUseIntro] = useState(summaryEmpty)
  const [noDays, setNoDays] = useState(false)
  const [aiDays, setAiDays] = useState(7)
  const [open, setOpen] = useState<number | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [fileName, setFileName] = useState('')

  function read(t: string) {
    setText(t)
    const r = splitPlan(t)
    setIntro(r.intro)
    if (r.days.length) {
      setDays(r.days.slice(0, MAX_DAYS))
      setNoDays(false)
    } else {
      setDays(null)
      setNoDays(true)
    }
  }

  async function onFile(f: File) {
    setErr(null)
    setBusy('Reading your document…')
    setFileName(f.name)
    try {
      const t = await fileToText(f)
      if (t.trim().length < 50) throw new Error('We couldn’t find any text in that file. If it’s a scanned PDF (a picture of pages), please use the Word file instead.')
      read(t)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  async function aiSplit() {
    setErr(null)
    setBusy('Splitting into days…')
    try {
      const paras = paragraphsOf(text)
      const { starts } = await aiSplitPlan({ data: { paragraphs: paras.map((p) => p.slice(0, 220)), days: aiDays } })
      setDays(daysFromStarts(paras, starts))
      setIntro(starts[0]?.start ? paras.slice(0, starts[0].start).join('\n\n') : '')
      setNoDays(false)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  async function save() {
    if (!days) return
    if (hasDays && !confirm(`This replaces the days you’ve already written with these ${days.length} days. Continue?`)) return
    setErr(null)
    setBusy('Saving…')
    try {
      const summary = useIntro ? summaryFrom(intro) : ''
      await importTopicDays({ data: { id: planId, days, summary } })
      await router.invalidate()
      onSaved(days.map((d, i) => ({ ...d, day: i + 1 })), summary)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const set = (i: number, patch: Partial<ImportedDay>) => setDays((d) => d && d.map((x, k) => (k === i ? { ...x, ...patch } : x)))

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center" role="dialog" aria-modal="true" aria-label="Import a plan">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-[1.75rem] bg-bg p-5 shadow-2xl sm:rounded-[1.75rem]">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <p className="font-display text-xl font-semibold">Import your plan</p>
            <p className="mt-0.5 text-sm text-muted">Word (.docx) keeps your bold, italic, quotes and lists. PDFs work too, but lose bold and italic.</p>
          </div>
          <button type="button" className="rounded-full p-2 text-muted hover:bg-surface-2" onClick={onClose} aria-label="Close"><span aria-hidden className="block h-5 w-5 text-center text-lg leading-5">✕</span></button>
        </div>

        {!days && (
          <>
            <div className="mt-4 inline-flex rounded-full bg-surface-2 p-1 text-sm font-semibold">
              <button type="button" onClick={() => setMode('file')} className={`rounded-full px-4 py-1.5 ${mode === 'file' ? 'bg-surface shadow-sm' : 'text-muted'}`}>Upload a file</button>
              <button type="button" onClick={() => setMode('paste')} className={`rounded-full px-4 py-1.5 ${mode === 'paste' ? 'bg-surface shadow-sm' : 'text-muted'}`}>Paste text</button>
            </div>
            {mode === 'file' ? (
              <label className="mt-3 flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line px-4 py-8 text-center hover:border-accent">
                <LineIcon name="upload" className="h-7 w-7 text-accent" />
                <span className="font-semibold">{fileName || 'Choose your Word or PDF file'}</span>
                <span className="text-xs text-muted">.docx, .pdf or .txt</span>
                <input type="file" accept=".docx,.pdf,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" className="sr-only" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
              </label>
            ) : (
              <div className="mt-3">
                <textarea className="input min-h-56 text-sm" value={text} onChange={(e) => setText(e.target.value)} placeholder={'Day 1: You are not alone\nScripture: Isaiah 41:10\n\nYour message…\n\nReflect:\n- What fear is loudest for you?\n\nPrayer:\nLord, …\n\nDay 2: …'} />
                <button type="button" className="btn-primary mt-2" disabled={text.trim().length < 50} onClick={() => read(text)}>Find the days</button>
              </div>
            )}
            <p className="mt-3 text-xs text-muted">Tip: start each day with “Day 1”, “Day 2”… on its own line. <a href={TEMPLATE_URL} download className="font-semibold text-accent">Download the template</a></p>
            {noDays && (
              <div className="mt-4 rounded-2xl bg-amber-500/10 px-4 py-3 text-sm">
                <p className="font-semibold">We couldn’t find “Day 1, Day 2…” in this document.</p>
                <p className="mt-1">Add them to your document and upload it again, or let us split it for you. Your words stay exactly as you wrote them.</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2">Into
                    <input type="number" min={1} max={MAX_DAYS} className="input !w-20 !py-1.5" value={aiDays} onChange={(e) => setAiDays(Math.max(1, Math.min(MAX_DAYS, Number(e.target.value) || 1)))} />
                    days
                  </label>
                  <button type="button" className="btn-primary !px-4 !py-2 text-sm" onClick={aiSplit} disabled={!!busy}><LineIcon name="sparkles" className="h-4 w-4" />Split it for me</button>
                </div>
              </div>
            )}
          </>
        )}

        {days && (
          <div className="mt-4">
            <p className="font-semibold">We found {days.length} {days.length === 1 ? 'day' : 'days'}. Check them, then save.</p>
            <p className="text-xs text-muted">Tap a day to see it and fix anything. You can still change everything afterwards.</p>
            {summaryFrom(intro) && (
              <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-sm">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-accent)]" checked={useIntro} onChange={(e) => setUseIntro(e.target.checked)} />
                <span>Use the text before Day 1 as the plan’s summary <span className="block text-xs text-muted line-clamp-2">{summaryFrom(intro) || 'Nothing to use yet.'}</span></span>
              </label>
            )}
            <ol className="mt-3 space-y-2">
              {days.map((d, i) => {
                const q = reflectQuestions(d.reflect)
                const warn = !d.title ? 'No title' : wordCount(d.body) < 10 ? 'Very short' : null
                return (
                  <li key={i} className="overflow-hidden rounded-2xl border border-line bg-surface">
                    <button type="button" onClick={() => setOpen(open === i ? null : i)} className="flex w-full items-center gap-3 px-4 py-3 text-left" aria-expanded={open === i}>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-bold text-accent">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{d.title || <span className="text-muted">Day {i + 1}</span>}</span>
                        <span className="mt-0.5 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                          <Chip on={!!d.scripture}>Scripture</Chip>
                          <Chip on={!!d.body}>{wordCount(d.body)} words</Chip>
                          <Chip on={q.length > 0}>{q.length ? `${q.length} question${q.length > 1 ? 's' : ''}` : 'No questions'}</Chip>
                          <Chip on={!!d.prayer}>Prayer</Chip>
                          {d.step && <Chip on>Step</Chip>}
                          {warn && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-800">{warn}</span>}
                        </span>
                      </span>
                      <LineIcon name="chevronRight" className={`h-4 w-4 text-muted transition ${open === i ? 'rotate-90' : ''}`} />
                    </button>
                    {open === i && (
                      <div className="space-y-3 border-t border-line px-4 pt-3 pb-4 text-sm">
                        <label className="block font-semibold">Title<input className="input mt-1" value={d.title} maxLength={140} onChange={(e) => set(i, { title: e.target.value })} /></label>
                        <label className="block font-semibold">Scripture<input className="input mt-1" value={d.scripture} maxLength={300} onChange={(e) => set(i, { scripture: e.target.value })} /></label>
                        <div>
                          <p className="font-semibold">Reading</p>
                          <div className="mt-1 max-h-72 overflow-y-auto rounded-xl bg-surface-2 px-3 py-2 text-[15px] leading-relaxed">{d.body ? <RichText text={d.body} /> : <span className="text-muted">Nothing found.</span>}</div>
                        </div>
                        <label className="block font-semibold">Reflect <span className="font-normal text-muted">(one question per line)</span><textarea className="input mt-1 min-h-16" value={d.reflect} onChange={(e) => set(i, { reflect: e.target.value })} /></label>
                        <div>
                          <p className="font-semibold">Prayer</p>
                          <div className="mt-1 rounded-xl bg-surface-2 px-3 py-2 italic">{d.prayer ? <RichText text={d.prayer} /> : <span className="not-italic text-muted">No prayer found.</span>}</div>
                        </div>
                        <label className="block font-semibold">Today’s step<input className="input mt-1" value={d.step} maxLength={1000} onChange={(e) => set(i, { step: e.target.value })} /></label>
                        <button type="button" className="text-xs font-semibold text-muted hover:text-red-600" onClick={() => setDays(days.filter((_, k) => k !== i))}>Remove this day</button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ol>
            <div className="sticky bottom-0 mt-4 flex flex-wrap gap-2 bg-bg pt-2 pb-1">
              <button type="button" className="btn-primary" onClick={save} disabled={!!busy || !days.length}>Save all {days.length} days</button>
              <button type="button" className="btn-ghost" onClick={() => { setDays(null); setNoDays(false) }}>Start again</button>
            </div>
          </div>
        )}
        {busy && <p className="mt-3 text-sm text-muted" aria-live="polite">{busy}</p>}
        <FormError message={err} />
      </div>
    </div>
  )
}

/** The text before Day 1, without headings or the template's grey notes, as a plain summary */
function summaryFrom(intro: string) {
  return intro
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p && !p.startsWith('#') && !/^\*[^*][\s\S]*\*$/.test(p) && !/how to use this template/i.test(p))
    .join('\n\n')
    .replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, '$1')
    .replace(/^>\s?/gm, '')
    .slice(0, 1200)
}

function Chip({ on, children }: { on: boolean; children: React.ReactNode }) {
  return <span className={`rounded-full px-2 py-0.5 ${on ? 'bg-sage-soft text-sage' : 'bg-surface-2 text-muted'}`}>{children}</span>
}
