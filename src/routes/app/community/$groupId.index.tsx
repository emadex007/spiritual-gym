import { useState, type FormEvent } from 'react'
import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { BackLink } from '~/components/BackLink'
import { answerJoinRequest, blockUser, cancelJoinRequest, createPost, deleteGroup, deletePost, editPost, getGroup, inviteToGroup, joinGroup, leaveGroup, removeMember, replyToPost, setApproveJoins, setGroupRole, togglePrayed } from '~/fns/community'
import { POST_KINDS, groupKind, groupLook, spaceOf } from '~/lib/content'
import { JourneyCover } from '~/components/Art'
import { FormError, errorText } from '~/components/AuthShell'
import { ReportDialog } from '~/components/ReportDialog'
import { Avatar, timeAgo } from '~/components/Avatar'
import { PrayerTimes } from '~/components/PrayerTimes'
import { Glyph, LineIcon } from '~/components/LineIcon'
import { Portal } from '~/components/Portal'
import { EditGroup } from '~/components/EditGroup'
import { FlyerView } from '~/components/Flyer'
import { EventRecap } from '~/components/EventRecap'
import { AddToCalendar } from '~/components/AddToCalendar'
import { scheduleEvent, type CalEvent } from '~/lib/calendar'
import { inviteLink } from '~/lib/invite'
import { describeSchedule, nextStart, relativeStart } from '~/lib/schedule'
import { Local } from '~/components/LocalTime'

export const Route = createFileRoute('/app/community/$groupId/')({
  validateSearch: (s: Record<string, unknown>): { tab?: 'members' } => (s.tab === 'members' ? { tab: 'members' } : {}),
  loader: ({ params }) => getGroup({ data: params.groupId }),
  component: GroupPage,
})

type Data = Awaited<ReturnType<typeof getGroup>>
type Post = Data['posts'][number]

function GroupPage() {
  const d = Route.useLoaderData()
  const router = useRouter()
  const g = d.group
  const p = groupLook(g)
  const gk = groupKind(g.kind)
  const search = Route.useSearch()
  // An event: its one date, shown at the top and in what's shared. Events aren't prayer groups.
  const event = !!g.is_event
  const isPrayer = gk.key === 'prayer' && !event
  const sp = spaceOf(g.kind, event)
  const eventSched = event ? (d.schedules.find((x) => x.repeats === 'once') ?? null) : null
  const eventWhen = eventSched ? describeSchedule(eventSched) : null
  const eventStart = eventSched ? nextStart(eventSched) : null
  const [tab, setTab] = useState<'wall' | 'members'>(search.tab === 'members' ? 'members' : 'wall')
  const [inviting, setInviting] = useState(false)
  const [editing, setEditing] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [report, setReport] = useState<{ type: 'post' | 'reply' | 'group'; id: string } | null>(null)

  async function join() {
    setBusy(true)
    setErr(null)
    try {
      await joinGroup({ data: { id: g.id } })
      await router.invalidate()
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  async function cancelRequest() {
    setBusy(true)
    try {
      await cancelJoinRequest({ data: g.id })
      await router.invalidate()
    } finally {
      setBusy(false)
    }
  }
  // Leaders: accept/decline, make leader, remove. Each refreshes the page data.
  async function act(fn: () => Promise<unknown>) {
    setErr(null)
    try {
      await fn()
      await router.invalidate()
    } catch (e) {
      setErr(errorText(e))
    }
  }
  async function remove() {
    if (!confirm(`Delete “${g.name}” for everyone? All its posts, prayer requests and meeting times will be removed. This can’t be undone.`)) return
    setBusy(true)
    try {
      await deleteGroup({ data: { id: g.id } })
      await router.navigate({ to: '/app/community' })
    } finally {
      setBusy(false)
    }
  }
  async function leave() {
    if (!confirm(`Leave ${g.name}?`)) return
    await leaveGroup({ data: { id: g.id } })
    await router.navigate({ to: '/app/community' })
  }
  async function share() {
    // The link carries the name and the code: one tap joins (new people sign up first, then land on it)
    const link = g.invite_code ? inviteLink(g.name, g.invite_code) : location.href
    const text = event
      ? `You’re invited: ${g.name}${eventWhen ? `\n🗓️ ${eventWhen}` : ''}\nLive on TheRenewGym. Tap to join: ${link}${g.invite_code ? `\nEvent code: ${g.invite_code}` : ''}`
      : `Join “${g.name}” on TheRenewGym to ${sp.inviteVerb}.\nTap to join: ${link}${g.invite_code ? `\nInvite code: ${g.invite_code}` : ''}`
    try {
      if (navigator.share) await navigator.share({ title: g.name, text })
      else {
        await navigator.clipboard.writeText(text)
        setCopied(true)
      }
    } catch {}
  }

  return (
    <main className="fade-in mx-auto max-w-2xl pb-10 md:px-5 md:pt-10">
      <div className="relative isolate flex min-h-40 flex-col justify-end overflow-hidden md:rounded-[1.75rem]">
        <JourneyCover focus={p.focus} className="absolute inset-0 -z-10 h-full w-full" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/60 to-transparent" />
        <BackLink to="/app/community" className="absolute top-4 left-4 rounded-full bg-black/30 px-3 py-1.5 text-sm font-semibold text-white backdrop-blur">← Back</BackLink>
        <div className="px-5 pt-16 pb-4 text-white">
          <p className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.12em] uppercase opacity-90"><span className="rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-navy">{event ? 'Event' : 'Group'}</span><Glyph e={p.emoji} className="h-3.5 w-3.5" />{p.label}{g.is_featured ? ' · Official' : ''}{g.is_private ? ' · Private' : ''}{g.is_private ? <LineIcon name="lock" className="h-3 w-3" /> : null}</p>
          <h1 className="mt-1 font-display text-2xl leading-tight font-semibold break-words drop-shadow sm:text-3xl">{g.name}</h1>
        </div>
      </div>

      <div className="px-5">
        {g.flyer_key && <FlyerView flyer={g.flyer_key} name={g.name} className="mt-4" />}
        {event && eventWhen && (
          <div className="mt-4 flex items-center gap-3 rounded-2xl bg-accent-soft/60 px-4 py-3">
            <LineIcon name="calendar" className="h-6 w-6 shrink-0 text-accent" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{eventWhen}</p>
              <p className="text-xs text-muted">{eventStart == null ? 'This event has passed' : <Local>{relativeStart(eventStart, eventSched!.duration_min)}</Local>} · live in the app</p>
            </div>
            {eventStart != null && d.isMember && <AddToCalendar compact align="right" name={g.name} events={[scheduleEvent(eventSched!, g.name, g.invite_code ? inviteLink(g.name, g.invite_code) : location.href)].filter((x): x is CalEvent => x != null)} />}
          </div>
        )}
        {g.description && <p className="mt-4 text-muted">{g.description}</p>}
        {(d.isMember || d.leads) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {d.isMember && g.invite_code && (
              <button type="button" className="btn-primary !px-4 !py-2" onClick={share}><LineIcon name="share" className="mr-1.5 inline h-4 w-4 -translate-y-px" />{copied ? 'Copied ✓' : event ? 'Share event' : 'Share group'}</button>
            )}
            {d.leads && <button type="button" className="btn-ghost !px-4 !py-2" onClick={() => setEditing(true)}><LineIcon name="pen" className="mr-1.5 inline h-4 w-4 -translate-y-px" />{event ? 'Edit event' : 'Edit group'}</button>}
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted">{g.member_count} {event ? 'going' : `member${g.member_count === 1 ? '' : 's'}`}</span>
          <span className="flex-1" />
          {d.isMember ? (
            <>
              <button type="button" className="btn-ghost !px-4 !py-2" onClick={() => setInviting(true)}><LineIcon name="share" className="mr-1.5 inline h-4 w-4 -translate-y-px" />Invite</button>
              <MoreMenu
                items={[
                  { label: event ? 'Leave event' : 'Leave group', onClick: leave },
                  ...(d.isOwner ? [{ label: event ? 'Delete event' : 'Delete group', onClick: remove, danger: true }] : []),
                ]}
              />
            </>
          ) : d.pending ? (
            <>
              <span className="rounded-full bg-accent-soft px-3 py-1.5 text-sm font-semibold text-accent"><LineIcon name="clock" className="mr-1 inline h-4 w-4 -translate-y-px" />Request sent</span>
              <button type="button" className="text-sm font-semibold text-muted hover:text-ink" disabled={busy} onClick={cancelRequest}>Cancel</button>
            </>
          ) : (
            <button type="button" className="btn-primary" disabled={busy} onClick={join}>
              {busy ? 'Sending…' : d.invited ? 'Accept invite' : d.approveJoins ? 'Ask to join' : event ? 'Register' : 'Join group'}
            </button>
          )}
        </div>
        {event && d.isMember && <p className="mt-2 text-sm font-semibold text-sage">✓ You’re registered. We’ll remind you the day before and just before it starts.</p>}
        {d.pending && <p className="mt-2 text-sm text-muted">A leader of this group will look at your request. We’ll let you know when you’re in.</p>}
        <FormError message={err} />
        {d.isMember && g.invite_code && (
          <p className="mt-2 text-xs text-muted">Invite code: <span className="font-mono font-semibold tracking-wider text-ink">{g.invite_code}</span></p>
        )}

        <EventRecap
          g={g}
          when={eventWhen}
          attended={d.attended}
          going={g.member_count}
          recordings={d.recordings}
          leads={d.leads}
          isEvent={event}
          past={!!eventSched && (eventStart == null || eventStart <= Date.now())}
        />

        {/* Meet live (voice, video, chat) */}
        <section className="relative mt-5 overflow-hidden rounded-[1.5rem] p-5 text-white" style={{ background: 'linear-gradient(135deg,var(--brand-navy-2),#3a2f86 60%,#6f5ce6)' }}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-gold uppercase">
                {g.live_count > 0 && <span className="h-2 w-2 animate-pulse rounded-full bg-red-400" />}
                {event ? 'Live event' : gk.live}
              </p>
              <p className="mt-1 font-display text-xl font-semibold">{g.live_count > 0 ? `${g.live_count} ${g.live_count === 1 ? 'person is' : 'people are'} ${gk.doing} now` : d.leads ? sp.start : event ? 'The live event' : gk.live}</p>
              <p className="mt-1 text-sm text-white/75">{sp.liveHint}</p>
            </div>
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-gold" aria-hidden><LineIcon name={sp.icon} className="h-7 w-7" /></span>
          </div>
          {d.isMember && (g.live_count > 0 || d.leads) ? (
            <Link to="/app/community/$groupId/live" params={{ groupId: g.id }} className="btn-gold mt-4">
              {g.live_count > 0 ? sp.join : sp.start}
            </Link>
          ) : d.isMember ? (
            <p className="mt-4 flex gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm text-white/85">
              <LineIcon name="bell" className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
              <span>{event ? 'The host starts the live event' : `A leader of this group starts ${sp.start.replace(/^Start /, '').replace(/^a /, 'the ')}`}. You’ll get a notification the moment it begins.</span>
            </p>
          ) : (
            <p className="mt-4 text-sm text-white/80">{event ? 'Join the event to take part live.' : 'Join the group to meet live.'}</p>
          )}
        </section>

        {!event && <PrayerTimes groupId={g.id} schedules={d.schedules} canSchedule={d.canSchedule} isMember={d.isMember} notifyOn={d.notifyOn} prayer={isPrayer} heading={sp.times ?? 'Meeting times'} word={sp.timeWord || 'meeting time'} liveCount={g.live_count} />}

        <div className="mt-6 grid grid-cols-2 gap-1 rounded-full bg-surface-2 p-1">
          {(['wall', 'members'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)} className={`rounded-full py-2 text-sm font-medium ${tab === t ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}>
              <LineIcon name={t === 'wall' ? (isPrayer ? 'prayer' : 'chat') : 'users'} className="mr-1.5 inline h-4 w-4 -translate-y-px" />{t === 'wall' ? (event ? 'Event wall' : gk.wall) : event ? `Going (${d.members.length})` : `Members (${d.members.length})`}
              {t === 'members' && d.requests.length > 0 && <span className="ml-1.5 rounded-full bg-red-500 px-1.5 py-0.5 text-[11px] font-bold text-white">{d.requests.length}</span>}
            </button>
          ))}
        </div>

        {tab === 'wall' ? (
          <>
            {d.isMember && <Composer groupId={g.id} kinds={sp.wall} leader={d.leads} />}
            <div className="mt-4 space-y-3">
              {d.posts.length === 0 && <p className="py-8 text-center text-muted">{sp.empty}</p>}
              {d.posts.map((post) => (
                <PostCard key={post.id} post={post} me={d.me} canModerate={d.leads} isMember={d.isMember} onReport={(type, id) => setReport({ type, id })} />
              ))}
            </div>
            {!d.leads && d.isMember && (
              <button type="button" className="mt-6 text-xs font-semibold text-muted hover:text-red-600" onClick={() => setReport({ type: 'group', id: g.id })}>
                Report this group
              </button>
            )}
          </>
        ) : (
          <>
            {d.requests.length > 0 && (
              <section className="card mt-4 !p-0">
                <p className="px-4 pt-4 font-semibold">Asking to join ({d.requests.length})</p>
                <ul className="mt-2 divide-y divide-line">
                  {d.requests.map((r) => (
                    <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                      <Avatar name={r.name} src={r.avatar} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{r.name}</span>
                        <span className="text-xs text-muted">{timeAgo(r.at)}</span>
                      </span>
                      <button type="button" className="rounded-full px-3 py-1.5 text-sm font-semibold text-muted hover:bg-surface-2" onClick={() => act(() => answerJoinRequest({ data: { groupId: g.id, userId: r.id, accept: false } }))}>Decline</button>
                      <button type="button" className="btn-primary !px-4 !py-1.5 text-sm" onClick={() => act(() => answerJoinRequest({ data: { groupId: g.id, userId: r.id, accept: true } }))}>Accept</button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {d.canManageLeaders && (
              <label className="card mt-4 flex cursor-pointer items-start gap-3">
                <input type="checkbox" className="mt-1 h-5 w-5 accent-[var(--color-accent)]" checked={d.approveJoins} onChange={(e) => act(() => setApproveJoins({ data: { groupId: g.id, on: e.target.checked } }))} />
                <span>
                  <span className="block font-semibold">Accept new members myself</span>
                  <span className="text-sm text-muted">People ask to join and a leader accepts them. Turn off to let anyone join straight away.</span>
                </span>
              </label>
            )}
            <ul className="card mt-4 divide-y divide-line !p-0">
              {d.members.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                  <Avatar name={m.name} src={m.avatar} />
                  <span className="min-w-0 flex-1 truncate font-medium">{m.name}{m.id === d.me ? ' (you)' : ''}</span>
                  {m.role === 'owner' && <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">Created the group</span>}
                  {m.role === 'leader' && <span className="rounded-full bg-sage-soft px-2.5 py-0.5 text-xs font-semibold text-sage">Leader</span>}
                  {m.id !== d.me && m.role !== 'owner' && (d.canManageLeaders || (d.leads && m.role === 'member')) && (
                    <MemberMenu
                      leader={m.role === 'leader'}
                      canSetLeader={d.canManageLeaders}
                      onLeader={(on) => act(() => setGroupRole({ data: { groupId: g.id, userId: m.id, leader: on } }))}
                      onRemove={() => confirm(`Remove ${m.name} from ${g.name}?`) && act(() => removeMember({ data: { groupId: g.id, userId: m.id } }))}
                    />
                  )}
                </li>
              ))}
            </ul>
            {d.canManageLeaders && <p className="mt-2 px-1 text-xs text-muted">Leaders can start live prayer, accept new members, set prayer times, post announcements and remove posts.</p>}
          </>
        )}
      </div>

      {editing && <EditGroup g={g} when={eventSched ? { on_date: eventSched.on_date, time: eventSched.time } : null} onClose={() => setEditing(false)} />}
      {inviting && <InviteSheet groupId={g.id} name={g.name} code={g.invite_code} onShare={share} copied={copied} onClose={() => setInviting(false)} />}
      {report && <ReportDialog targetType={report.type} targetId={report.id} onClose={() => setReport(null)} />}
    </main>
  )
}

/** Leader tools for one member: make or remove leader (the owner), remove from the group */
function MemberMenu({ leader, canSetLeader, onLeader, onRemove }: { leader: boolean; canSetLeader: boolean; onLeader: (on: boolean) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <span className="relative">
      <button type="button" className="rounded-full px-2 py-1 text-muted hover:bg-surface-2" aria-label="Member options" onClick={() => setOpen((o) => !o)}>
        <LineIcon name="more" className="h-5 w-5" strokeWidth={3} />
      </button>
      {open && (
        <span className="absolute right-0 z-10 mt-1 block w-48 overflow-hidden rounded-2xl border border-line bg-surface text-sm shadow-lg" onMouseLeave={() => setOpen(false)}>
          {canSetLeader && (
            <button type="button" className="block w-full px-4 py-2.5 text-left hover:bg-surface-2" onClick={() => (setOpen(false), onLeader(!leader))}>
              {leader ? 'Remove as leader' : 'Make a leader'}
            </button>
          )}
          <button type="button" className="block w-full px-4 py-2.5 text-left text-red-600 hover:bg-surface-2" onClick={() => (setOpen(false), onRemove())}>Remove from group</button>
        </span>
      )}
    </span>
  )
}

/** Invite by email (members get a notification, others an email), or share the code */
function InviteSheet({ groupId, name, code, onShare, copied, onClose }: { groupId: string; name: string; code: string | null; onShare: () => void; copied: boolean; onClose: () => void }) {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  async function send(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    setDone(null)
    try {
      const r = await inviteToGroup({ data: { groupId, email } })
      setDone(r.sent === 'member' ? `${email} is already in the group.` : r.sent === 'notified' ? `Invite sent. ${email} has a notification in the app.` : `Invite emailed to ${email}.`)
      setEmail('')
    } catch (x) {
      setErr(errorText(x))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Portal>
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center" onClick={onClose} role="dialog" aria-label="Invite people">
      <div className="fade-in w-full max-w-md rounded-3xl bg-surface p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <p className="font-display text-xl font-semibold">Invite to {name}</p>
          <button type="button" className="text-sm text-muted" onClick={onClose}>Close</button>
        </div>
        <p className="mt-1 text-sm text-muted">If they’re on TheRenewGym they get a notification. If not, we email them a link to join.</p>
        <form onSubmit={send} className="mt-4 flex gap-2">
          <input className="input min-w-0 flex-1" type="email" inputMode="email" placeholder="Their email address" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email address" />
          <button className="btn-primary shrink-0" disabled={busy || !email.trim()}>{busy ? 'Sending…' : 'Invite'}</button>
        </form>
        {done && <p className="mt-3 rounded-2xl bg-sage-soft px-4 py-2.5 text-sm font-medium text-sage">{done}</p>}
        <div className="mt-2"><FormError message={err} /></div>
        {code && (
          <div className="mt-4 border-t border-line pt-4">
            <p className="text-sm text-muted">Or share the invite link. It has the code in it, so one tap joins:</p>
            <p className="mt-2 break-all rounded-2xl bg-surface-2 px-3 py-2 font-mono text-xs">{inviteLink(name, code)}</p>
            <p className="mt-1 text-xs text-muted">Invite code: <span className="font-mono font-semibold tracking-wider text-ink">{code}</span></p>
            <button type="button" className="btn-ghost mt-3 w-full" onClick={onShare}>{copied ? 'Copied ✓' : 'Share the invite link'}</button>
          </div>
        )}
      </div>
    </div>
    </Portal>
  )
}

const PLACEHOLDER: Record<string, string> = {
  request: 'What would you like us to pray about, and why?',
  testimony: 'What has God done? Share it to encourage others.',
  encouragement: 'Share a word of encouragement or a verse.',
  question: 'Ask the group a question about the Word or the faith.',
  note: 'Share your notes or the lesson, e.g. “Romans 8: key points…”',
  announcement: 'Tell the group what’s coming up, e.g. the next meeting or outreach.',
}

function Composer({ groupId, kinds: allowed, leader }: { groupId: string; kinds: readonly string[]; leader: boolean }) {
  const router = useRouter()
  // What can be posted depends on the space (prayer group, Bible study, event…); announcements are for leaders
  const kinds = allowed.filter((k) => k !== 'announcement' || leader).concat(leader && !allowed.includes('announcement') ? ['announcement'] : [])
  const [kind, setKind] = useState<string>(kinds[0])
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function post() {
    setBusy(true)
    setError(null)
    try {
      await createPost({ data: { groupId, kind, body } })
      setBody('')
      await router.invalidate()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="card mt-4">
      <div className="flex flex-wrap gap-2">
        {POST_KINDS.filter((k) => kinds.includes(k.key)).map((k) => (
          <button key={k.key} type="button" onClick={() => setKind(k.key)} className={`chip !px-3 !py-1.5 text-xs ${kind === k.key ? 'chip-on' : ''}`}>
            <Glyph e={k.emoji} className="mr-1 inline-block h-3.5 w-3.5 -translate-y-px" />{k.label}
          </button>
        ))}
      </div>
      <textarea
        rows={3}
        className="input mt-3"
        placeholder={PLACEHOLDER[kind] ?? 'Share a word of encouragement or a verse.'}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={2000}
      />
      <p className="mt-1 text-xs text-muted">Everyone in this group can see this. Don’t share phone numbers, addresses or bank details.</p>
      <div className="mt-2"><FormError message={error} /></div>
      <button type="button" className="btn-primary mt-3" disabled={busy || body.trim().length < 3} onClick={post}>{busy ? 'Posting…' : 'Share'}</button>
    </section>
  )
}

function PostCard({ post, me, canModerate, isMember, onReport }: { post: Post; me: string; canModerate: boolean; isMember: boolean; onReport: (t: 'post' | 'reply', id: string) => void }) {
  const router = useRouter()
  const [prayed, setPrayed] = useState(!!post.i_prayed)
  const [count, setCount] = useState(post.prayed_count)
  const [showReplies, setShowReplies] = useState(post.replies.length > 0 && post.replies.length <= 2)
  const [reply, setReply] = useState('')
  const [menu, setMenu] = useState(false)
  const kind = POST_KINDS.find((k) => k.key === post.kind) ?? POST_KINDS[0]
  const mine = post.user_id === me

  async function pray() {
    setPrayed(!prayed)
    setCount((c) => c + (prayed ? -1 : 1))
    try {
      await togglePrayed({ data: { postId: post.id } })
    } catch {
      setPrayed(prayed)
      setCount(post.prayed_count)
    }
  }
  async function sendReply() {
    if (!reply.trim()) return
    await replyToPost({ data: { postId: post.id, body: reply } })
    setReply('')
    setShowReplies(true)
    await router.invalidate()
  }
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(post.body)
  async function saveEdit() {
    if (draft.trim().length < 3) return
    await editPost({ data: { postId: post.id, body: draft } })
    setEditing(false)
    await router.invalidate()
  }
  async function remove() {
    if (!confirm('Remove this post?')) return
    await deletePost({ data: { postId: post.id } })
    await router.invalidate()
  }
  async function block() {
    if (!confirm(`Block ${post.author.split(' ')[0]}? You won’t see their posts anymore.`)) return
    await blockUser({ data: { userId: post.user_id } })
    await router.invalidate()
  }

  return (
    <article className="card">
      <div className="flex items-start gap-3">
        <Avatar name={post.author} src={post.avatar} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="font-semibold">{post.author.split(' ')[0]}</p>
            <span className="text-xs text-muted">· {timeAgo(post.created_at)}</span>
          </div>
          <span className="mt-0.5 inline-block rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted"><Glyph e={kind.emoji} className="mr-1 inline-block h-3 w-3 -translate-y-px" />{kind.label}</span>
        </div>
        <div className="relative">
          <button type="button" aria-label="More" className="rounded-full px-2 py-1 text-muted hover:bg-surface-2" onClick={() => setMenu(!menu)}>⋯</button>
          {menu && (
            <div className="absolute right-0 z-10 mt-1 w-40 overflow-hidden rounded-2xl border border-line bg-surface text-sm shadow-lg" onMouseLeave={() => setMenu(false)}>
              {mine && <button type="button" className="block w-full px-4 py-2.5 text-left hover:bg-surface-2" onClick={() => { setMenu(false); setDraft(post.body); setEditing(true) }}>Edit post</button>}
              {(mine || canModerate) && <button type="button" className="block w-full px-4 py-2.5 text-left hover:bg-surface-2" onClick={remove}>Remove post</button>}
              {!mine && <button type="button" className="block w-full px-4 py-2.5 text-left hover:bg-surface-2" onClick={() => { setMenu(false); onReport('post', post.id) }}>Report</button>}
              {!mine && <button type="button" className="block w-full px-4 py-2.5 text-left hover:bg-surface-2" onClick={block}>Block person</button>}
            </div>
          )}
        </div>
      </div>
      {editing ? (
        <div className="mt-3 space-y-2">
          <textarea className="input min-h-24" value={draft} maxLength={2000} onChange={(e) => setDraft(e.target.value)} aria-label="Edit your post" />
          <div className="flex gap-2">
            <button type="button" className="btn-ghost !py-2" onClick={() => setEditing(false)}>Cancel</button>
            <button type="button" className="btn-primary !py-2" disabled={draft.trim().length < 3} onClick={saveEdit}>Save</button>
          </div>
        </div>
      ) : (
        <p className="mt-3 whitespace-pre-wrap leading-relaxed">{post.body}</p>
      )}
      <div className="mt-4 flex items-center gap-2">
        <button
          type="button"
          disabled={!isMember}
          onClick={pray}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition ${prayed ? 'bg-[#6f5ce6] text-white' : 'bg-[#ebe8fd] text-[#4c3fb8]'}`}
        >
          {post.kind === 'request' ? <><LineIcon name="prayer" className="h-4 w-4" />{prayed ? 'I prayed' : 'Pray'}</> : prayed ? '🙌 Amen!' : '🙌 Amen'}{count > 0 ? ` · ${count}` : ''}
        </button>
        <button type="button" className="rounded-full px-3 py-2 text-sm font-semibold text-muted hover:bg-surface-2" onClick={() => setShowReplies(!showReplies)}>
          <LineIcon name="chat" className="mr-1 inline h-4 w-4 -translate-y-px" />{post.replies.length || ''} {post.replies.length === 1 ? 'reply' : 'replies'}
        </button>
      </div>
      {showReplies && (
        <div className="mt-3 space-y-2 border-t border-line pt-3">
          {post.replies.map((r) => (
            <div key={r.id} className="flex gap-2">
              <Avatar name={r.author} src={r.avatar} small />
              <div className="min-w-0 flex-1 rounded-2xl bg-surface-2 px-3 py-2">
                <p className="text-xs font-semibold">{r.author.split(' ')[0]} <span className="font-normal text-muted">· {timeAgo(r.created_at)}</span></p>
                <p className="text-sm whitespace-pre-wrap">{r.body}</p>
              </div>
              {r.user_id !== me && (
                <button type="button" className="self-start text-[11px] text-muted hover:text-red-600" onClick={() => onReport('reply', r.id)} aria-label="Report reply">Report</button>
              )}
            </div>
          ))}
          {isMember && (
            <div className="flex gap-2">
              <input className="input !py-2.5 text-sm" placeholder="Write a reply or “Praying for you”" value={reply} onChange={(e) => setReply(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendReply()} maxLength={1000} />
              <button type="button" className="btn-primary !px-4 !py-2" disabled={!reply.trim()} onClick={sendReply}>Send</button>
            </div>
          )}
        </div>
      )}
    </article>
  )
}

/** Less-used actions (leave, delete) tucked behind "⋯" so the page stays calm */
function MoreMenu({ items }: { items: { label: string; onClick: () => void; danger?: boolean }[] }) {
  const [open, setOpen] = useState(false)
  return (
    <span className="relative">
      <button type="button" className="btn-ghost !px-3 !py-2" aria-label="More" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <LineIcon name="more" className="h-4 w-4" />
      </button>
      {open && (
        <span className="fade-in absolute right-0 z-20 mt-1 block w-44 overflow-hidden rounded-2xl border border-line bg-surface text-sm shadow-lg">
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              className={`block w-full px-4 py-3 text-left font-semibold hover:bg-surface-2 ${it.danger ? 'text-red-600' : ''}`}
              onClick={() => {
                setOpen(false)
                it.onClick()
              }}
            >
              {it.label}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}
