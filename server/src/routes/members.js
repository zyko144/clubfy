import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { wrap, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireClubRole } from '../middleware/auth.js';

const router = Router({ mergeParams: true });
router.use(requireAuth);

const opt = (s) => s.optional().or(z.literal('')).transform((v) => (v === '' ? null : v));

const memberSchema = z.object({
  first_name: z.string().trim().min(1, 'Prénom requis').max(60),
  last_name: z.string().trim().min(1, 'Nom requis').max(60),
  birth_date: opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide')),
  email: opt(z.string().trim().toLowerCase().email('E-mail invalide')),
  phone: opt(z.string().trim().max(30)),
  license_no: opt(z.string().trim().max(40)),
  team_ids: z.array(z.number().int()).max(20).optional()
});

// Convoque le membre aux événements à venir de ses équipes (et retire les convocations en attente des équipes quittées)
async function syncFutureAttendances(client, memberId) {
  await client.query(
    `INSERT INTO attendances (event_id, member_id)
     SELECT e.id, $1 FROM events e JOIN team_members tm ON tm.team_id = e.team_id AND tm.member_id = $1 AND tm.role = 'player'
      WHERE e.starts_at > now()
     ON CONFLICT DO NOTHING`, [memberId]);
  await client.query(
    `DELETE FROM attendances a USING events e
      WHERE a.event_id = e.id AND a.member_id = $1 AND a.status = 'pending' AND e.starts_at > now() AND e.team_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = e.team_id AND tm.member_id = $1)`, [memberId]);
}

async function assertTeams(client, clubId, teamIds) {
  if (!teamIds?.length) return;
  const { rows } = await client.query('SELECT id FROM teams WHERE club_id = $1 AND id = ANY($2::int[])', [clubId, teamIds]);
  if (rows.length !== new Set(teamIds).size) throw new HttpError(400, 'Équipe invalide');
}

// Liste (bureau + coachs)
router.get('/', requireClubRole('coach'), wrap(async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const teamId = Number(req.query.team) || null;
  const { rows } = await query(
    `SELECT m.id, m.first_name, m.last_name, m.birth_date, m.email, m.phone, m.license_no,
            (m.user_id IS NOT NULL) AS has_account,
            (SELECT count(*)::int FROM guardians g WHERE g.member_id = m.id) AS guardians,
            COALESCE(json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color, 'role', tm.role))
                     FILTER (WHERE t.id IS NOT NULL), '[]') AS teams
       FROM members m
       LEFT JOIN team_members tm ON tm.member_id = m.id
       LEFT JOIN teams t ON t.id = tm.team_id
      WHERE m.club_id = $1 AND NOT m.archived
        AND ($2 = '' OR (m.first_name || ' ' || m.last_name) ILIKE '%' || $2 || '%')
        AND ($3::int IS NULL OR EXISTS (SELECT 1 FROM team_members x WHERE x.member_id = m.id AND x.team_id = $3))
      GROUP BY m.id
      ORDER BY m.last_name, m.first_name`,
    [req.clubId, q, teamId]
  );
  res.json({ members: rows });
}));

router.post('/', requireClubRole('admin'), wrap(async (req, res) => {
  const d = parse(memberSchema, req.body);
  const member = await tx(async (c) => {
    await assertTeams(c, req.clubId, d.team_ids);
    const { rows: [m] } = await c.query(
      `INSERT INTO members (club_id, first_name, last_name, birth_date, email, phone, license_no)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.clubId, d.first_name, d.last_name, d.birth_date, d.email, d.phone, d.license_no]
    );
    for (const t of d.team_ids ?? []) {
      await c.query('INSERT INTO team_members (team_id, member_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [t, m.id]);
    }
    await syncFutureAttendances(c, m.id);
    return m;
  });
  res.status(201).json({ member });
}));

router.get('/:memberId', requireClubRole('member'), wrap(async (req, res) => {
  const id = Number(req.params.memberId);
  const { rows: [m] } = await query('SELECT * FROM members WHERE id = $1 AND club_id = $2 AND NOT archived', [id, req.clubId]);
  if (!m) throw new HttpError(404, 'Membre introuvable');

  // Un simple membre ne voit que sa fiche ou celles de ses enfants
  if (req.clubRole === 'member') {
    const own = m.user_id === req.userId ||
      (await query('SELECT 1 FROM guardians WHERE member_id = $1 AND user_id = $2', [id, req.userId])).rowCount > 0;
    if (!own) throw new HttpError(403, 'Accès refusé');
  }

  const [teams, guardians, invites, membership] = await Promise.all([
    query(`SELECT t.id, t.name, t.color, tm.role FROM team_members tm JOIN teams t ON t.id = tm.team_id WHERE tm.member_id = $1 ORDER BY t.name`, [id]),
    query(`SELECT u.id, u.first_name, u.last_name, u.email, g.relation FROM guardians g JOIN users u ON u.id = g.user_id WHERE g.member_id = $1`, [id]),
    req.clubRole === 'admin'
      ? query(`SELECT id, token, relation, expires_at FROM invitations WHERE member_id = $1 AND used_at IS NULL AND expires_at > now() ORDER BY created_at DESC`, [id])
      : { rows: [] },
    query(`SELECT ms.id, ms.amount_cents, ms.status, ms.due_on,
                  COALESCE((SELECT sum(amount_cents) FROM payments p WHERE p.membership_id = ms.id), 0)::int AS paid_cents
             FROM memberships ms JOIN seasons s ON s.id = ms.season_id AND s.is_current
            WHERE ms.member_id = $1`, [id])
  ]);
  res.json({ member: m, teams: teams.rows, guardians: guardians.rows, invitations: invites.rows, membership: membership.rows[0] ?? null });
}));

router.patch('/:memberId', requireClubRole('admin'), wrap(async (req, res) => {
  const d = parse(memberSchema.partial(), req.body);
  const fields = ['first_name', 'last_name', 'birth_date', 'email', 'phone', 'license_no'].filter((k) => k in d);
  if (!fields.length && !d.team_ids) throw new HttpError(400, 'Rien à modifier');

  const member = await tx(async (c) => {
    const { rows: [exists] } = await c.query('SELECT id FROM members WHERE id = $1 AND club_id = $2', [req.params.memberId, req.clubId]);
    if (!exists) throw new HttpError(404, 'Membre introuvable');
    if (fields.length) {
      const set = fields.map((k, i) => `${k} = $${i + 2}`).join(', ');
      await c.query(`UPDATE members SET ${set} WHERE id = $1`, [exists.id, ...fields.map((k) => d[k])]);
    }
    if (d.team_ids) {
      await assertTeams(c, req.clubId, d.team_ids);
      await c.query(`DELETE FROM team_members WHERE member_id = $1 AND role = 'player' AND NOT (team_id = ANY($2::int[]))`, [exists.id, d.team_ids]);
      for (const t of d.team_ids) {
        await c.query('INSERT INTO team_members (team_id, member_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [t, exists.id]);
      }
      await syncFutureAttendances(c, exists.id);
    }
    return (await c.query('SELECT * FROM members WHERE id = $1', [exists.id])).rows[0];
  });
  res.json({ member });
}));

// Archivage (on garde l'historique des cotisations)
router.delete('/:memberId', requireClubRole('admin'), wrap(async (req, res) => {
  const r = await query('UPDATE members SET archived = true WHERE id = $1 AND club_id = $2', [req.params.memberId, req.clubId]);
  if (!r.rowCount) throw new HttpError(404, 'Membre introuvable');
  await query('DELETE FROM team_members WHERE member_id = $1', [req.params.memberId]);
  await query(`DELETE FROM attendances a USING events e WHERE a.event_id = e.id AND a.member_id = $1 AND e.starts_at > now()`, [req.params.memberId]);
  res.json({ ok: true });
}));

export default router;
