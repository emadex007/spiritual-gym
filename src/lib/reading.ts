// Reading together (circles) and talking about a day's reading: shared by topic plans and books. Server-only.
import { db } from '~/lib/env'

export function inviteCode() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from(crypto.getRandomValues(new Uint8Array(7)), (b) => a[b % a.length]).join('')
}

export async function circleInfo(circleId: string, userId: string) {
  const c = await db().prepare('SELECT id, name, invite_code, created_by FROM read_circles WHERE id = ?').bind(circleId).first<{ id: string; name: string; invite_code: string; created_by: string }>()
  if (!c) return null
  const members = await db()
    .prepare(
      `SELECT x.*, EXISTS (SELECT 1 FROM friends f WHERE f.user_id = ?3 AND f.friend_id = x.id) AS friend,
              EXISTS (SELECT 1 FROM friend_requests r WHERE r.from_id = ?3 AND r.to_id = x.id) AS asked
       FROM (SELECT us.id, us.name, us.avatar_key, (SELECT COUNT(*) FROM topic_days_done d WHERE d.user_plan_id = u.id) AS done
             FROM user_topic_plans u JOIN users us ON us.id = u.user_id WHERE u.circle_id = ?1 AND u.status != 'stopped'
             UNION ALL
             SELECT us.id, us.name, us.avatar_key, ub.done FROM user_books ub JOIN users us ON us.id = ub.user_id WHERE ub.circle_id = ?2) x
       LIMIT 60`,
    )
    .bind(circleId, circleId, userId)
    .all<{ id: string; name: string; avatar_key: string | null; done: number; friend: number; asked: number }>()
  return {
    id: c.id,
    name: c.name,
    code: c.invite_code,
    mine: c.created_by === userId,
    members: members.results.map((m) => ({ id: m.id, name: m.name, avatar: m.avatar_key, done: m.done, me: m.id === userId, friend: !!m.friend, asked: !!m.asked })),
  }
}


export type Reflection = { id: string; body: string; at: string; mine: boolean; userId: string; name: string; avatar: string | null; private: boolean; amens: number; amened: boolean; replies: Reflection[] }

/** Reflections on a day (with their replies and Amens): my circle's, or everyone's when I read alone.
 *  "Just for me" reflections are only ever returned to the person who wrote them. */
export async function listComments(kind: 'topic' | 'book', targetId: string, day: number, circleId: string | null, userId: string): Promise<Reflection[]> {
  const { results } = await db()
    .prepare(
      `SELECT c.id, c.body, c.created_at, c.parent_id, c.is_private, u.id AS user_id, u.name, u.avatar_key,
              (SELECT COUNT(*) FROM read_comment_amens a WHERE a.comment_id = c.id) AS amens,
              EXISTS (SELECT 1 FROM read_comment_amens a WHERE a.comment_id = c.id AND a.user_id = ?5) AS amened
       FROM read_comments c JOIN users u ON u.id = c.user_id
       WHERE c.kind = ?1 AND c.target_id = ?2 AND c.day = ?3 AND c.is_hidden = 0
         AND ${circleId ? 'c.circle_id = ?4' : 'c.circle_id IS NULL AND ?4 IS NULL'}
         AND (c.is_private = 0 OR c.user_id = ?5)
         AND u.id NOT IN (SELECT blocked_id FROM user_blocks WHERE user_id = ?5)
       ORDER BY c.created_at ASC LIMIT 400`,
    )
    .bind(kind, targetId, day, circleId, userId)
    .all<{ id: string; body: string; created_at: string; parent_id: string | null; is_private: number; user_id: string; name: string; avatar_key: string | null; amens: number; amened: number }>()
  const make = (c: (typeof results)[number]): Reflection => ({
    id: c.id,
    body: c.body,
    at: c.created_at,
    mine: c.user_id === userId,
    userId: c.user_id,
    name: c.name,
    avatar: c.avatar_key,
    private: !!c.is_private,
    amens: c.amens,
    amened: !!c.amened,
    replies: [],
  })
  const top = results.filter((c) => !c.parent_id).map(make)
  const byId = new Map(top.map((t) => [t.id, t]))
  for (const c of results) if (c.parent_id) byId.get(c.parent_id)?.replies.push(make(c))
  // newest reflections first; replies stay in the order they were written
  return top.reverse()
}

