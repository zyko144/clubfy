import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { wrap, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireClubRole } from '../middleware/auth.js';
import { notifySafe, usersForMembers, fmtWhen } from '../lib/notify.js';

const eventName = (e) => (e.type === 'match' && e.opponent ? `Match vs ${e.opponent}` : e.title || DEFAULT_TITLE[e.type]);
async function convokedUsers(eventId) {
  const { rows } = await query('SELECT member_id FROM attendances WHERE event_id = $1', [eventId]);
  return usersForMembers(rows.map((r) => r.member_id));
}

const router = Router({ mergeParams: true });
router.use(requireAuth);

const TYPES = ['training', 'match', 'event'];
const DEFAULT_TITLE = { training: 'Entraînement', match: 'Match', event: 'Événement' };
const iso = z.string().datetime({ offset: true, message: 'Date invalide' });
const optText = (max) => z.string().trim().max(max).optional().or(z.literal('')).transform((v) => v || null);

const eventSchema = z.object({
  type: z.enum(TYPES),
  title: optText(80),
  team_id: z.number().int().nullable().optional(),
  starts_at: iso,
  ends_at: iso.nullable().optional(),
  meet_at: iso.nullable().optional(),
  location: optText(160),
  opponent: optText(80),
  notes: optText(1000),
  repeat_weeks: z.number().int().min(0).max(40).optional()   // nb de semaines supplémentaires
}).refine((d) => !d.ends_at || new Date(d.ends_at) > new Date(d.starts_at), { message: 'La fin doit être après le début' });

// IDs des fiches (membres) liées au compte : lui-même + ses enfants
async function myMemberIds(clubId, userId) {
  const { rows } = await query(
    `SELECT m.id FROM members m
      WHERE m.club_id = $1 AND NOT m.archived
        AND (m.user_id = $2 OR EXISTS (SELECT 1 FROM guardians g WHERE g.member_id = m.id AND g.user_id = $2))`,
    [clubId, userId]
  );
  return rows.map((r) => r.id);
}

async function assertTeam(clubId, teamId) {
  if (!teamId) return;
  const r = await query('SELECT 1 FROM teams WHERE id = $1 AND club_id = $2', [teamId, clubId]);
  if (!r.rowCount) throw new HttpError(400, 'Équipe invalide');
}

// Convoque les joueurs de l'équipe (statut "en attente")
async function convoke(c, eventId, teamId) {
  if (!teamId) return;
  await c.query(
    `INSERT INTO attendances (event_id, member_id)
     SELECT $1, tm.member_id FROM team_members tm JOIN members m ON m.id = tm.member_id
      WHERE tm.team_id = $2 AND tm.role = 'player' AND NOT m.archived
     ON CONFLICT DO NOTHING`,
    [eventId, teamId]
  );
}

const EVENT_COLS = `e.id, e.type, e.title, e.team_id, e.starts_at, e.ends_at, e.meet_at, e.location, e.opponent, e.notes,
  t.name AS team_name, t.color AS team_color,
  count(a.member_id)::int AS convoked,
  count(a.member_id) FILTER (WHERE a.status = 'present')::int AS present,
  count(a.member_id) FILTER (WHERE a.status = 'absent')::int AS absent,
  count(a.member_id) FILTER (WHERE a.status = 'maybe')::int AS maybe,
  count(a.member_id) FILTER (WHERE a.status = 'pending')::int AS pending`;

// Liste : bureau/coach voient tout, un membre voit les événements du club + ceux des équipes de ses fiches
router.get('/', requireClubRole('member'), wrap(async (req, res) => {
  const from = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 3 * 3600_000);
  const to = req.query.to ? new Date(String(req.query.to)) : new Date(from.getTime() + 60 * 86400_000);
  if (isNaN(from) || isNaN(to)) throw new HttpError(400, 'Période invalide');
  const teamId = Number(req.query.team) || null;
  const limit = Math.min(Number(req.query.limit) || 200, 500);

  const mine = req.clubRole === 'member' ? await myMemberIds(req.clubId, req.userId) : null;

  const { rows } = await query(
    `SELECT ${EVENT_COLS}
       FROM events e
       LEFT JOIN teams t ON t.id = e.team_id
       LEFT JOIN attendances a ON a.event_id = e.id
      WHERE e.club_id = $1 AND e.starts_at >= $2 AND e.starts_at < $3
        AND ($4::int IS NULL OR e.team_id = $4)
        AND ($5::int[] IS NULL OR e.team_id IS NULL
             OR e.team_id IN (SELECT team_id FROM team_members WHERE member_id = ANY($5::int[])))
      GROUP BY e.id, t.id
      ORDER BY e.starts_at
      LIMIT $6`,
    [req.clubId, from, to, teamId, mine, limit]
  );

  // Réponses des fiches de l'utilisateur (pour répondre directement depuis la liste)
  let my = {};
  if (mine?.length && rows.length) {
    const { rows: att } = await query(
      `SELECT a.event_id, a.member_id, a.status, m.first_name
         FROM attendances a JOIN members m ON m.id = a.member_id
        WHERE a.event_id = ANY($1::int[]) AND a.member_id = ANY($2::int[])
        ORDER BY m.first_name`,
      [rows.map((r) => r.id), mine]
    );
    for (const a of att) (my[a.event_id] ||= []).push({ member_id: a.member_id, first_name: a.first_name, status: a.status });
  }

  res.json({ events: rows.map((e) => ({ ...e, my: my[e.id] ?? [] })) });
}));

router.post('/', requireClubRole('coach'), wrap(async (req, res) => {
  const d = parse(eventSchema, req.body);
  await assertTeam(req.clubId, d.team_id);
  const weeks = d.repeat_weeks ?? 0;
  const WEEK = 7 * 86400_000;
  const shift = (v, i) => (v ? new Date(new Date(v).getTime() + i * WEEK) : null);

  const created = await tx(async (c) => {
    const ids = [];
    for (let i = 0; i <= weeks; i++) {
      const { rows: [e] } = await c.query(
        `INSERT INTO events (club_id, team_id, type, title, starts_at, ends_at, meet_at, location, opponent, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [req.clubId, d.team_id ?? null, d.type, d.title || DEFAULT_TITLE[d.type],
          shift(d.starts_at, i), shift(d.ends_at, i), shift(d.meet_at, i), d.location, d.type === 'match' ? d.opponent : null, d.notes]
      );
      await convoke(c, e.id, d.team_id);
      ids.push(e.id);
    }
    return ids;
  });

  if (d.team_id) {
    const users = await convokedUsers(created[0]);
    const name = eventName({ ...d, title: d.title || DEFAULT_TITLE[d.type] });
    notifySafe(users, {
      clubId: req.clubId, type: 'event_new', excludeUserId: req.userId,
      title: created.length > 1 ? `📅 ${created.length} nouvelles séances : ${name}` : `📅 Convocation : ${name}`,
      body: `${created.length > 1 ? 'À partir du ' : ''}${fmtWhen(d.starts_at)}${d.location ? ` · ${d.location}` : ''}. Réponds présent ou absent.`,
      url: `/c/${req.clubId}/planning/${created[0]}`
    });
  }
  res.status(201).json({ ids: created, count: created.length });
}));

router.get('/:eventId', requireClubRole('member'), wrap(async (req, res) => {
  const { rows: [e] } = await query(
    `SELECT ${EVENT_COLS} FROM events e
       LEFT JOIN teams t ON t.id = e.team_id
       LEFT JOIN attendances a ON a.event_id = e.id
      WHERE e.id = $1 AND e.club_id = $2 GROUP BY e.id, t.id`,
    [req.params.eventId, req.clubId]
  );
  if (!e) throw new HttpError(404, 'Événement introuvable');

  const staff = req.clubRole !== 'member';
  const mine = staff ? null : await myMemberIds(req.clubId, req.userId);
  if (!staff && e.team_id) {
    const ok = await query('SELECT 1 FROM team_members WHERE team_id = $1 AND member_id = ANY($2::int[])', [e.team_id, mine]);
    if (!ok.rowCount) throw new HttpError(404, 'Événement introuvable');
  }

  const { rows: attendances } = await query(
    `SELECT a.member_id, a.status, a.responded_at, m.first_name, m.last_name,
            u.first_name AS responder_first_name
       FROM attendances a JOIN members m ON m.id = a.member_id
       LEFT JOIN users u ON u.id = a.responded_by
      WHERE a.event_id = $1 AND ($2::int[] IS NULL OR a.member_id = ANY($2::int[]))
      ORDER BY CASE a.status WHEN 'present' THEN 1 WHEN 'maybe' THEN 2 WHEN 'pending' THEN 3 ELSE 4 END, m.last_name`,
    [e.id, mine]
  );
  res.json({ event: e, attendances, can_manage: staff });
}));

router.patch('/:eventId', requireClubRole('coach'), wrap(async (req, res) => {
  const d = parse(eventSchema.innerType().partial().omit({ repeat_weeks: true }), req.body);
  if ('team_id' in d) await assertTeam(req.clubId, d.team_id);
  const fields = ['type', 'title', 'team_id', 'starts_at', 'ends_at', 'meet_at', 'location', 'opponent', 'notes'].filter((k) => k in d);
  if (!fields.length) throw new HttpError(400, 'Rien à modifier');

  const { rows: [before] } = await query('SELECT starts_at, location FROM events WHERE id = $1 AND club_id = $2', [req.params.eventId, req.clubId]);
  await tx(async (c) => {
    const set = fields.map((k, i) => `${k} = $${i + 3}`).join(', ');
    const r = await c.query(`UPDATE events SET ${set} WHERE id = $1 AND club_id = $2 RETURNING team_id`,
      [req.params.eventId, req.clubId, ...fields.map((k) => d[k] ?? null)]);
    if (!r.rowCount) throw new HttpError(404, 'Événement introuvable');
    if ('team_id' in d) await convoke(c, Number(req.params.eventId), r.rows[0].team_id);
  });

  const moved = before && ((d.starts_at && new Date(d.starts_at).getTime() !== new Date(before.starts_at).getTime()) || ('location' in d && d.location !== before.location));
  if (moved) {
    const { rows: [e] } = await query('SELECT * FROM events WHERE id = $1', [req.params.eventId]);
    if (new Date(e.starts_at) > new Date()) {
      notifySafe(await convokedUsers(e.id), {
        clubId: req.clubId, type: 'event_changed', excludeUserId: req.userId,
        title: `✏️ Changement : ${eventName(e)}`, body: `${fmtWhen(e.starts_at)}${e.location ? ` · ${e.location}` : ''}`,
        url: `/c/${req.clubId}/planning/${e.id}`
      });
      await query('UPDATE events SET reminder_sent_at = NULL WHERE id = $1', [e.id]);
    }
  }
  res.json({ ok: true });
}));

router.delete('/:eventId', requireClubRole('coach'), wrap(async (req, res) => {
  const { rows: [e] } = await query('SELECT * FROM events WHERE id = $1 AND club_id = $2', [req.params.eventId, req.clubId]);
  if (!e) throw new HttpError(404, 'Événement introuvable');
  const users = new Date(e.starts_at) > new Date() ? await convokedUsers(e.id) : [];
  await query('DELETE FROM events WHERE id = $1', [e.id]);
  notifySafe(users, {
    clubId: req.clubId, type: 'event_cancelled', excludeUserId: req.userId,
    title: `❌ Annulé : ${eventName(e)}`, body: fmtWhen(e.starts_at), url: `/c/${req.clubId}/planning`
  });
  res.json({ ok: true });
}));

// Réponse présent / absent : staff pour tout le monde, membre/parent pour ses fiches
router.put('/:eventId/attendance/:memberId', requireClubRole('member'), wrap(async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['present', 'absent', 'maybe', 'pending']) }), req.body);
  const eventId = Number(req.params.eventId);
  const memberId = Number(req.params.memberId);

  const { rows: [e] } = await query('SELECT id, starts_at FROM events WHERE id = $1 AND club_id = $2', [eventId, req.clubId]);
  if (!e) throw new HttpError(404, 'Événement introuvable');

  if (req.clubRole === 'member') {
    const mine = await myMemberIds(req.clubId, req.userId);
    if (!mine.includes(memberId)) throw new HttpError(403, 'Tu ne peux répondre que pour toi ou tes enfants');
    if (new Date(e.starts_at) < new Date()) throw new HttpError(400, 'Événement déjà commencé');
  }

  const r = await query(
    `UPDATE attendances SET status = $3, responded_by = $4, responded_at = now()
      WHERE event_id = $1 AND member_id = $2`,
    [eventId, memberId, status, req.userId]
  );
  if (!r.rowCount) {
    // Pas convoqué : seul le staff peut ajouter quelqu'un
    if (req.clubRole === 'member') throw new HttpError(404, 'Non convoqué à cet événement');
    const m = await query('SELECT 1 FROM members WHERE id = $1 AND club_id = $2 AND NOT archived', [memberId, req.clubId]);
    if (!m.rowCount) throw new HttpError(404, 'Membre introuvable');
    await query(
      `INSERT INTO attendances (event_id, member_id, status, responded_by, responded_at) VALUES ($1,$2,$3,$4, now())`,
      [eventId, memberId, status, req.userId]
    );
  }
  res.json({ ok: true, status });
}));

export default router;
