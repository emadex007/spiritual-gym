import { createServerFn } from '@tanstack/react-start'
import { markActive } from '~/lib/streak-server'
import { checkAwards } from '~/lib/award-server'
import { announceNew } from '~/lib/public-news'
import { db, env } from '~/lib/env'
import { mediaImageSize } from '~/lib/image-size'
import { requireUser } from '~/lib/auth'
import { requireAdmin, audit } from '~/lib/admin'
import { notify } from '~/lib/notify'
import { askCoach } from '~/lib/coach'
import { adminAlert } from '~/lib/admin-alerts'
import { dayString, daysBetween, newId } from '~/lib/util'
import { MAX_DAYS, TOPICS } from '~/lib/topics'
import { circleInfo, inviteCode, listComments } from '~/lib/reading'

// Topic plans: members write a plan (7 days on anxiety, 21 on marriage…), an admin approves it, then anyone can read it
// day by day, alone or together in a circle, and talk about each day.

type Plan = {
  id: string; author_id: string; title: string; topic: string; summary: string; author_name: string; author_bio: string
  cover_key: string | null; days: number; status: string; review_note: string | null; readers: number; created_at: string; updated_at: string
}
type Day = { day: number; title: string; scripture: string; body: string; prayer: string; reflect: string; step: string }
type User = { id: string; role: string; name: string; email: string }

const clip = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n)
const COLS = 'p.id, p.author_id, p.title, p.topic, p.summary, p.author_name, p.author_bio, p.cover_key, p.days, p.status, p.review_note, p.readers, p.created_at, p.updated_at'

async function getPlanRow(id: string) {
  const p = await db().prepare(`SELECT ${COLS} FROM topic_plans p WHERE p.id = ?`).bind(id).first<Plan>()
  if (!p) throw new Error('This plan was not found.')
  return p
}
/** The author (or an admin) editing their own plan */
async function myPlan(id: string, user: User) {
  const p = await getPlanRow(id)
  if (p.author_id !== user.id && user.role !== 'admin') throw new Error('This isn’t your plan.')
  return p
}
async function myEnrolment(planId: string, userId: string) {
  return db()
    .prepare(`SELECT id, start_date, status, circle_id FROM user_topic_plans WHERE user_id = ? AND plan_id = ? AND status IN ('active', 'completed') ORDER BY status = 'active' DESC, created_at DESC LIMIT 1`)
    .bind(userId, planId)
    .first<{ id: string; start_date: string; status: string; circle_id: string | null }>()
}
/** Readers can open an approved plan, or one they already started (even if it's being edited again) */
async function readablePlan(id: string, user: User) {
  const p = await getPlanRow(id)
  if (p.status === 'approved' || p.author_id === user.id || user.role === 'admin') return p
  if (await myEnrolment(id, user.id)) return p
  throw new Error('This plan isn’t available.')
}
const todayOf = (start: string, days: number) => Math.min(days, Math.max(1, daysBetween(start, dayString()) + 1))

// ---------------- Browse and read ----------------

/** Approved plans (filter by topic or search), and the ones I'm reading */
export const listTopicPlans = createServerFn({ method: 'GET' })
  .validator((d?: { topic?: string; q?: string }) => ({ topic: clip(d?.topic, 40), q: clip(d?.q, 60) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const like = `%${data.q.replace(/[%_]/g, '')}%`
    const [plans, mine] = await Promise.all([
      db()
        .prepare(
          `SELECT ${COLS} FROM topic_plans p WHERE p.status = 'approved'
             AND (?1 = '' OR p.topic = ?1) AND (?2 = '' OR p.title LIKE ?3 OR p.summary LIKE ?3 OR p.author_name LIKE ?3)
           ORDER BY p.approved_at DESC LIMIT 200`,
        )
        .bind(data.topic, data.q, like)
        .all<Plan>(),
      db()
        .prepare(
          `SELECT u.id AS enrol_id, u.start_date, u.circle_id, ${COLS},
                  (SELECT COUNT(*) FROM topic_days_done d WHERE d.user_plan_id = u.id) AS done
           FROM user_topic_plans u JOIN topic_plans p ON p.id = u.plan_id WHERE u.user_id = ? AND u.status = 'active' ORDER BY u.created_at DESC`,
        )
        .bind(user.id)
        .all<Plan & { enrol_id: string; start_date: string; circle_id: string | null; done: number }>(),
    ])
    return {
      plans: plans.results.map(publicPlan),
      mine: mine.results.map((m) => ({ ...publicPlan(m), enrolId: m.enrol_id, done: m.done, today: todayOf(m.start_date, m.days), together: !!m.circle_id })),
    }
  })

const publicPlan = (p: Plan) => ({ id: p.id, title: p.title, topic: p.topic, summary: p.summary, author: p.author_name, cover: p.cover_key, days: p.days, readers: p.readers })

/** One plan: details, the list of days, and my progress (and my circle) if I've started it */
export const getTopicPlan = createServerFn({ method: 'GET' })
  .validator((id: string) => clip(id, 40))
  .handler(async ({ data: id }) => {
    const user = await requireUser()
    const p = await readablePlan(id, user)
    const [days, me] = await Promise.all([
      db().prepare('SELECT day, title FROM topic_plan_days WHERE plan_id = ? AND day <= ? ORDER BY day').bind(id, p.days).all<{ day: number; title: string }>(),
      myEnrolment(id, user.id),
    ])
    const done = me ? (await db().prepare('SELECT day FROM topic_days_done WHERE user_plan_id = ?').bind(me.id).all<{ day: number }>()).results.map((d) => d.day) : []
    const circle = me?.circle_id ? await circleInfo(me.circle_id, user.id) : null
    return {
      plan: { ...publicPlan(p), bio: p.author_bio, status: p.status, isAuthor: p.author_id === user.id },
      days: Array.from({ length: p.days }, (_, i) => ({ day: i + 1, title: days.results.find((d) => d.day === i + 1)?.title ?? '' })),
      mine: me ? { id: me.id, status: me.status, today: todayOf(me.start_date, p.days), done } : null,
      circle,
    }
  })

/** One day's reading, with the conversation about it (my circle's, or everyone's if I'm reading alone) */
export const getTopicDay = createServerFn({ method: 'GET' })
  .validator((d: { id: string; day: number }) => ({ id: clip(d?.id, 40), day: Math.max(1, Math.floor(Number(d?.day) || 1)) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const p = await readablePlan(data.id, user)
    if (data.day > p.days) throw new Error('That day isn’t part of this plan.')
    const day = await db().prepare('SELECT day, title, scripture, body, prayer, reflect, step FROM topic_plan_days WHERE plan_id = ? AND day = ?').bind(data.id, data.day).first<Day>()
    const me = await myEnrolment(data.id, user.id)
    const comments = await listComments('topic', data.id, data.day, me?.circle_id ?? null, user.id)
    return { day: day ?? { day: data.day, title: '', scripture: '', body: '', prayer: '', reflect: '', step: '' }, total: p.days, comments, inCircle: !!me?.circle_id, reading: !!me, isAuthor: p.author_id === user.id }
  })

/** Start a plan: alone, together (makes a circle with an invite code), or joining friends with their code */
export const startTopicPlan = createServerFn({ method: 'POST' })
  .validator((d: { id: string; together?: boolean; code?: string }) => ({ id: clip(d?.id, 40), together: !!d?.together, code: clip(d?.code, 12).toUpperCase() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const p = await readablePlan(data.id, user)
    if (p.status !== 'approved' && p.author_id !== user.id && user.role !== 'admin') throw new Error('This plan isn’t available yet.')
    let circleId: string | null = null
    if (data.code) {
      const c = await db().prepare(`SELECT id FROM read_circles WHERE invite_code = ? AND kind = 'topic' AND target_id = ?`).bind(data.code, data.id).first<{ id: string }>()
      if (!c) throw new Error('That code isn’t for this plan. Check it with your friend.')
      circleId = c.id
    } else if (data.together) {
      circleId = newId()
      await db()
        .prepare(`INSERT INTO read_circles (id, kind, target_id, name, invite_code, created_by) VALUES (?, 'topic', ?, ?, ?, ?)`)
        .bind(circleId, data.id, `${user.name.split(' ')[0]}’s circle`, inviteCode(), user.id)
        .run()
    }
    const existing = await myEnrolment(data.id, user.id)
    if (existing?.status === 'active') {
      if (circleId) await db().prepare('UPDATE user_topic_plans SET circle_id = ? WHERE id = ?').bind(circleId, existing.id).run()
      return { id: existing.id }
    }
    const id = newId()
    await db().batch([
      db().prepare('INSERT INTO user_topic_plans (id, user_id, plan_id, start_date, circle_id) VALUES (?, ?, ?, ?, ?)').bind(id, user.id, data.id, dayString(), circleId),
      db().prepare('UPDATE topic_plans SET readers = readers + 1 WHERE id = ?').bind(data.id),
    ])
    if (user.id !== p.author_id) await readerMilestone(p, user.id)
    return { id }
  })

export const markTopicDay = createServerFn({ method: 'POST' })
  .validator((d: { id: string; day: number; done: boolean }) => ({ id: clip(d?.id, 40), day: Math.floor(Number(d?.day) || 0), done: !!d?.done }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const me = await db()
      .prepare('SELECT u.id, u.start_date, p.days FROM user_topic_plans u JOIN topic_plans p ON p.id = u.plan_id WHERE u.id = ? AND u.user_id = ?')
      .bind(data.id, user.id)
      .first<{ id: string; start_date: string; days: number }>()
    if (!me) throw new Error('Plan not found.')
    if (data.day < 1 || data.day > me.days) throw new Error('That day isn’t part of this plan.')
    if (data.done && data.day > todayOf(me.start_date, me.days)) throw new Error('That day hasn’t come yet. You can read ahead, and tick it on the day.')
    if (data.done) {
      await db().prepare('INSERT OR IGNORE INTO topic_days_done (user_plan_id, day) VALUES (?, ?)').bind(me.id, data.day).run()
      await markActive(user.id, 'topic')
      await checkAwards(user.id, 'active').catch(() => [])
    }
    else await db().prepare('DELETE FROM topic_days_done WHERE user_plan_id = ? AND day = ?').bind(me.id, data.day).run()
    const n = (await db().prepare('SELECT COUNT(*) AS n FROM topic_days_done WHERE user_plan_id = ?').bind(me.id).first<{ n: number }>())?.n ?? 0
    const finished = n >= me.days
    await db()
      .prepare(`UPDATE user_topic_plans SET status = ?, finished_at = CASE WHEN ? THEN COALESCE(finished_at, datetime('now')) ELSE NULL END WHERE id = ?`)
      .bind(finished ? 'completed' : 'active', finished ? 1 : 0, me.id)
      .run()
    return { finished }
  })

export const stopTopicPlan = createServerFn({ method: 'POST' })
  .validator((id: string) => clip(id, 40))
  .handler(async ({ data }) => {
    const user = await requireUser()
    await db().prepare(`UPDATE user_topic_plans SET status = 'stopped' WHERE id = ? AND user_id = ?`).bind(data, user.id).run()
    return { ok: true }
  })

// ---------------- Talking about a day (topic plans and books) ----------------

/** A reflection on a day's reading (or a reply to one). In a circle, only the circle sees it (and gets a notification).
 *  "Just for me" reflections are seen by no one else and send no notifications. The plan's writer hears about
 *  new public reflections; the person replied to hears about replies. */
export const addComment = createServerFn({ method: 'POST' })
  .validator((d: { kind: string; targetId: string; day: number; body: string; parentId?: string; private?: boolean }) => {
    const body = clip(d?.body, 4000)
    if (body.length < 2) throw new Error('Write something first.')
    return {
      kind: d?.kind === 'book' ? ('book' as const) : ('topic' as const),
      targetId: clip(d?.targetId, 40),
      day: Math.max(1, Math.floor(Number(d?.day) || 1)),
      body,
      parentId: clip(d?.parentId, 40) || null,
      private: !!d?.private && !d?.parentId,
    }
  })
  .handler(async ({ data }) => {
    const user = await requireUser()
    const me =
      data.kind === 'topic'
        ? await myEnrolment(data.targetId, user.id)
        : await db().prepare('SELECT id, circle_id FROM user_books WHERE user_id = ? AND book_id = ?').bind(user.id, data.targetId).first<{ id: string; circle_id: string | null }>()
    const isWriter =
      data.kind === 'topic' && !!(await db().prepare('SELECT 1 AS ok FROM topic_plans WHERE id = ? AND author_id = ?').bind(data.targetId, user.id).first())
    if (!me && !(isWriter && data.parentId)) throw new Error('Start reading it to join the conversation.')
    const recent = await db().prepare(`SELECT COUNT(*) AS n FROM read_comments WHERE user_id = ? AND created_at > datetime('now', '-1 hour')`).bind(user.id).first<{ n: number }>()
    if ((recent?.n ?? 0) >= 40) throw new Error('You’ve posted a lot in the last hour. Please wait a little.')
    let circleId = me?.circle_id ?? null
    let parent: { user_id: string; circle_id: string | null } | null = null
    if (data.parentId) {
      parent = await db()
        .prepare('SELECT user_id, circle_id FROM read_comments WHERE id = ? AND kind = ? AND target_id = ? AND day = ? AND is_hidden = 0 AND is_private = 0 AND parent_id IS NULL')
        .bind(data.parentId, data.kind, data.targetId, data.day)
        .first<{ user_id: string; circle_id: string | null }>()
      if (!parent) throw new Error('That reflection isn’t there any more.')
      if (parent.circle_id && parent.circle_id !== me?.circle_id) throw new Error('Only the reading circle can reply here.')
      circleId = parent.circle_id
    }
    const id = newId()
    await db()
      .prepare('INSERT INTO read_comments (id, kind, target_id, day, circle_id, user_id, body, parent_id, is_private) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, data.kind, data.targetId, data.day, circleId, user.id, data.body, data.parentId, data.private ? 1 : 0)
      .run()
    if (data.private) return { id }
    const first = user.name.split(' ')[0]
    const url = data.kind === 'topic' ? `/app/topics/${data.targetId}?day=${data.day}` : `/app/books/${data.targetId}/read?day=${data.day}`
    try {
      if (parent) {
        if (parent.user_id !== user.id)
          await notify({ userIds: [parent.user_id] }, { kind: 'circle', title: `${first} replied to your reflection on day ${data.day}`, body: data.body.slice(0, 120), url, tag: `rr-${data.parentId}` })
      } else if (circleId) {
        const others = await db()
          .prepare(
            data.kind === 'topic'
              ? `SELECT user_id FROM user_topic_plans WHERE circle_id = ? AND status != 'stopped' AND user_id != ?`
              : `SELECT user_id FROM user_books WHERE circle_id = ? AND user_id != ?`,
          )
          .bind(circleId, user.id)
          .all<{ user_id: string }>()
        await notify({ userIds: others.results.map((o) => o.user_id) }, { kind: 'circle', title: `${first} shared a reflection on day ${data.day}`, body: data.body.slice(0, 120), url, tag: `rc-${circleId}-${data.day}` })
      } else if (data.kind === 'topic') {
        const p = await db().prepare('SELECT author_id, title FROM topic_plans WHERE id = ?').bind(data.targetId).first<{ author_id: string; title: string }>()
        if (p && p.author_id !== user.id)
          await notify({ userIds: [p.author_id] }, { kind: 'plan', title: `💬 A reader reflected on day ${data.day} of “${p.title}”`, body: data.body.slice(0, 120), url, tag: `plan-refl-${data.targetId}-${data.day}` })
      }
    } catch {}
    return { id }
  })

/** Say Amen to a reflection (or take it back) */
export const toggleAmen = createServerFn({ method: 'POST' })
  .validator((id: string) => clip(id, 40))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const c = await db().prepare('SELECT id FROM read_comments WHERE id = ? AND is_hidden = 0 AND (is_private = 0 OR user_id = ?)').bind(data, user.id).first()
    if (!c) throw new Error('That reflection isn’t there any more.')
    const had = await db().prepare('DELETE FROM read_comment_amens WHERE comment_id = ? AND user_id = ? RETURNING 1 AS x').bind(data, user.id).first()
    if (!had) await db().prepare('INSERT OR IGNORE INTO read_comment_amens (comment_id, user_id) VALUES (?, ?)').bind(data, user.id).run()
    return { amened: !had }
  })

export const deleteComment = createServerFn({ method: 'POST' })
  .validator((id: string) => clip(id, 40))
  .handler(async ({ data }) => {
    const user = await requireUser()
    await db()
      .prepare(`UPDATE read_comments SET is_hidden = 1 WHERE id = ? AND (user_id = ? OR ? = 'admin')`)
      .bind(data, user.id, user.role)
      .run()
    return { ok: true }
  })

/** Leave my circle and read on alone */
export const leaveCircle = createServerFn({ method: 'POST' })
  .validator((d: { kind: string; targetId: string }) => ({ kind: d?.kind === 'book' ? 'book' : 'topic', targetId: clip(d?.targetId, 40) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    if (data.kind === 'topic') await db().prepare(`UPDATE user_topic_plans SET circle_id = NULL WHERE user_id = ? AND plan_id = ?`).bind(user.id, data.targetId).run()
    else await db().prepare(`UPDATE user_books SET circle_id = NULL WHERE user_id = ? AND book_id = ?`).bind(user.id, data.targetId).run()
    return { ok: true }
  })

/** I'm already reading it alone: start a circle so friends can read with me (keeps my progress) */
export const createCircle = createServerFn({ method: 'POST' })
  .validator((d: { kind: string; targetId: string }) => ({ kind: d?.kind === 'book' ? ('book' as const) : ('topic' as const), targetId: clip(d?.targetId, 40) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const me =
      data.kind === 'topic'
        ? await myEnrolment(data.targetId, user.id)
        : await db().prepare('SELECT id, circle_id, days FROM user_books WHERE user_id = ? AND book_id = ?').bind(user.id, data.targetId).first<{ id: string; circle_id: string | null; days: number }>()
    if (!me) throw new Error('Start reading it first.')
    if (me.circle_id) return { ok: true }
    const id = newId()
    await db().batch([
      db()
        .prepare('INSERT INTO read_circles (id, kind, target_id, name, invite_code, days, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(id, data.kind, data.targetId, `${user.name.split(' ')[0]}’s circle`, inviteCode(), 'days' in me ? me.days : null, user.id),
      db().prepare(`UPDATE ${data.kind === 'topic' ? 'user_topic_plans' : 'user_books'} SET circle_id = ? WHERE id = ?`).bind(id, me.id),
    ])
    return { ok: true }
  })

/** Join friends' circle with their code when I'm already reading it (keeps my progress) */
export const joinCircle = createServerFn({ method: 'POST' })
  .validator((code: string) => clip(code, 12).toUpperCase())
  .handler(async ({ data }) => {
    const user = await requireUser()
    const c = await db().prepare('SELECT id, kind, target_id FROM read_circles WHERE invite_code = ?').bind(data).first<{ id: string; kind: string; target_id: string }>()
    if (!c) throw new Error('No reading circle found with that code.')
    const table = c.kind === 'book' ? 'user_books' : 'user_topic_plans'
    const col = c.kind === 'book' ? 'book_id' : 'plan_id'
    const r = await db().prepare(`UPDATE ${table} SET circle_id = ? WHERE user_id = ? AND ${col} = ?${c.kind === 'book' ? '' : " AND status = 'active'"}`).bind(c.id, user.id, c.target_id).run()
    return { joined: !!r.meta.changes, kind: c.kind, targetId: c.target_id }
  })

/** A circle's invite code → where to go (topic plan or book) */
export const findCircle = createServerFn({ method: 'GET' })
  .validator((code: string) => clip(code, 12).toUpperCase())
  .handler(async ({ data }) => {
    await requireUser()
    const c = await db().prepare('SELECT kind, target_id FROM read_circles WHERE invite_code = ?').bind(data).first<{ kind: string; target_id: string }>()
    if (!c) throw new Error('No reading circle found with that code.')
    return { kind: c.kind as 'topic' | 'book', targetId: c.target_id }
  })

// ---------------- Writing a plan (any member; an admin approves it) ----------------

/** Plans I've written, with their review status */
export const myTopicPlans = createServerFn({ method: 'GET' }).handler(async () => {
  const user = await requireUser()
  const { results } = await db()
    .prepare(
      `SELECT ${COLS}, (SELECT COUNT(*) FROM topic_plan_days d WHERE d.plan_id = p.id AND d.day <= p.days AND LENGTH(TRIM(d.body)) > 0) AS written,
              (SELECT COUNT(DISTINCT u.user_id) FROM user_topic_plans u WHERE u.plan_id = p.id AND u.user_id != p.author_id) AS started,
              (SELECT COUNT(DISTINCT u.user_id) FROM user_topic_plans u WHERE u.plan_id = p.id AND u.user_id != p.author_id AND u.created_at > datetime('now', '-7 days')) AS started_week
       FROM topic_plans p WHERE p.author_id = ? ORDER BY p.updated_at DESC`,
    )
    .bind(user.id)
    .all<Plan & { written: number; started: number; started_week: number }>()
  return results.map((p) => ({ ...publicPlan(p), status: p.status, note: p.review_note, written: p.written, started: p.started, startedWeek: p.started_week }))
})

export const createTopicPlan = createServerFn({ method: 'POST' }).handler(async () => {
  const user = await requireUser()
  const drafts = await db().prepare(`SELECT COUNT(*) AS n FROM topic_plans WHERE author_id = ? AND status = 'draft'`).bind(user.id).first<{ n: number }>()
  if ((drafts?.n ?? 0) >= 20) throw new Error('You have 20 drafts already. Finish or delete one first.')
  const id = newId()
  await db().prepare(`INSERT INTO topic_plans (id, author_id, author_name, days) VALUES (?, ?, ?, 7)`).bind(id, user.id, user.name).run()
  return { id }
})

/** The whole plan, every day, for editing */
export const getTopicDraft = createServerFn({ method: 'GET' })
  .validator((id: string) => clip(id, 40))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const p = await myPlan(data, user)
    const days = await db().prepare('SELECT day, title, scripture, body, prayer, reflect, step FROM topic_plan_days WHERE plan_id = ? ORDER BY day').bind(data).all<Day>()
    return { plan: p, days: days.results }
  })

/** Save the plan's details. Approved plans go back for review when changed. */
export const saveTopicPlan = createServerFn({ method: 'POST' })
  .validator((d: { id: string; title: string; topic: string; summary: string; authorName: string; authorBio?: string; days: number }) => ({
    id: clip(d?.id, 40),
    title: clip(d?.title, 120),
    topic: (TOPICS as readonly string[]).includes(String(d?.topic)) ? String(d.topic) : '',
    summary: clip(d?.summary, 1200),
    authorName: clip(d?.authorName, 100),
    authorBio: clip(d?.authorBio, 600),
    days: Math.max(1, Math.min(MAX_DAYS, Math.floor(Number(d?.days) || 7))),
  }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const p = await myPlan(data.id, user)
    const back = p.status === 'approved' || p.status === 'submitted'
    await db()
      .prepare(
        `UPDATE topic_plans SET title = ?, topic = ?, summary = ?, author_name = ?, author_bio = ?, days = ?, updated_at = datetime('now')
         ${back && user.role !== 'admin' ? ", status = 'draft'" : ''} WHERE id = ?`,
      )
      .bind(data.title, data.topic, data.summary, data.authorName || user.name, data.authorBio, data.days, data.id)
      .run()
    return { ok: true, backToDraft: back && user.role !== 'admin' }
  })

export const saveTopicDay = createServerFn({ method: 'POST' })
  .validator((d: { id: string; day: number; title: string; scripture?: string; body: string; prayer?: string; reflect?: string; step?: string }) => ({
    id: clip(d?.id, 40),
    day: Math.max(1, Math.min(MAX_DAYS, Math.floor(Number(d?.day) || 1))),
    title: clip(d?.title, 140),
    scripture: clip(d?.scripture, 300),
    body: clip(d?.body, 200_000),
    prayer: clip(d?.prayer, 20_000),
    reflect: clip(d?.reflect, 2000),
    step: clip(d?.step, 1000),
  }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const p = await myPlan(data.id, user)
    await db().prepare(UPSERT_DAY).bind(data.id, data.day, data.title, data.scripture, data.body, data.prayer, data.reflect, data.step).run()
    const back = (p.status === 'approved' || p.status === 'submitted') && user.role !== 'admin'
    await db().prepare(`UPDATE topic_plans SET updated_at = datetime('now')${back ? ", status = 'draft'" : ''} WHERE id = ?`).bind(data.id).run()
    return { ok: true, backToDraft: back }
  })

const UPSERT_DAY = `INSERT INTO topic_plan_days (plan_id, day, title, scripture, body, prayer, reflect, step) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(plan_id, day) DO UPDATE SET title = excluded.title, scripture = excluded.scripture, body = excluded.body, prayer = excluded.prayer,
    reflect = excluded.reflect, step = excluded.step`

type ImportDay = { title?: string; scripture?: string; body?: string; prayer?: string; reflect?: string; step?: string }

/** Import a whole plan written in a document: replaces the days (and sets how many there are). */
export const importTopicDays = createServerFn({ method: 'POST' })
  .validator((d: { id: string; days: ImportDay[]; summary?: string }) => {
    const days = Array.isArray(d?.days) ? d.days.slice(0, MAX_DAYS) : []
    if (!days.length) throw new Error('No days found to import.')
    return {
      id: clip(d?.id, 40),
      summary: clip(d?.summary, 1200),
      days: days.map((x) => ({
        title: clip(x?.title, 140),
        scripture: clip(x?.scripture, 300),
        body: clip(x?.body, 200_000),
        prayer: clip(x?.prayer, 20_000),
        reflect: clip(x?.reflect, 2000),
        step: clip(x?.step, 1000),
      })),
    }
  })
  .handler(async ({ data }) => {
    const user = await requireUser()
    const p = await myPlan(data.id, user)
    const back = (p.status === 'approved' || p.status === 'submitted') && user.role !== 'admin'
    const stmts = data.days.map((x, i) => db().prepare(UPSERT_DAY).bind(data.id, i + 1, x.title, x.scripture, x.body, x.prayer, x.reflect, x.step))
    stmts.push(db().prepare('DELETE FROM topic_plan_days WHERE plan_id = ? AND day > ?').bind(data.id, data.days.length))
    stmts.push(
      db()
        .prepare(`UPDATE topic_plans SET days = ?, summary = CASE WHEN ? != '' THEN ? ELSE summary END, updated_at = datetime('now')${back ? ", status = 'draft'" : ''} WHERE id = ?`)
        .bind(data.days.length, data.summary, data.summary, data.id),
    )
    await db().batch(stmts)
    return { ok: true, days: data.days.length, backToDraft: back }
  })

/** "Split it for me": for a document without "Day 1, Day 2…" headings, the AI says where each day starts.
 *  It only sees the start of each paragraph and returns paragraph numbers, so the writer's words are never changed. */
export const aiSplitPlan = createServerFn({ method: 'POST' })
  .validator((d: { paragraphs: string[]; days: number }) => ({
    paragraphs: (Array.isArray(d?.paragraphs) ? d.paragraphs : []).slice(0, 1500).map((x) => String(x ?? '').slice(0, 220)),
    days: Math.max(1, Math.min(MAX_DAYS, Math.floor(Number(d?.days) || 7))),
  }))
  .handler(async ({ data }) => {
    await requireUser()
    if (data.paragraphs.length < data.days) throw new Error(`There are only ${data.paragraphs.length} paragraphs, so it can’t make ${data.days} days. Choose fewer days.`)
    const list = data.paragraphs.map((p, i) => `[${i}] ${p.replace(/\s+/g, ' ')}`).join('\n')
    const system =
      'You divide a Christian devotional plan into days. You see each paragraph number with the start of its text. ' +
      `Choose exactly ${data.days} day starts, in order, where a new day's teaching naturally begins (a new theme, a heading, a new Scripture). ` +
      'Paragraph 0 must belong to day 1 unless it is clearly an introduction (then day 1 starts at the first real teaching). ' +
      'Give each day a short title (max 8 words) taken from or faithful to its text. ' +
      'Answer with JSON only, no other words: {"days":[{"start":0,"title":"..."}, ...]}'
    const out = await askCoach(system, [{ role: 'user', content: list }], 4000, 'other')
    if (!out) throw new Error('The AI helper isn’t available right now. Add “Day 1”, “Day 2”… to your document instead.')
    let parsed: { days?: { start?: number; title?: string }[] } = {}
    try {
      parsed = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
    } catch {
      throw new Error('The AI couldn’t split this one. Please add “Day 1”, “Day 2”… to your document and try again.')
    }
    const starts = (parsed.days ?? [])
      .map((x) => ({ start: Math.floor(Number(x?.start)), title: clip(x?.title, 140) }))
      .filter((x) => Number.isFinite(x.start) && x.start >= 0 && x.start < data.paragraphs.length)
      .sort((a, b) => a.start - b.start)
      .filter((x, i, a) => i === 0 || x.start !== a[i - 1].start)
    if (starts.length < 1) throw new Error('The AI couldn’t split this one. Please add “Day 1”, “Day 2”… to your document and try again.')
    return { starts }
  })

/** Send the plan for review: everything must be written first */
export const submitTopicPlan = createServerFn({ method: 'POST' })
  .validator((d: { id: string; rights: boolean }) => {
    if (!d?.rights) throw new Error('Please confirm this is your own writing (or you have the right to share it).')
    return { id: clip(d?.id, 40) }
  })
  .handler(async ({ data }) => {
    const user = await requireUser()
    const p = await myPlan(data.id, user)
    const missing: string[] = []
    if (p.title.length < 3) missing.push('a title')
    if (!p.topic) missing.push('a topic')
    if (p.summary.length < 30) missing.push('a short summary (a few sentences)')
    const days = await db().prepare('SELECT day, title, body FROM topic_plan_days WHERE plan_id = ? AND day <= ?').bind(data.id, p.days).all<{ day: number; title: string; body: string }>()
    const empty = Array.from({ length: p.days }, (_, i) => i + 1).filter((n) => {
      const d = days.results.find((x) => x.day === n)
      return !d || d.title.trim().length < 2 || d.body.trim().length < 40
    })
    if (empty.length) missing.push(`a title and text for day ${empty.slice(0, 5).join(', ')}${empty.length > 5 ? ` and ${empty.length - 5} more` : ''}`)
    if (missing.length) throw new Error(`Before sending, please add ${missing.join('; ')}.`)
    await db().prepare(`UPDATE topic_plans SET status = 'submitted', review_note = NULL, submitted_at = datetime('now') WHERE id = ?`).bind(data.id).run()
    await adminAlert({ cat: 'review', title: `New topic plan to review: ${p.title}`, body: `${p.days}-day plan on ${p.topic} by ${p.author_name || user.name}.`, url: '/admin/topics', actorId: user.id })
    return { ok: true }
  })

export const deleteTopicPlan = createServerFn({ method: 'POST' })
  .validator((id: string) => clip(id, 40))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const p = await myPlan(data, user)
    const readers = await db().prepare(`SELECT COUNT(*) AS n FROM user_topic_plans WHERE plan_id = ? AND status = 'active'`).bind(data).first<{ n: number }>()
    if ((readers?.n ?? 0) > 0 && user.role !== 'admin') throw new Error('People are reading this plan right now, so it can’t be deleted. You can edit it instead.')
    await db().prepare('DELETE FROM topic_plans WHERE id = ?').bind(data).run()
    if (p.cover_key) await env().MEDIA.delete(p.cover_key).catch(() => {})
    return { ok: true }
  })

// ---------------- Admin: review ----------------

export const adminTopicPlans = createServerFn({ method: 'GET' }).handler(async () => {
  await requireAdmin()
  const { results } = await db()
    .prepare(
      `SELECT ${COLS}, u.name AS owner_name FROM topic_plans p JOIN users u ON u.id = p.author_id
       WHERE p.status IN ('submitted', 'approved', 'declined') ORDER BY p.status = 'submitted' DESC, p.submitted_at DESC LIMIT 300`,
    )
    .all<Plan & { owner_name: string }>()
  return results
})

export const reviewTopicPlan = createServerFn({ method: 'POST' })
  .validator((d: { id: string; approve: boolean; note?: string }) => ({ id: clip(d?.id, 40), approve: !!d?.approve, note: clip(d?.note, 600) || null }))
  .handler(async ({ data }) => {
    const admin = await requireAdmin()
    const p = await getPlanRow(data.id)
    if (!data.approve && !data.note) throw new Error('Tell the writer why, so they can fix it.')
    await db()
      .prepare(`UPDATE topic_plans SET status = ?, review_note = ?, approved_at = CASE WHEN ? THEN datetime('now') ELSE approved_at END WHERE id = ?`)
      .bind(data.approve ? 'approved' : 'declined', data.note, data.approve ? 1 : 0, data.id)
      .run()
    await audit(admin, data.approve ? 'topic.approve' : 'topic.decline', data.id, p.title)
    if (data.approve) await announceNew({ kind: 'plan', id: p.id, title: p.title, url: `/app/topics/${p.id}` })
    await notify(
      { userIds: [p.author_id] },
      data.approve
        ? { kind: 'plan', title: `Your plan “${p.title}” is live 🎉`, body: 'Everyone on TheRenewGym can now read it.', url: `/app/topics/${p.id}` }
        : { kind: 'plan', title: `“${p.title}” needs a few changes`, body: data.note ?? '', url: `/app/topics/write/${p.id}` },
    )
    return { ok: true }
  })

// ---------------- The writer's view: who's reading my plan (numbers only, never names) ----------------

const MILESTONES = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000]
const startedCount = async (planId: string, authorId: string) =>
  (await db().prepare('SELECT COUNT(DISTINCT user_id) AS n FROM user_topic_plans WHERE plan_id = ? AND user_id != ?').bind(planId, authorId).first<{ n: number }>())?.n ?? 0

/** Tell the writer when their plan reaches 1, 5, 10, 25… readers (only when a new person starts, so once each) */
async function readerMilestone(p: Plan, starterId: string) {
  try {
    const before = await db().prepare('SELECT COUNT(*) AS n FROM user_topic_plans WHERE plan_id = ? AND user_id = ?').bind(p.id, starterId).first<{ n: number }>()
    if ((before?.n ?? 0) > 1) return // they had started it before: not a new reader
    const n = await startedCount(p.id, p.author_id)
    if (n > 10 && !MILESTONES.includes(n)) return
    await notify(
      { userIds: [p.author_id] },
      {
        kind: 'plan',
        title: n === 1 ? `🎉 Someone started your plan “${p.title}”` : n <= 10 ? `📝 Another reader for “${p.title}”` : `🎉 ${n.toLocaleString('en-NG')} people have started “${p.title}”`,
        body: n === 1 ? 'Your first reader. Pray for them as they read.' : n <= 10 ? `${n} people have started it so far.` : 'See how far they’ve got, day by day.',
        url: `/app/topics/write/${p.id}`,
        tag: `plan-readers-${p.id}`,
      },
    )
  } catch {}
}

/** The writer (or an admin): how many people started, are reading, finished; and how many finished each day */
export const myPlanReaders = createServerFn({ method: 'GET' })
  .validator((id: string) => clip(id, 40))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const p = await myPlan(data, user)
    const t = await db()
      .prepare(
        `SELECT COUNT(DISTINCT user_id) AS started,
                COUNT(DISTINCT CASE WHEN status = 'active' THEN user_id END) AS reading,
                COUNT(DISTINCT CASE WHEN status = 'completed' THEN user_id END) AS finished,
                COUNT(DISTINCT CASE WHEN created_at > datetime('now', '-7 days') THEN user_id END) AS week,
                COUNT(DISTINCT CASE WHEN circle_id IS NOT NULL THEN user_id END) AS together
         FROM user_topic_plans WHERE plan_id = ? AND user_id != ?`,
      )
      .bind(p.id, p.author_id)
      .first<{ started: number; reading: number; finished: number; week: number; together: number }>()
    const { results } = await db()
      .prepare(
        `SELECT d.day, COUNT(DISTINCT u.user_id) AS n FROM topic_days_done d JOIN user_topic_plans u ON u.id = d.user_plan_id
         WHERE u.plan_id = ? AND u.user_id != ? AND d.day <= ? GROUP BY d.day ORDER BY d.day`,
      )
      .bind(p.id, p.author_id, p.days)
      .all<{ day: number; n: number }>()
    const perDay = Array.from({ length: p.days }, (_, i) => results.find((r) => r.day === i + 1)?.n ?? 0)
    // Starts per week, the last 8 weeks (oldest first)
    const { results: weeks } = await db()
      .prepare(
        `SELECT CAST((julianday('now') - julianday(first)) / 7 AS INTEGER) AS ago, COUNT(*) AS n
         FROM (SELECT user_id, MIN(created_at) AS first FROM user_topic_plans WHERE plan_id = ? AND user_id != ? GROUP BY user_id)
         WHERE first > datetime('now', '-56 days') GROUP BY ago`,
      )
      .bind(p.id, p.author_id)
      .all<{ ago: number; n: number }>()
    const byWeek = Array.from({ length: 8 }, (_, i) => weeks.find((w) => w.ago === 7 - i)?.n ?? 0)
    // shared reflections everyone reading on their own can see (circles stay private to the circle)
    const refl = await db()
      .prepare(`SELECT day, COUNT(*) AS n FROM read_comments WHERE kind = 'topic' AND target_id = ? AND circle_id IS NULL AND is_private = 0 AND is_hidden = 0 AND parent_id IS NULL AND user_id != ? GROUP BY day`)
      .bind(p.id, p.author_id)
      .all<{ day: number; n: number }>()
    const reflections = refl.results.reduce((a, r) => a + r.n, 0)
    const reflectDays = refl.results.sort((a, b) => b.n - a.n).slice(0, 3).map((r) => r.day)
    return { started: t?.started ?? 0, reading: t?.reading ?? 0, finished: t?.finished ?? 0, week: t?.week ?? 0, together: t?.together ?? 0, perDay, byWeek, days: p.days, live: p.status === 'approved', reflections, reflectDays }
  })

/** The public page for a shared plan link (/plan/<id>): what WhatsApp, Facebook and others show as the preview, and
 *  what someone without the app sees. Only live (approved) plans; anything else returns null so nothing leaks. */
export const sharedPlan = createServerFn({ method: 'GET' })
  .validator((id: string) => String(id ?? '').slice(0, 60))
  .handler(async ({ data }) => {
    const p = await db().prepare(`SELECT ${COLS} FROM topic_plans p WHERE p.id = ?`).bind(data).first<Plan>()
    if (!p || p.status !== 'approved') return null
    const site = (env().APP_URL || 'https://therenewgym.org').replace(/\/$/, '')
    const [days, size, readers] = await Promise.all([
      db().prepare('SELECT day, title FROM topic_plan_days WHERE plan_id = ? AND day <= ? ORDER BY day').bind(p.id, p.days).all<{ day: number; title: string }>(),
      p.cover_key ? mediaImageSize(p.cover_key) : Promise.resolve(null),
      db().prepare('SELECT COUNT(DISTINCT user_id) AS n FROM user_topic_plans WHERE plan_id = ? AND user_id != ?').bind(p.id, p.author_id).first<{ n: number }>(),
    ])
    return {
      id: p.id,
      title: p.title,
      topic: p.topic,
      summary: p.summary,
      author: p.author_name,
      authorBio: p.author_bio,
      days: p.days,
      dayTitles: days.results.map((d) => d.title).filter(Boolean),
      readers: readers?.n ?? 0,
      coverKey: p.cover_key,
      cover: p.cover_key ? `${site}/media/${p.cover_key}` : `${site}/brand/share.jpg`,
      coverW: p.cover_key ? (size?.w ?? null) : 1200,
      coverH: p.cover_key ? (size?.h ?? null) : 630,
      url: `${site}/plan/${p.id}`,
    }
  })
