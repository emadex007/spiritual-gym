import { useState } from 'react'
import { Portal } from '~/components/Portal'
import { LineIcon } from '~/components/LineIcon'

/** Share a link to WhatsApp, Facebook, X, Telegram, email, or anywhere (the phone's own share menu), or copy it.
 *  The page behind the link carries its own preview (picture, title, description), so apps show a rich card. */
export function ShareLink({ url, title, text, label = 'Share', note = 'The link shows the cover, the title and what it’s about.', className }: { url: string; title: string; text: string; label?: string; note?: string; className?: string }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const enc = encodeURIComponent
  const message = `${text}\n\n${url}`
  const links: [string, string, string][] = [
    ['WhatsApp', `https://wa.me/?text=${enc(message)}`, '#25D366'],
    ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`, '#1877F2'],
    ['X', `https://twitter.com/intent/tweet?text=${enc(text)}&url=${enc(url)}`, '#111111'],
    ['Telegram', `https://t.me/share/url?url=${enc(url)}&text=${enc(text)}`, '#229ED9'],
    ['Email', `mailto:?subject=${enc(title)}&body=${enc(message)}`, '#6b7280'],
  ]

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      prompt('Copy this link', url)
    }
  }
  async function more() {
    try {
      await navigator.share({ title, text, url })
    } catch {}
  }
  const canShare = typeof navigator !== 'undefined' && !!navigator.share

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className ?? 'btn-ghost'}>
        <LineIcon name="share" className="h-4 w-4" />
        {label}
      </button>
      {open && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={`Share ${title}`} onClick={() => setOpen(false)}>
            <div className="w-full max-w-md rounded-t-[1.75rem] bg-bg p-5 pb-7 shadow-2xl sm:rounded-[1.75rem]" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-start gap-3">
                <p className="flex-1 font-display text-xl font-semibold">Share “{title}”</p>
                <button type="button" className="rounded-full px-2 py-1 text-lg text-muted hover:bg-surface-2" onClick={() => setOpen(false)} aria-label="Close">✕</button>
              </div>
              <p className="mt-1 text-sm text-muted">{note}</p>
              <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-5">
                {links.map(([name, href, color]) => (
                  <a key={name} href={href} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center gap-1.5 rounded-2xl bg-surface-2 px-2 py-3 text-xs font-semibold hover:bg-surface">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: color }} aria-hidden>
                      {name === 'Email' ? <LineIcon name="mail" className="h-5 w-5" /> : name[0]}
                    </span>
                    {name}
                  </a>
                ))}
              </div>
              <div className="mt-4 flex items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-sm text-muted">{url}</span>
                <button type="button" className="shrink-0 rounded-full bg-navy px-3.5 py-1.5 text-sm font-semibold text-white dark:bg-gold dark:text-navy" onClick={copy}>{copied ? 'Copied ✓' : 'Copy link'}</button>
              </div>
              {canShare && (
                <button type="button" className="btn-ghost mt-3 w-full" onClick={more}>
                  <LineIcon name="more" className="h-4 w-4" />More apps
                </button>
              )}
            </div>
          </div>
        </Portal>
      )}
    </>
  )
}
