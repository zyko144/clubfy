import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { wrap, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireClubRole } from '../middleware/auth.js';
import { isPushReady, notify, notifySafe, usersForTeam, usersForClub } from '../lib/notify.js';

// ===== Notifications du compte + abonnements push =====
export const notificationRoutes = Router();
notificationRoutes.use(requireAuth);

notificationRoutes.get('/notifications', wrap(async (req, res) => {
  const { rows } = await query(
    `SELECT n.id, n.type, n.title, n.body, n.url, n.read_at, n.created_at, c.name AS club_name, c.color AS club_color
       FROM notifications n LEFT JOIN clubs c ON c.id = n.club_id
      WHERE n.user_id = $1 ORDER BY n.created_at DESC LIMIT 60`, [req.userId]);
  const { rows: [u] } = await query('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.userId]);
  res.json({ notifications: rows, unread: u.n });
}));

notificationRoutes.get('/notifications/unread', wrap(async (req, res) => {
  const { rows: [u] } = await query('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.userId]);
  res.json({ unread: u.n });
}));

notificationRoutes.post('/notifications/read', wrap(async (req, res) => {
  const d = parse(z.object({ ids: z.array(z.number().int()).max(200).optional() }), req.body);
  if (d.ids?.length) {
    await query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::int[]) AND read_at IS NULL', [req.userId, d.ids]);
  } else {
    await query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.userId]);
  }
  res.json({ ok: true });
}));

notificationRoutes.get('/push/key', (_req, res) => {
  res.json({ enabled: isPushReady(), key: process.env.VAPID_PUBLIC_KEY || null });
});

const subSchema = z.object({
  endpoint: z.string().url().max(1000).refine((u) => u.startsWith('https://'), 'Abonnement invalide'),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) })
});

notificationRoutes.post('/push/subscribe', wrap(async (req, res) => {
  if (!isPushReady()) throw new HttpError(503, 'Notifications push non configurées sur le serveur');
  const d = parse(subSchema, req.body);
  await query(
    `INSERT INTO push_subscriptions (user_id, endpoint, keys, user_agent) VALUES ($1,$2,$3,$4)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, keys = EXCLUDED.keys, user_agent = EXCLUDED.user_agent`,
    [req.userId, d.endpoint, d.keys, String(req.headers['user-agent'] ?? '').slice(0, 200)]);
  res.status(201).json({ ok: true });
}));

notificationRoutes.post('/push/unsubscribe', wrap(async (req, res) => {
  const { endpoint } = parse(z.object({ endpoint: z.string().max(1000) }), req.body);
  await query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [endpoint, req.userId]);
  res.json({ ok: true });
}));

notificationRoutes.post('/push/test', wrap(async (req, res) => {
  const n = await notify([req.userId], { type: 'test', title: 'Notifications activées ✅', body: 'Tu recevras ici les convocations et les infos du club.', url: '/' });
  res.json({ ok: true, sent: n });
}));

// ===== Annonces du club =====
export const announcementRoutes = Router({ mergeParams: true });
announcementRoutes.use(requireAuth);

const annSchema = z.object({
  title: z.string().trim().min(2, 'Titre requis').max(120),
  body: z.string().trim().min(1, 'Message requis').max(4000),
  team_id: z.number().int().nullable().optional(),
  pinned: z.boolean().optional()
});

announcementRoutes.get('/', requireClubRole('member'), wrap(async (req, res) => {
  const staff = req.clubRole !== 'member';
  const limit = Math.min(Number(req.query.limit) || 50, 100);
  const { rows } = await query(
    `SELECT a.id, a.title, a.body, a.pinned, a.created_at, a.team_id, t.name AS team_name, t.color AS team_color,
            u.first_name AS author_first_name, u.last_name AS author_last_name, r.title AS author_title
       FROM announcements a
       LEFT JOIN teams t ON t.id = a.team_id
       LEFT JOIN users u ON u.id = a.author_id
       LEFT JOIN club_roles r ON r.club_id = a.club_id AND r.user_id = a.author_id
      WHERE a.club_id = $1
        AND ($2 OR a.team_id IS NULL OR a.team_id IN (
              SELECT tm.team_id FROM team_members tm JOIN members m ON m.id = tm.member_id
               WHERE m.user_id = $3 OR EXISTS (SELECT 1 FROM guardians g WHERE g.member_id = m.id AND g.user_id = $3)))
      ORDER BY a.pinned DESC, a.created_at DESC
      LIMIT $4`, [req.clubId, staff, req.userId, limit]);
  res.json({ announcements: rows });
}));

announcementRoutes.post('/', requireClubRole('coach'), wrap(async (req, res) => {
  const d = parse(annSchema, req.body);
  if (d.team_id) {
    const t = await query('SELECT 1 FROM teams WHERE id = $1 AND club_id = $2', [d.team_id, req.clubId]);
    if (!t.rowCount) throw new HttpError(400, 'Équipe invalide');
  }
  const { rows: [a] } = await query(
    `INSERT INTO announcements (club_id, team_id, author_id, title, body, pinned) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [req.clubId, d.team_id ?? null, req.userId, d.title, d.body, Boolean(d.pinned)]);

  const recipients = d.team_id ? await usersForTeam(d.team_id) : await usersForClub(req.clubId);
  notifySafe(recipients, {
    clubId: req.clubId, type: 'announcement', title: `📣 ${d.title}`, body: d.body.slice(0, 140),
    url: `/c/${req.clubId}/news`, excludeUserId: req.userId
  });
  res.status(201).json({ id: a.id, notified: recipients.filter((u) => u !== req.userId).length });
}));

announcementRoutes.patch('/:id', requireClubRole('coach'), wrap(async (req, res) => {
  const { pinned } = parse(z.object({ pinned: z.boolean() }), req.body);
  const r = await query('UPDATE announcements SET pinned = $3 WHERE id = $1 AND club_id = $2', [req.params.id, req.clubId, pinned]);
  if (!r.rowCount) throw new HttpError(404, 'Annonce introuvable');
  res.json({ ok: true });
}));

announcementRoutes.delete('/:id', requireClubRole('coach'), wrap(async (req, res) => {
  const r = await query(
    `DELETE FROM announcements WHERE id = $1 AND club_id = $2 AND ($3 OR author_id = $4)`,
    [req.params.id, req.clubId, req.clubRole === 'admin', req.userId]);
  if (!r.rowCount) throw new HttpError(404, 'Annonce introuvable');
  res.json({ ok: true });
}));
