import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { wrap, parse, HttpError } from '../lib/http.js';
import { requireAuth } from '../middleware/auth.js';
import { sendStored } from '../lib/uploads.js';
import { missingRequirements } from './verification.js';
import { notifySafe, usersForClub } from '../lib/notify.js';

// Espace réservé aux administrateurs de la plateforme (validation des clubs)
const router = Router();
router.use(requireAuth, wrap(async (req, _res, next) => {
  const { rows: [u] } = await query('SELECT is_platform_admin FROM users WHERE id = $1', [req.userId]);
  if (!u?.is_platform_admin) throw new HttpError(403, 'Accès réservé à l’équipe Clubly');
  next();
}));

router.get('/verifications', wrap(async (req, res) => {
  const status = ['submitted', 'approved', 'rejected', 'draft'].includes(req.query.status) ? req.query.status : 'submitted';
  const { rows } = await query(
    `SELECT c.id, c.name, c.sport, c.city, c.color, c.legal_name, c.rna, c.president_name, c.verification_status,
            c.submitted_at, c.verified_at, c.created_at,
            u.first_name || ' ' || u.last_name AS creator_name, u.email AS creator_email,
            (SELECT count(*)::int FROM club_verification_docs d WHERE d.club_id = c.id) AS docs
       FROM clubs c LEFT JOIN users u ON u.id = c.created_by
      WHERE c.verification_status = $1
      ORDER BY COALESCE(c.submitted_at, c.created_at) ${status === 'submitted' ? 'ASC' : 'DESC'}
      LIMIT 200`, [status]);
  const { rows: [counts] } = await query(
    `SELECT count(*) FILTER (WHERE verification_status = 'submitted')::int AS submitted,
            count(*) FILTER (WHERE verification_status = 'approved')::int AS approved,
            count(*) FILTER (WHERE verification_status = 'rejected')::int AS rejected,
            count(*) FILTER (WHERE verification_status = 'draft')::int AS draft FROM clubs`);
  res.json({ clubs: rows, counts });
}));

router.get('/clubs/:id', wrap(async (req, res) => {
  const { rows: [club] } = await query(
    `SELECT c.*, u.first_name || ' ' || u.last_name AS creator_name, u.email AS creator_email, u.created_at AS creator_since,
            v.first_name || ' ' || v.last_name AS verified_by_name,
            (SELECT count(*)::int FROM members m WHERE m.club_id = c.id AND NOT m.archived) AS members
       FROM clubs c LEFT JOIN users u ON u.id = c.created_by LEFT JOIN users v ON v.id = c.verified_by
      WHERE c.id = $1`, [req.params.id]);
  if (!club) throw new HttpError(404, 'Club introuvable');
  const { rows: docs } = await query(
    'SELECT id, type, original_name, mime, size_bytes, created_at FROM club_verification_docs WHERE club_id = $1 ORDER BY created_at', [club.id]);
  const { rows: others } = await query(
    `SELECT id, name, verification_status FROM clubs WHERE rna = $1 AND id <> $2`, [club.rna ?? '', club.id]);
  res.json({ club, docs, missing: missingRequirements(club, docs), same_rna: others });
}));

router.get('/clubs/:id/docs/:docId/file', wrap(async (req, res) => {
  const { rows: [doc] } = await query('SELECT * FROM club_verification_docs WHERE id = $1 AND club_id = $2', [req.params.docId, req.params.id]);
  if (!doc) throw new HttpError(404, 'Document introuvable');
  await sendStored(res, doc);
}));

router.post('/clubs/:id/approve', wrap(async (req, res) => {
  const { rows: [c] } = await query('SELECT verification_status, rna FROM clubs WHERE id = $1', [req.params.id]);
  if (!c) throw new HttpError(404, 'Club introuvable');
  if (c.verification_status !== 'submitted') throw new HttpError(409, 'Ce dossier n’est pas en attente');
  const dup = await query(`SELECT 1 FROM clubs WHERE rna = $1 AND id <> $2 AND verification_status = 'approved'`, [c.rna, req.params.id]);
  if (dup.rowCount) throw new HttpError(409, 'Un autre club vérifié utilise déjà ce RNA');
  await query(`UPDATE clubs SET verification_status = 'approved', verified_at = now(), verified_by = $2, rejection_reason = NULL WHERE id = $1`,
    [req.params.id, req.userId]);
  notifySafe(await usersForClub(Number(req.params.id), ['admin']), {
    clubId: Number(req.params.id), type: 'verification_approved', title: '🎉 Ton club est vérifié',
    body: 'Tu peux maintenant inviter les familles.', url: `/c/${req.params.id}`
  });
  res.json({ ok: true });
}));

router.post('/clubs/:id/reject', wrap(async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(5, 'Explique le motif du refus').max(500) }), req.body);
  const r = await query(
    `UPDATE clubs SET verification_status = 'rejected', rejection_reason = $2, verified_at = NULL, verified_by = $3
      WHERE id = $1 AND verification_status = 'submitted'`, [req.params.id, reason, req.userId]);
  if (!r.rowCount) throw new HttpError(409, 'Ce dossier n’est pas en attente');
  notifySafe(await usersForClub(Number(req.params.id), ['admin']), {
    clubId: Number(req.params.id), type: 'verification_rejected', title: '⚠️ Dossier de vérification refusé',
    body: reason, url: `/c/${req.params.id}/verification`
  });
  res.json({ ok: true });
}));

export default router;
