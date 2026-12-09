import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { wrap, parse, slugify, currentSeasonDates, HttpError } from '../lib/http.js';
import { requireAuth, requireClubRole } from '../middleware/auth.js';
import { newJoinCode } from './join.js';

const router = Router();
router.use(requireAuth);

const SPORTS = ['football', 'basketball', 'handball', 'volleyball', 'rugby', 'tennis', 'judo', 'karate', 'boxe', 'natation', 'athletisme', 'danse', 'gym', 'autre'];
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Couleur invalide');

const clubSchema = z.object({
  name: z.string().trim().min(2, 'Nom du club requis').max(80),
  sport: z.enum(SPORTS, { errorMap: () => ({ message: 'Sport invalide' }) }),
  city: z.string().trim().max(80).optional().or(z.literal('')),
  color: hex.optional(),
  title: z.string().trim().max(40).optional().or(z.literal('')),
  teams: z.array(z.object({ name: z.string().trim().min(1).max(40), category: z.string().trim().max(40).optional() })).max(30).optional()
});

const teamSchema = z.object({
  name: z.string().trim().min(1, "Nom de l'équipe requis").max(40),
  category: z.string().trim().max(40).optional().or(z.literal('')),
  color: hex.optional()
});

// Créer un club : le créateur devient admin (bureau), saison courante créée automatiquement
router.post('/', wrap(async (req, res) => {
  const d = parse(clubSchema, req.body);
  const { rows: [me] } = await query('SELECT account_type FROM users WHERE id = $1', [req.userId]);
  if (me?.account_type !== 'manager') throw new HttpError(403, 'Seul un responsable de club peut créer un club. Les joueurs et entraîneurs rejoignent un club existant.');
  const club = await tx(async (c) => {
    let slug = slugify(d.name);
    const taken = await c.query('SELECT 1 FROM clubs WHERE slug = $1', [slug]);
    if (taken.rowCount) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;

    const { rows: [club] } = await c.query(
      'INSERT INTO clubs (name, slug, sport, city, color, created_by, join_code) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [d.name, slug, d.sport, d.city || null, d.color || '#16a34a', req.userId, newJoinCode()]
    );
    await c.query('INSERT INTO club_roles (club_id, user_id, role, title) VALUES ($1,$2,$3,$4)', [club.id, req.userId, 'admin', d.title || 'Président']);
    const s = currentSeasonDates();
    const { rows: [season] } = await c.query(
      'INSERT INTO seasons (club_id, label, starts_on, ends_on, is_current) VALUES ($1,$2,$3,$4,true) RETURNING id',
      [club.id, s.label, s.starts_on, s.ends_on]
    );
    for (const t of d.teams ?? []) {
      await c.query('INSERT INTO teams (club_id, season_id, name, category, color) VALUES ($1,$2,$3,$4,$5)',
        [club.id, season.id, t.name, t.category || null, club.color]);
    }
    return club;
  });
  res.status(201).json({ club });
}));

// Tableau de bord du club
router.get('/:clubId', requireClubRole('member'), wrap(async (req, res) => {
  const id = req.clubId;
  const [club, season, teams, stats] = await Promise.all([
    query(`SELECT id, name, slug, sport, city, color, verification_status, rejection_reason, CASE WHEN $2 = 'admin' THEN join_code END AS join_code FROM clubs WHERE id = $1`, [id, req.clubRole]),
    query('SELECT id, label, starts_on, ends_on FROM seasons WHERE club_id = $1 AND is_current', [id]),
    query(
      `SELECT t.id, t.name, t.category, t.color,
              count(tm.member_id) FILTER (WHERE tm.role = 'player')::int AS players,
              count(tm.member_id) FILTER (WHERE tm.role = 'coach')::int AS coaches
         FROM teams t
         JOIN seasons s ON s.id = t.season_id AND s.is_current
         LEFT JOIN team_members tm ON tm.team_id = t.id
        WHERE t.club_id = $1
        GROUP BY t.id ORDER BY t.name`, [id]),
    query(
      `SELECT
         (SELECT count(*)::int FROM members WHERE club_id = $1 AND NOT archived) AS members,
         (SELECT count(*)::int FROM club_roles WHERE club_id = $1) AS accounts,
         (SELECT count(*)::int FROM events WHERE club_id = $1 AND starts_at BETWEEN now() AND now() + interval '7 days') AS events_week,
         (SELECT count(*)::int FROM memberships m JOIN seasons s ON s.id = m.season_id AND s.is_current
            WHERE m.club_id = $1 AND m.status IN ('unpaid','partial')) AS unpaid,
         (SELECT count(*)::int FROM documents WHERE club_id = $1 AND status = 'valid' AND expires_on < current_date + 30) AS docs_expiring,
         (SELECT count(*)::int FROM documents WHERE club_id = $1 AND status = 'pending') AS docs_pending,
         (SELECT count(*)::int FROM join_requests WHERE club_id = $1 AND status = 'pending') AS join_pending`, [id])
  ]);
  if (!club.rows[0]) throw new HttpError(404, 'Club introuvable');
  const s = stats.rows[0];
  // Tri naturel : U9 avant U11
  teams.rows.sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));

  // Membre / parent : sa fiche et celles de ses enfants
  let myMembers = [];
  if (req.clubRole === 'member') {
    const { rows } = await query(
      `SELECT m.id, m.first_name, m.last_name, m.birth_date,
              CASE WHEN m.user_id = $2 THEN 'self' ELSE 'child' END AS relation,
              COALESCE(json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color)) FILTER (WHERE t.id IS NOT NULL), '[]') AS teams
         FROM members m
         LEFT JOIN team_members tm ON tm.member_id = m.id
         LEFT JOIN teams t ON t.id = tm.team_id
        WHERE m.club_id = $1 AND NOT m.archived
          AND (m.user_id = $2 OR EXISTS (SELECT 1 FROM guardians g WHERE g.member_id = m.id AND g.user_id = $2))
        GROUP BY m.id ORDER BY m.first_name`, [id, req.userId]);
    myMembers = rows;
  }

  res.json({
    club: club.rows[0],
    role: req.clubRole,
    season: season.rows[0] ?? null,
    teams: teams.rows,
    stats: req.clubRole === 'member' ? null : s,
    my_members: myMembers,
    checklist: [
      { key: 'club', label: 'Créer le club', done: true },
      { key: 'verify', label: 'Faire vérifier le club', done: club.rows[0].verification_status === 'approved' },
      { key: 'teams', label: 'Ajouter tes équipes', done: teams.rowCount > 0 },
      { key: 'members', label: 'Ajouter les membres', done: s.members > 0 },
      { key: 'invite', label: 'Inviter les familles', done: s.accounts > 1 },
      { key: 'events', label: 'Planifier un entraînement', done: s.events_week > 0 }
    ]
  });
}));

// --- Équipes
router.post('/:clubId/teams', requireClubRole('coach'), wrap(async (req, res) => {
  const d = parse(teamSchema, req.body);
  const { rows: [season] } = await query('SELECT id FROM seasons WHERE club_id = $1 AND is_current', [req.clubId]);
  if (!season) throw new HttpError(400, 'Aucune saison en cours');
  const { rows: [team] } = await query(
    'INSERT INTO teams (club_id, season_id, name, category, color) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [req.clubId, season.id, d.name, d.category || null, d.color || '#16a34a']
  );
  res.status(201).json({ team: { ...team, players: 0, coaches: 0 } });
}));

router.get('/:clubId/teams/:teamId', requireClubRole('member'), wrap(async (req, res) => {
  const { rows: [team] } = await query('SELECT * FROM teams WHERE id = $1 AND club_id = $2', [req.params.teamId, req.clubId]);
  if (!team) throw new HttpError(404, 'Équipe introuvable');
  const { rows: members } = await query(
    `SELECT m.id, m.first_name, m.last_name, m.birth_date, tm.role
       FROM team_members tm JOIN members m ON m.id = tm.member_id
      WHERE tm.team_id = $1 AND NOT m.archived
      ORDER BY tm.role, m.last_name, m.first_name`, [team.id]);
  res.json({ team, members });
}));

router.patch('/:clubId/teams/:teamId', requireClubRole('coach'), wrap(async (req, res) => {
  const d = parse(teamSchema.partial(), req.body);
  const { rows: [team] } = await query(
    `UPDATE teams SET name = COALESCE($3, name), category = COALESCE($4, category), color = COALESCE($5, color)
      WHERE id = $1 AND club_id = $2 RETURNING *`,
    [req.params.teamId, req.clubId, d.name ?? null, d.category ?? null, d.color ?? null]
  );
  if (!team) throw new HttpError(404, 'Équipe introuvable');
  res.json({ team });
}));

router.delete('/:clubId/teams/:teamId', requireClubRole('admin'), wrap(async (req, res) => {
  const r = await query('DELETE FROM teams WHERE id = $1 AND club_id = $2', [req.params.teamId, req.clubId]);
  if (!r.rowCount) throw new HttpError(404, 'Équipe introuvable');
  res.json({ ok: true });
}));

export default router;
