import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { wrap, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireClubRole } from '../middleware/auth.js';
import { receiveFile, storeFile, sendStored, removeStored } from '../lib/uploads.js';
import { notifySafe, usersForMembers, usersForClub } from '../lib/notify.js';

const DOC_LABELS = { medical_certificate: 'Certificat médical', health_questionnaire: 'Questionnaire de santé', license: 'Licence', parental_authorization: 'Autorisation parentale', id_photo: "Photo d'identité", other: 'Document' };

const router = Router({ mergeParams: true });
router.use(requireAuth);

export const DOC_TYPES = ['medical_certificate', 'health_questionnaire', 'license', 'parental_authorization', 'id_photo', 'other'];
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide');

// Règles par défaut :
//  - santé : certificat médical valide OU questionnaire de santé (mineurs)
//  - mineur : autorisation parentale
const REQUIRED_SQL = `
  WITH valid AS (
    SELECT member_id, type FROM documents
     WHERE club_id = $1 AND status IN ('valid', 'pending') AND (expires_on IS NULL OR expires_on >= current_date)
  )
  SELECT m.id AS member_id, m.first_name, m.last_name, m.birth_date,
         (m.birth_date IS NOT NULL AND m.birth_date > current_date - interval '18 years') AS minor,
         EXISTS (SELECT 1 FROM valid v WHERE v.member_id = m.id AND v.type IN ('medical_certificate', 'health_questionnaire')) AS has_health,
         EXISTS (SELECT 1 FROM valid v WHERE v.member_id = m.id AND v.type = 'parental_authorization') AS has_parental,
         COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color) ORDER BY t.name)
                     FROM team_members tm JOIN teams t ON t.id = tm.team_id WHERE tm.member_id = m.id), '[]') AS teams
    FROM members m
   WHERE m.club_id = $1 AND NOT m.archived`;

function missingFor(r) {
  const out = [];
  if (!r.has_health) out.push(r.minor ? 'health_questionnaire' : 'medical_certificate');
  if (r.minor && !r.has_parental) out.push('parental_authorization');
  return out;
}

async function canAccessMember(req, memberId) {
  if (req.clubRole !== 'member') {
    const r = await query('SELECT 1 FROM members WHERE id = $1 AND club_id = $2', [memberId, req.clubId]);
    return r.rowCount > 0;
  }
  const r = await query(
    `SELECT 1 FROM members m WHERE m.id = $1 AND m.club_id = $2 AND NOT m.archived
        AND (m.user_id = $3 OR EXISTS (SELECT 1 FROM guardians g WHERE g.member_id = m.id AND g.user_id = $3))`,
    [memberId, req.clubId, req.userId]);
  return r.rowCount > 0;
}

const DOC_COLS = `d.id, d.member_id, d.type, d.original_name, d.mime, d.size_bytes, d.expires_on, d.status, d.rejection_reason,
  d.created_at, d.reviewed_at, m.first_name, m.last_name, u.first_name AS uploaded_by_name`;

// Vue bureau : à valider, manquants, expirent bientôt
router.get('/documents', requireClubRole('coach'), wrap(async (req, res) => {
  const [pending, expiring, req_rows] = await Promise.all([
    query(`SELECT ${DOC_COLS} FROM documents d JOIN members m ON m.id = d.member_id LEFT JOIN users u ON u.id = d.uploaded_by
            WHERE d.club_id = $1 AND d.status = 'pending' AND NOT m.archived ORDER BY d.created_at`, [req.clubId]),
    query(`SELECT ${DOC_COLS} FROM documents d JOIN members m ON m.id = d.member_id LEFT JOIN users u ON u.id = d.uploaded_by
            WHERE d.club_id = $1 AND d.status = 'valid' AND d.expires_on IS NOT NULL AND d.expires_on < current_date + 45 AND NOT m.archived
            ORDER BY d.expires_on`, [req.clubId]),
    query(`${REQUIRED_SQL} ORDER BY m.last_name, m.first_name`, [req.clubId])
  ]);
  const missing = req_rows.rows.map((r) => ({ ...r, missing: missingFor(r) })).filter((r) => r.missing.length);
  res.json({
    pending: pending.rows,
    expiring: expiring.rows,
    missing,
    summary: {
      members: req_rows.rowCount,
      complete: req_rows.rowCount - missing.length,
      pending: pending.rowCount,
      expiring: expiring.rows.filter((d) => d.expires_on >= new Date().toISOString().slice(0, 10)).length,
      expired: expiring.rows.filter((d) => d.expires_on < new Date().toISOString().slice(0, 10)).length
    }
  });
}));

// Documents à fournir pour mes fiches (parent)
router.get('/documents/mine', requireClubRole('member'), wrap(async (req, res) => {
  const { rows } = await query(
    `${REQUIRED_SQL} AND (m.user_id = $2 OR EXISTS (SELECT 1 FROM guardians g WHERE g.member_id = m.id AND g.user_id = $2)) ORDER BY m.first_name`,
    [req.clubId, req.userId]);
  res.json({ members: rows.map((r) => ({ ...r, missing: missingFor(r) })) });
}));

// Documents d'un membre
router.get('/members/:memberId/documents', requireClubRole('member'), wrap(async (req, res) => {
  const memberId = Number(req.params.memberId);
  if (!(await canAccessMember(req, memberId))) throw new HttpError(404, 'Membre introuvable');
  const [docs, reqRow] = await Promise.all([
    query(`SELECT ${DOC_COLS} FROM documents d JOIN members m ON m.id = d.member_id LEFT JOIN users u ON u.id = d.uploaded_by
            WHERE d.member_id = $1 AND d.club_id = $2 ORDER BY d.created_at DESC`, [memberId, req.clubId]),
    query(`${REQUIRED_SQL} AND m.id = $2`, [req.clubId, memberId])
  ]);
  const r = reqRow.rows[0];
  res.json({ documents: docs.rows, missing: r ? missingFor(r) : [], minor: r?.minor ?? false });
}));

router.post('/members/:memberId/documents', requireClubRole('member'), receiveFile, wrap(async (req, res) => {
  const memberId = Number(req.params.memberId);
  if (!(await canAccessMember(req, memberId))) throw new HttpError(404, 'Membre introuvable');
  const d = parse(z.object({
    type: z.enum(DOC_TYPES, { errorMap: () => ({ message: 'Type de document invalide' }) }),
    expires_on: date.optional().or(z.literal('')).transform((v) => v || null)
  }), req.body);
  const count = await query('SELECT count(*)::int AS n FROM documents WHERE member_id = $1', [memberId]);
  if (count.rows[0].n >= 30) throw new HttpError(400, 'Trop de documents pour ce membre');

  const f = await storeFile(req.file, `documents/${req.clubId}`);
  const staff = req.clubRole === 'admin';
  const { rows: [doc] } = await query(
    `INSERT INTO documents (club_id, member_id, type, file_path, original_name, mime, size_bytes, expires_on, status, uploaded_by, reviewed_by, reviewed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, CASE WHEN $11::int IS NULL THEN NULL ELSE now() END) RETURNING id, status`,
    [req.clubId, memberId, d.type, f.file_path, f.original_name, f.mime, f.size_bytes, d.expires_on,
      staff ? 'valid' : 'pending', req.userId, staff ? req.userId : null]
  );
  if (!staff) {
    const { rows: [m] } = await query('SELECT first_name, last_name FROM members WHERE id = $1', [memberId]);
    notifySafe(await usersForClub(req.clubId, ['admin']), {
      clubId: req.clubId, type: 'doc_pending', title: `📄 Document à valider`,
      body: `${DOC_LABELS[d.type]} de ${m.first_name} ${m.last_name}`, url: `/c/${req.clubId}/documents`
    });
  }
  res.status(201).json({ document: doc });
}));

router.get('/documents/:docId/file', requireClubRole('member'), wrap(async (req, res) => {
  const { rows: [doc] } = await query('SELECT * FROM documents WHERE id = $1 AND club_id = $2', [req.params.docId, req.clubId]);
  if (!doc || !(await canAccessMember(req, doc.member_id))) throw new HttpError(404, 'Document introuvable');
  await sendStored(res, doc);
}));

// Validation par le bureau
router.patch('/documents/:docId', requireClubRole('admin'), wrap(async (req, res) => {
  const d = parse(z.object({
    status: z.enum(['valid', 'rejected']).optional(),
    expires_on: date.nullable().optional(),
    rejection_reason: z.string().trim().max(300).optional()
  }), req.body);
  if (d.status === 'rejected' && !d.rejection_reason) throw new HttpError(400, 'Indique pourquoi le document est refusé');
  const { rows: [doc] } = await query(
    `UPDATE documents SET
        status = COALESCE($3, status),
        expires_on = CASE WHEN $4 THEN $5::date ELSE expires_on END,
        rejection_reason = CASE WHEN $3 = 'rejected' THEN $6 WHEN $3 = 'valid' THEN NULL ELSE rejection_reason END,
        reviewed_by = CASE WHEN $3 IS NULL THEN reviewed_by ELSE $7 END,
        reviewed_at = CASE WHEN $3 IS NULL THEN reviewed_at ELSE now() END
      WHERE id = $1 AND club_id = $2 RETURNING id, status, member_id, type`,
    [req.params.docId, req.clubId, d.status ?? null, 'expires_on' in d, d.expires_on ?? null, d.rejection_reason ?? null, req.userId]
  );
  if (!doc) throw new HttpError(404, 'Document introuvable');
  if (d.status) {
    const { rows: [m] } = await query('SELECT first_name FROM members WHERE id = $1', [doc.member_id]);
    notifySafe(await usersForMembers([doc.member_id]), {
      clubId: req.clubId, type: d.status === 'valid' ? 'doc_valid' : 'doc_rejected', excludeUserId: req.userId,
      title: d.status === 'valid' ? `✅ ${DOC_LABELS[doc.type]} validé` : `⚠️ ${DOC_LABELS[doc.type]} refusé`,
      body: d.status === 'valid' ? `Le document de ${m.first_name} est validé par le club.` : `${d.rejection_reason}. Merci d'en renvoyer un pour ${m.first_name}.`,
      url: `/c/${req.clubId}/members/${doc.member_id}`
    });
  }
  res.json({ document: doc });
}));

// Suppression : bureau, ou le parent tant que le document n'est pas validé
router.delete('/documents/:docId', requireClubRole('member'), wrap(async (req, res) => {
  const { rows: [doc] } = await query('SELECT * FROM documents WHERE id = $1 AND club_id = $2', [req.params.docId, req.clubId]);
  if (!doc || !(await canAccessMember(req, doc.member_id))) throw new HttpError(404, 'Document introuvable');
  if (req.clubRole !== 'admin' && (doc.status === 'valid' || doc.uploaded_by !== req.userId)) {
    throw new HttpError(403, 'Seul le bureau peut supprimer ce document');
  }
  await query('DELETE FROM documents WHERE id = $1', [doc.id]);
  await removeStored(doc.file_path);
  res.json({ ok: true });
}));

export default router;
