import { Link, createFileRoute } from '@tanstack/react-router'
import { publicBook } from '~/fns/books'
import { Logo } from '~/components/Logo'
import { LineIcon } from '~/components/LineIcon'

const clip = (s: string | null | undefined, n: number) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : t
}

/** A shared book link (therenewgym.org/book/<id>). Open to everyone, so WhatsApp, Facebook, X and Telegram can read
 *  the preview: the cover, the title, who wrote it and what it's about. Only books everyone may read are shown. */
export const Route = createFileRoute('/book/$id')({
  loader: ({ params }) => publicBook({ data: params.id }),
  head: ({ loaderData: b }) => {
    if (!b) return { meta: [{ title: 'Book not available · TheRenewGym' }, { name: 'robots', content: 'noindex' }] }
    const title = b.author ? `${b.title} by ${b.author}` : b.title
    const desc = clip(b.description, 220) || `Read “${b.title}” free on TheRenewGym, a little each day.`
    return {
      meta: [
        { title: `${title} · TheRenewGym` },
        { name: 'description', content: desc },
        { property: 'og:type', content: 'book' },
        { property: 'og:url', content: b.url },
        { property: 'og:title', content: title },
        { property: 'og:description', content: desc },
        ...(b.cover
          ? [
              { property: 'og:image', content: b.cover },
              { property: 'og:image:alt', content: `Cover of ${b.title}` },
              // replaces the site-wide 1200×630 banner size with this cover's own
              ...(b.coverW && b.coverH ? [{ property: 'og:image:width', content: String(b.coverW) }, { property: 'og:image:height', content: String(b.coverH) }] : []),
              { name: 'twitter:image', content: b.cover },
            ]
          : []),
        ...(b.author ? [{ property: 'book:author', content: b.author }] : []),
        // a tall cover shows best as the small square preview (the large one would crop it)
        { name: 'twitter:card', content: 'summary' },
        { name: 'twitter:title', content: title },
        { name: 'twitter:description', content: desc },
      ],
      links: [{ rel: 'canonical', href: b.url }],
    }
  },
  component: BookShare,
})

function BookShare() {
  const b = Route.useLoaderData()
  const next = b ? `/app/books/${b.id}` : '/app/books'
  const mins = b ? Math.max(1, Math.round(b.words / 200)) : 0
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 py-5">
        <Link to="/"><Logo /></Link>
        <a href="/app" className="btn-ghost !px-4 !py-2 text-sm">Open the app</a>
      </header>
      <main className="mx-auto max-w-3xl px-5 pb-16">
        {!b ? (
          <section className="card mt-6 text-center">
            <p className="font-display text-2xl font-semibold">This book isn’t available</p>
            <p className="mt-2 text-muted">It may be private, or it’s no longer shared. There are many other books to read free in the app.</p>
            <a href="/app/books" className="btn-primary mt-5">See the books</a>
          </section>
        ) : (
          <article className="mt-2">
            <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-start">
              {b.cover ? (
                <img src={b.cover} alt={`Cover of ${b.title}`} className="w-44 shrink-0 rounded-xl bg-surface-2 shadow-xl sm:w-52" />
              ) : (
                <div className="flex h-64 w-44 shrink-0 items-center justify-center rounded-xl bg-navy p-4 text-center font-display text-xl font-semibold text-white shadow-xl">{b.title}</div>
              )}
              <div className="min-w-0 text-center sm:text-left">
                {b.category && <p className="text-xs font-semibold tracking-[0.14em] text-accent uppercase">{b.category}</p>}
                <h1 className="mt-1 font-display text-3xl leading-tight font-semibold sm:text-4xl">{b.title}</h1>
                {b.author && <p className="mt-1 text-lg text-muted">by {b.author}</p>}
                <p className="mt-2 text-sm text-muted">{b.pages} pages · about {mins < 60 ? `${mins} min` : `${Math.round(mins / 60)} hours`} of reading</p>
                <div className="mt-5 flex flex-wrap justify-center gap-2 sm:justify-start">
                  <a href={`/signup?next=${encodeURIComponent(next)}`} className="btn-primary"><LineIcon name="bookOpen" className="h-4 w-4" />Read it free</a>
                  <a href={`/login?next=${encodeURIComponent(next)}`} className="btn-ghost">I have an account</a>
                </div>
              </div>
            </div>
            {b.description && (
              <section className="card mt-8">
                <p className="font-semibold">What it’s about</p>
                <p className="mt-2 whitespace-pre-line leading-relaxed">{b.description}</p>
              </section>
            )}
            {b.authorBio && (
              <section className="card mt-4">
                <p className="font-semibold">About {b.author ?? 'the author'}</p>
                <p className="mt-2 whitespace-pre-line text-muted">{b.authorBio}</p>
              </section>
            )}
            <section className="mt-8 rounded-[1.75rem] px-6 py-7 text-white" style={{ background: 'linear-gradient(135deg,var(--brand-navy-2,#002e54),#1d3f73 60%,#c8a03f)' }}>
              <p className="font-display text-2xl font-semibold">Read it a little each day</p>
              <p className="mt-1 text-white/85">On TheRenewGym you choose how many days to take, and the book is split into short daily readings. Read along out loud, highlight what speaks to you, and read together with friends. Free.</p>
              <a href={`/signup?next=${encodeURIComponent(next)}`} className="mt-4 inline-flex rounded-full bg-white px-5 py-2.5 font-semibold text-navy">Start reading</a>
            </section>
          </article>
        )}
      </main>
    </div>
  )
}
