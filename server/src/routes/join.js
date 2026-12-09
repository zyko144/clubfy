import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { wrap, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireClubRole } from '../middleware/auth.js';
import { storeFile, sendStored, removeStored } from '../lib/uploads.js';
import { notifySafe, usersForClub } from '../lib/notify.js';
import { postSystem } from './chat.js';

const router = Router();
router.use(requireAuth);

const MAX_MB = Number(process.env.UPLOAD_MAX_MB) || 10;
const idPhotos = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 2 } })
  .fields([{ name: 'id_front', maxCount: 1 }, { name: 'id_back', maxCount: 1 }]);
const receivePhotos = (req, res, next) => idPhotos(req, res, (err) => {
  if (err?.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, `Photo trop lourde (${MAX_MB} Mo max)`));
  if (err) return next(new HttpError(400, 'Envoi des photos impossible'));
  next();
});

const ID_LABELS = { id_card: "Carte d'identité", passport: 'Passeport', residence_permit: 'Titre de séjour' };

// Code club lisible : 6 caractères sans ambiguïté (pas de 0/O, 1/I)
export function newJoinCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.randomBytes(6), (b) => A[b % A.length]).join('');
}

// ===== Annuaire des clubs vérifiés =====
router.get('/clubs-directory', wrap(async (req, res) => {
  const q = String(req.query.q ?? '').trim().slice(0, 60);
  const code = q.replace(/\s/g, '').toUpperCase();
  const { rows } = await query(
    `SELECT c.id, c.name, c.city, c.sport, c.color,
            (SELECT count(*)::int FROM members m WHERE m.club_id = c.id AND NOT m.archived) AS members,
            EXISTS (SELECT 1 FROM club_roles r WHERE r.club_id = c.id AND r.user_id = $2) AS is_member,
            (SELECT status FROM join_requests j WHERE j.club_id = c.id AND j.user_id = $2 AND j.status = 'pending' LIMIT 1) AS pending
       FROM clubs c
      WHERE c.verification_status = 'approved'
        AND ($1 = '' OR c.join_code = $3 OR c.name ILIKE '%' || $1 || '%' OR c.city ILIKE '%' || $1 || '%')
      ORDER BY (c.join_code = $3) DESC, c.name
      LIMIT 20`,
    [q, req.userId, code]
  );
  res.json({ clubs: rows });
}));

// ===== Demandes de l'utilisateur =====
const requestSchema = z.object({
  club_id: z.coerce.number().int(),
  relation: z.enum(['self', 'parent']).default('self'),
  child_first_name: z.string().trim().max(60).optional(),
  child_last_name: z.string().trim().max(60).optional(),
  child_birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  id_type: z.enum(['id_card', 'passport', 'residence_permit'], { errorMap: () => ({ message: 'Type de pièce invalide' }) }),
  message: z.string().trim().max(500).optional(),
  reason: z.enum(['new', 'transfer', 'returning', 'trial', 'coach', 'other'], { errorMap: () => ({ message: 'Indique pourquoi tu veux rejoindre le club' }) })
});

router.post('/join-requests', receivePhotos, wrap(async (req, res) => {
  const d = parse(requestSchema, req.body);
  const { rows: [me] } = await query('SELECT id, first_name, last_name, account_type FROM users WHERE id = $1', [req.userId]);
  const requestedRole = me.account_type === 'coach' ? 'coach' : 'member';
  if (requestedRole === 'coach' && d.relation === 'parent') throw new HttpError(400, 'Un entraîneur rejoint le club pour lui-même');
  if (d.relation === 'parent' && (!d.child_first_name || !d.child_last_name)) throw new HttpError(400, "Prénom et nom de l'enfant requis");

  const { rows: [club] } = await query(`SELECT id, name FROM clubs WHERE id = $1 AND verification_status = 'approved'`, [d.club_id]);
  if (!club) throw new HttpError(404, 'Club introuvable');
  if (d.relation === 'self') {
    const already = await query('SELECT 1 FROM club_roles WHERE club_id = $1 AND user_id = $2', [club.id, req.userId]);
    if (already.rowCount && requestedRole !== 'coach') throw new HttpError(409, 'Tu fais déjà partie de ce club');
  }
  const dup = await query(
    `SELECT 1 FROM join_requests WHERE club_id = $1 AND user_id = $2 AND status = 'pending'
        AND relation = $3 AND coalesce(lower(child_first_name), '') = coalesce(lower($4), '')`,
    [club.id, req.userId, d.relation, d.child_first_name ?? null]);
  if (dup.rowCount) throw new HttpError(409, 'Une demande est déjà en attente pour ce club');

  const front = req.files?.id_front?.[0];
  const back = req.files?.id_back?.[0];
  if (!front) throw new HttpError(400, "Photo de la pièce d'identité manquante");
  if (d.id_type !== 'passport' && !back) throw new HttpError(400, 'Photo du verso manquante');

  const f = await storeFile(front, `join/${club.id}`);
  const b = back ? await storeFile(back, `join/${club.id}`) : null;
  const { rows: [jr] } = await query(
    `INSERT INTO join_requests (club_id, user_id, requested_role, relation, child_first_name, child_last_name, child_birth_date, message, id_type, id_front_path, id_back_path, reason)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id, status, created_at`,
    [club.id, req.userId, requestedRole, d.relation, d.relation === 'parent' ? d.child_first_name : null, d.relation === 'parent' ? d.child_last_name : null,
      d.relation === 'parent' && d.child_birth_date ? d.child_birth_date : null, d.message || null, d.id_type, f.file_path, b?.file_path ?? null, d.reason]
  );

  const who = d.relation === 'parent' ? `${me.first_name} ${me.last_name} pour ${d.child_first_name} ${d.child_last_name}` : `${me.first_name} ${me.last_name}`;
  notifySafe(await usersForClub(club.id, ['admin']), {
    clubId: club.id, type: 'join_request', title: requestedRole === 'coach' ? '🙋 Nouvel entraîneur' : '🙋 Nouvelle demande d’adhésion',
    body: who, url: `/c/${club.id}/requests`
  });
  res.status(201).json({ request: jr });
}));

router.get('/join-requests/mine', wrap(async (req, res) => {
  const { rows } = await query(
    `SELECT j.id, j.status, j.requested_role, j.relation, j.child_first_name, j.child_last_name, j.rejection_reason, j.created_at, j.reviewed_at,
            c.id AS club_id, c.name AS club_name, c.city AS club_city, c.sport, c.color
       FROM join_requests j JOIN clubs c ON c.id = j.club_id
      WHERE j.user_id = $1 AND j.status <> 'cancelled'
      ORDER BY j.created_at DESC LIMIT 20`, [req.userId]);
  res.json({ requests: rows });
}));

router.delete('/join-requests/:id', wrap(async (req, res) => {
  const { rows: [jr] } = await query(
    `UPDATE join_requests SET status = 'cancelled' WHERE id = $1 AND user_id = $2 AND status = 'pending'
     RETURNING id_front_path, id_back_path`, [req.params.id, req.userId]);
  if (!jr) throw new HttpError(404, 'Demande introuvable');
  await Promise.all([jr.id_front_path, jr.id_back_path].filter(Boolean).map(removeStored));
  await query('UPDATE join_requests SET id_front_path = NULL, id_back_path = NULL WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ===== Côté bureau =====
router.get('/clubs/:clubId/join-requests', requireClubRole('admin'), wrap(async (req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
  const { rows } = await query(
    `SELECT j.id, j.status, j.requested_role, j.relation, j.child_first_name, j.child_last_name, j.child_birth_date, j.message, j.reason,
            j.id_type, (j.id_front_path IS NOT NULL) AS has_front, (j.id_back_path IS NOT NULL) AS has_back,
            j.rejection_reason, j.created_at, j.reviewed_at,
            u.id AS user_id, u.first_name, u.last_name, u.email, u.account_type
       FROM join_requests j JOIN users u ON u.id = j.user_id
      WHERE j.club_id = $1 AND j.status = $2
      ORDER BY j.created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 100`, [req.clubId, status]);
  // Fiches existantes qui pourraient correspondre (même nom), pour éviter les doublons
  for (const r of rows) {
    const [f, l] = r.relation === 'parent' ? [r.child_first_name, r.child_last_name] : [r.first_name, r.last_name];
    const { rows: matches } = await query(
      `SELECT id, first_name, last_name, birth_date FROM members
        WHERE club_id = $1 AND NOT archived AND lower(last_name) = lower($2)
        ORDER BY (lower(first_name) = lower($3)) DESC, first_name LIMIT 5`, [req.clubId, l ?? '', f ?? '']);
    r.matches = matches;
  }
  const { rows: [counts] } = await query(
    `SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending FROM join_requests WHERE club_id = $1`, [req.clubId]);
  res.json({ requests: rows, counts, id_labels: ID_LABELS });
}));

router.get('/clubs/:clubId/join-requests/:id/files/:side', requireClubRole('admin'), wrap(async (req, res) => {
  const col = req.params.side === 'back' ? 'id_back_path' : 'id_front_path';
  const { rows: [jr] } = await query(`SELECT ${col} AS p FROM join_requests WHERE id = $1 AND club_id = $2`, [req.params.id, req.clubId]);
  if (!jr?.p) throw new HttpError(404, 'Photo indisponible (supprimée après décision)');
  await sendStored(res, { file_path: jr.p, mime: 'image/jpeg', original_name: `piece-${req.params.side}.jpg` });
}));

const approveSchema = z.object({
  member_id: z.number().int().nullable().optional(),   // fiche existante à lier
  team_ids: z.array(z.number().int()).max(10).optional()
});

router.post('/clubs/:clubId/join-requests/:id/approve', requireClubRole('admin'), wrap(async (req, res) => {
  const d = parse(approveSchema, req.body);
  const result = await tx(async (c) => {
    const { rows: [jr] } = await c.query(
      `SELECT j.*, u.first_name, u.last_name, u.email FROM join_requests j JOIN users u ON u.id = j.user_id
        WHERE j.id = $1 AND j.club_id = $2 FOR UPDATE OF j`, [req.params.id, req.clubId]);
    if (!jr) throw new HttpError(404, 'Demande introuvable');
    if (jr.status !== 'pending') throw new HttpError(409, 'Demande déjà traitée');
    if (d.team_ids?.length) {
      const t = await c.query('SELECT id FROM teams WHERE club_id = $1 AND id = ANY($2::int[])', [req.clubId, d.team_ids]);
      if (t.rowCount !== new Set(d.team_ids).size) throw new HttpError(400, 'Équipe invalide');
    }

    const role = jr.requested_role === 'coach' ? 'coach' : 'member';
    await c.query(
      `INSERT INTO club_roles (club_id, user_id, role) VALUES ($1,$2,$3)
       ON CONFLICT (club_id, user_id) DO UPDATE SET role = CASE WHEN club_roles.role = 'admin' THEN 'admin'
         WHEN EXCLUDED.role = 'coach' THEN 'coach' ELSE club_roles.role END`, [req.clubId, jr.user_id, role]);

    let memberId = d.member_id ?? null;
    if (memberId) {
      const { rows: [m] } = await c.query('SELECT id, user_id FROM members WHERE id = $1 AND club_id = $2 AND NOT archived', [memberId, req.clubId]);
      if (!m) throw new HttpError(404, 'Fiche introuvable');
      if (jr.relation === 'self' && m.user_id && m.user_id !== jr.user_id) throw new HttpError(409, 'Cette fiche est déjà liée à un autre compte');
    } else {
      const [f, l, b] = jr.relation === 'parent' ? [jr.child_first_name, jr.child_last_name, jr.child_birth_date] : [jr.first_name, jr.last_name, null];
      const { rows: [m] } = await c.query(
        `INSERT INTO members (club_id, first_name, last_name, birth_date, email) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [req.clubId, f, l, b, jr.relation === 'self' ? jr.email : null]);
      memberId = m.id;
    }
    if (jr.relation === 'self') await c.query('UPDATE members SET user_id = $1 WHERE id = $2', [jr.user_id, memberId]);
    else await c.query('INSERT INTO guardians (member_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [memberId, jr.user_id]);

    for (const t of d.team_ids ?? []) {
      await c.query('INSERT INTO team_members (team_id, member_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
        [t, memberId, role === 'coach' ? 'coach' : 'player']);
    }
    if (role !== 'coach') {
      await c.query(
        `INSERT INTO attendances (event_id, member_id)
         SELECT e.id, $1 FROM events e JOIN team_members tm ON tm.team_id = e.team_id AND tm.member_id = $1 AND tm.role = 'player'
          WHERE e.starts_at > now() ON CONFLICT DO NOTHING`, [memberId]);
    }
    await c.query(
      `UPDATE join_requests SET status = 'approved', member_id = $2, reviewed_by = $3, reviewed_at = now(),
              id_front_path = NULL, id_back_path = NULL WHERE id = $1`, [jr.id, memberId, req.userId]);
    return { jr, memberId };
  });

  // La pièce d'identité n'est plus nécessaire : supprimée
  await Promise.all([result.jr.id_front_path, result.jr.id_back_path].filter(Boolean).map(removeStored));
  const { rows: [club] } = await query('SELECT name FROM clubs WHERE id = $1', [req.clubId]);
  notifySafe([result.jr.user_id], {
    clubId: req.clubId, type: 'join_approved', title: `🎉 Bienvenue à ${club.name}`,
    body: result.jr.relation === 'parent' ? `La demande pour ${result.jr.child_first_name} est acceptée.` : 'Ta demande est acceptée.',
    url: `/c/${req.clubId}`
  });
  const { rows: [u] } = await query('SELECT first_name FROM users WHERE id = $1', [result.jr.user_id]);
  await postSystem(req.clubId, result.jr.relation === 'parent'
    ? `👋 ${u.first_name} et ${result.jr.child_first_name} rejoignent le club`
    : `👋 ${u.first_name} rejoint le club`);
  res.json({ ok: true, member_id: result.memberId });
}));

router.post('/clubs/:clubId/join-requests/:id/reject', requireClubRole('admin'), wrap(async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Indique le motif').max(300) }), req.body);
  const { rows: [jr] } = await query(
    `UPDATE join_requests j SET status = 'rejected', rejection_reason = $3, reviewed_by = $4, reviewed_at = now()
      FROM (SELECT id, id_front_path, id_back_path FROM join_requests WHERE id = $1 AND club_id = $2 AND status = 'pending' FOR UPDATE) old
      WHERE j.id = old.id RETURNING j.user_id, old.id_front_path, old.id_back_path`,
    [req.params.id, req.clubId, reason, req.userId]);
  if (!jr) throw new HttpError(409, 'Demande introuvable ou déjà traitée');
  await Promise.all([jr.id_front_path, jr.id_back_path].filter(Boolean).map(removeStored));
  await query('UPDATE join_requests SET id_front_path = NULL, id_back_path = NULL WHERE id = $1', [req.params.id]);
  const { rows: [club] } = await query('SELECT name FROM clubs WHERE id = $1', [req.clubId]);
  notifySafe([jr.user_id], { clubId: req.clubId, type: 'join_rejected', title: `Demande refusée par ${club.name}`, body: reason, url: '/' });
  res.json({ ok: true });
}));

export default router;
