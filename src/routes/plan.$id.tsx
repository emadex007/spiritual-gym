import { Link, createFileRoute } from '@tanstack/react-router'
import { sharedPlan } from '~/fns/topics'
import { Logo } from '~/components/Logo'
import { LineIcon } from '~/components/LineIcon'
import { TopicCover } from '~/components/TopicCover'

const clip = (s: string | null | undefined, n: number) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : t
}

/** A shared topic plan link (therenewgym.org/plan/<id>). Open to everyone, so WhatsApp, Facebook, X and Telegram can
 *  read the preview: the plan's picture, its title, the writer and what it's about. Only live plans are shown. */
export const Route = createFileRoute('/plan/$id')({
  loader: ({ params }) => sharedPlan({ data: params.id }),
  head: ({ loaderData: p }) => {
    if (!p) return { meta: [{ title: 'Plan not available · TheRenewGym' }, { name: 'robots', content: 'noindex' }] }
    const title = `${p.title} · ${p.days}-day plan${p.author ? ` by ${p.author}` : ''}`
    const desc = clip(p.summary, 220) || `A free ${p.days}-day reading plan on ${p.topic || 'faith'} on TheRenewGym.`
    return {
      meta: [
        { title: `${p.title} · TheRenewGym` },
        { name: 'description', content: desc },
        { property: 'og:type', content: 'article' },
        { property: 'og:url', content: p.url },
        { property: 'og:title', content: title },
        { property: 'og:description', content: desc },
        { property: 'og:image', content: p.cover },
        { property: 'og:image:alt', content: p.coverKey ? `Picture for ${p.title}` : 'TheRenewGym' },
        // replaces the site-wide banner size with this picture's own
        ...(p.coverW && p.coverH ? [{ property: 'og:image:width', content: String(p.coverW) }, { property: 'og:image:height', content: String(p.coverH) }] : []),
        ...(p.author ? [{ property: 'article:author', content: p.author }] : []),
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:title', content: title },
        { name: 'twitter:description', content: desc },
        { name: 'twitter:image', content: p.cover },
      ],
      links: [{ rel: 'canonical', href: p.url }],
    }
  },
  component: PlanShare,
})

function PlanShare() {
  const p = Route.useLoaderData()
  const next = p ? `/app/topics/${p.id}` : '/app/topics'
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 py-5">
        <Link to="/"><Logo /></Link>
        <a href="/app" className="btn-ghost !px-4 !py-2 text-sm">Open the app</a>
      </header>
      <main className="mx-auto max-w-3xl px-5 pb-16">
        {!p ? (
          <section className="card mt-6 text-center">
            <p className="font-display text-2xl font-semibold">This plan isn’t available</p>
            <p className="mt-2 text-muted">It may not be live yet, or it’s no longer shared. There are many other plans to read free in the app.</p>
            <a href="/app/topics" className="btn-primary mt-5">See the plans</a>
          </section>
        ) : (
          <article className="mt-2">
            <div className="relative overflow-hidden rounded-[1.75rem] shadow-xl">
              <TopicCover cover={p.coverKey} topic={p.topic} label={false} className="aspect-[16/9] w-full" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" aria-hidden />
              <div className="absolute inset-x-0 bottom-0 p-5 text-white sm:p-7">
                <p className="text-xs font-semibold tracking-[0.14em] text-gold uppercase">{p.topic ? `${p.topic} · ` : ''}{p.days} days</p>
                <h1 className="mt-1 font-display text-3xl leading-tight font-semibold sm:text-4xl">{p.title}</h1>
                {p.author && <p className="mt-1 text-white/85">by {p.author}</p>}
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <a href={`/signup?next=${encodeURIComponent(next)}`} className="btn-primary"><LineIcon name="bookOpen" className="h-4 w-4" />Start this plan free</a>
              <a href={`/login?next=${encodeURIComponent(next)}`} className="btn-ghost">I have an account</a>
              {p.readers > 1 && <span className="text-sm text-muted">{p.readers.toLocaleString('en-NG')} people have started it</span>}
            </div>
            {p.summary && (
              <section className="card mt-6">
                <p className="font-semibold">What this plan is about</p>
                <p className="mt-2 whitespace-pre-line leading-relaxed">{p.summary}</p>
              </section>
            )}
            {p.dayTitles.length > 0 && (
              <section className="card mt-4">
                <p className="font-semibold">The {p.days} days</p>
                <ol className="mt-3 space-y-2">
                  {p.dayTitles.slice(0, 10).map((t, i) => (
                    <li key={i} className="flex items-center gap-3 text-[15px]">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent">{i + 1}</span>
                      {t}
                    </li>
                  ))}
                </ol>
                {p.dayTitles.length > 10 && <p className="mt-2 text-sm text-muted">…and {p.dayTitles.length - 10} more days</p>}
              </section>
            )}
            {p.authorBio && (
              <section className="card mt-4">
                <p className="font-semibold">About {p.author || 'the writer'}</p>
                {p.authorBio && <p className="mt-2 whitespace-pre-line text-muted">{p.authorBio}</p>}
              </section>
            )}
            <section className="mt-8 rounded-[1.75rem] px-6 py-7 text-white" style={{ background: 'linear-gradient(135deg,var(--brand-navy-2,#002e54),#1d3f73 60%,#c8a03f)' }}>
              <p className="font-display text-2xl font-semibold">A few minutes with God, every day</p>
              <p className="mt-1 text-white/85">Each day has Scripture, a short reading, questions to reflect on and a prayer. Read alone or with friends, and share what you learn with others reading it. Free on TheRenewGym.</p>
              <a href={`/signup?next=${encodeURIComponent(next)}`} className="mt-4 inline-flex rounded-full bg-white px-5 py-2.5 font-semibold text-navy">Start reading</a>
            </section>
          </article>
        )}
      </main>
    </div>
  )
}
