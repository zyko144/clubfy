import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { wrap, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireClubRole } from '../middleware/auth.js';
import { receiveFile, storeFile, sendStored, removeStored } from '../lib/uploads.js';

const router = Router({ mergeParams: true });
router.use(requireAuth, requireClubRole('admin'));

export const VERIF_TYPES = ['rna_receipt', 'jo_publication', 'statutes', 'board_minutes', 'president_id', 'other'];

// Règles : 1 preuve d'existence + 1 preuve du mandat + pièce d'identité
export function missingRequirements(club, docs) {
  const has = (...types) => docs.some((d) => types.includes(d.type));
  const missing = [];
  if (!club.legal_name) missing.push('Nom officiel de l’association');
  if (!club.rna) missing.push('Numéro RNA');
  if (!club.president_name) missing.push('Nom du président');
  if (!has('rna_receipt', 'jo_publication')) missing.push('Récépissé de préfecture ou parution au Journal officiel');
  if (!has('statutes', 'board_minutes')) missing.push('Statuts ou PV désignant le président');
  if (!has('president_id')) missing.push("Pièce d'identité du président");
  return missing;
}

// Contrôle de clé SIRET (Luhn)
function validSiret(s) {
  if (!/^\d{14}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    let n = Number(s[13 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

async function load(clubId) {
  const { rows: [club] } = await query(
    `SELECT id, name, verification_status, legal_name, rna, siret, president_name, submitted_at, verified_at, rejection_reason
       FROM clubs WHERE id = $1`, [clubId]);
  const { rows: docs } = await query(
    `SELECT id, type, original_name, mime, size_bytes, created_at FROM club_verification_docs WHERE club_id = $1 ORDER BY created_at`, [clubId]);
  return { club, docs, missing: missingRequirements(club, docs) };
}

const locked = (s) => s === 'submitted' || s === 'approved';

router.get('/', wrap(async (req, res) => res.json(await load(req.clubId))));

router.put('/', wrap(async (req, res) => {
  const d = parse(z.object({
    legal_name: z.string().trim().min(2, 'Nom officiel requis').max(200),
    rna: z.string().trim().toUpperCase().regex(/^W\d{9}$/, 'Numéro RNA invalide (format W123456789)'),
    siret: z.preprocess((v) => (typeof v === 'string' ? v.replace(/\s/g, '') : v),
      z.string().optional().transform((v) => v || null).refine((v) => !v || validSiret(v), 'Numéro SIRET invalide')),
    president_name: z.string().trim().min(3, 'Nom du président requis').max(120)
  }), req.body);
  const { club } = await load(req.clubId);
  if (locked(club.verification_status)) throw new HttpError(409, 'Dossier déjà envoyé : il ne peut plus être modifié');
  const dup = await query(`SELECT 1 FROM clubs WHERE rna = $1 AND id <> $2 AND verification_status = 'approved'`, [d.rna, req.clubId]);
  if (dup.rowCount) throw new HttpError(409, 'Ce numéro RNA est déjà utilisé par un club vérifié. Contacte le support si c’est une erreur.');
  await query('UPDATE clubs SET legal_name = $2, rna = $3, siret = $4, president_name = $5 WHERE id = $1',
    [req.clubId, d.legal_name, d.rna, d.siret, d.president_name]);
  res.json(await load(req.clubId));
}));

router.post('/docs', receiveFile, wrap(async (req, res) => {
  const type = String(req.body.type ?? '');
  if (!VERIF_TYPES.includes(type)) throw new HttpError(400, 'Type de document invalide');
  const { club, docs } = await load(req.clubId);
  if (locked(club.verification_status)) throw new HttpError(409, 'Dossier déjà envoyé');
  if (docs.length >= 12) throw new HttpError(400, 'Trop de documents');
  const f = await storeFile(req.file, `verification/${req.clubId}`);
  await query(
    `INSERT INTO club_verification_docs (club_id, type, file_path, original_name, mime, size_bytes, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [req.clubId, type, f.file_path, f.original_name, f.mime, f.size_bytes, req.userId]
  );
  res.status(201).json(await load(req.clubId));
}));

router.delete('/docs/:docId', wrap(async (req, res) => {
  const { club } = await load(req.clubId);
  if (locked(club.verification_status)) throw new HttpError(409, 'Dossier déjà envoyé');
  const { rows: [doc] } = await query('DELETE FROM club_verification_docs WHERE id = $1 AND club_id = $2 RETURNING file_path', [req.params.docId, req.clubId]);
  if (!doc) throw new HttpError(404, 'Document introuvable');
  await removeStored(doc.file_path);
  res.json(await load(req.clubId));
}));

router.get('/docs/:docId/file', wrap(async (req, res) => {
  const { rows: [doc] } = await query('SELECT * FROM club_verification_docs WHERE id = $1 AND club_id = $2', [req.params.docId, req.clubId]);
  if (!doc) throw new HttpError(404, 'Document introuvable');
  await sendStored(res, doc);
}));

router.post('/submit', wrap(async (req, res) => {
  const { club, missing } = await load(req.clubId);
  if (locked(club.verification_status)) throw new HttpError(409, 'Dossier déjà envoyé');
  if (missing.length) throw new HttpError(400, `Il manque : ${missing.join(', ')}`);
  await query(`UPDATE clubs SET verification_status = 'submitted', submitted_at = now(), rejection_reason = NULL WHERE id = $1`, [req.clubId]);
  res.json(await load(req.clubId));
}));

export default router;
