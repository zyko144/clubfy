import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { wrap, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireClubRole } from '../middleware/auth.js';

const router = Router();

const inviteSchema = z.object({
  member_id: z.number().int().optional(),
  role: z.enum(['admin', 'coach', 'member']).default('member'),
  relation: z.enum(['self', 'parent']).default('self')
});

// Créer un lien d'invitation (bureau)
router.post('/clubs/:clubId/invitations', requireAuth, requireClubRole('admin'), wrap(async (req, res) => {
  const d = parse(inviteSchema, req.body);
  const { rows: [club] } = await query('SELECT verification_status FROM clubs WHERE id = $1', [req.clubId]);
  if (club.verification_status !== 'approved') {
    throw new HttpError(403, 'Ton club doit être vérifié avant de pouvoir inviter des familles');
  }
  if (d.member_id) {
    const m = await query('SELECT 1 FROM members WHERE id = $1 AND club_id = $2 AND NOT archived', [d.member_id, req.clubId]);
    if (!m.rowCount) throw new HttpError(404, 'Membre introuvable');
  }
  const token = crypto.randomBytes(18).toString('base64url');
  const { rows: [inv] } = await query(
    `INSERT INTO invitations (club_id, token, member_id, role, relation, created_by, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6, now() + interval '14 days') RETURNING id, token, role, relation, expires_at`,
    [req.clubId, token, d.member_id ?? null, d.role, d.member_id ? d.relation : 'self', req.userId]
  );
  res.status(201).json({ invitation: inv });
}));

// Voir une invitation (public : page d'accueil du lien)
router.get('/invitations/:token', wrap(async (req, res) => {
  const { rows: [inv] } = await query(
    `SELECT i.role, i.relation, i.expires_at, i.used_at, c.name AS club_name, c.sport, c.color,
            m.first_name AS member_first_name, m.last_name AS member_last_name
       FROM invitations i JOIN clubs c ON c.id = i.club_id
       LEFT JOIN members m ON m.id = i.member_id
      WHERE i.token = $1`, [req.params.token]);
  if (!inv) throw new HttpError(404, 'Invitation introuvable');
  if (inv.used_at) throw new HttpError(410, 'Invitation déjà utilisée');
  if (new Date(inv.expires_at) < new Date()) throw new HttpError(410, 'Invitation expirée');
  res.json({ invitation: inv });
}));

// Accepter (connecté)
router.post('/invitations/:token/accept', requireAuth, wrap(async (req, res) => {
  const clubId = await tx(async (c) => {
    const { rows: [inv] } = await c.query('SELECT * FROM invitations WHERE token = $1 FOR UPDATE', [req.params.token]);
    if (!inv) throw new HttpError(404, 'Invitation introuvable');
    if (inv.used_at) throw new HttpError(410, 'Invitation déjà utilisée');
    if (new Date(inv.expires_at) < new Date()) throw new HttpError(410, 'Invitation expirée');

    // Ne rétrograde jamais un rôle existant
    await c.query(
      `INSERT INTO club_roles (club_id, user_id, role) VALUES ($1,$2,$3)
       ON CONFLICT (club_id, user_id) DO UPDATE SET role =
         CASE WHEN (CASE club_roles.role WHEN 'admin' THEN 3 WHEN 'coach' THEN 2 ELSE 1 END)
                 >= (CASE EXCLUDED.role WHEN 'admin' THEN 3 WHEN 'coach' THEN 2 ELSE 1 END)
              THEN club_roles.role ELSE EXCLUDED.role END`,
      [inv.club_id, req.userId, inv.role]
    );

    if (inv.member_id) {
      if (inv.relation === 'self') {
        const { rows: [m] } = await c.query('SELECT user_id FROM members WHERE id = $1', [inv.member_id]);
        if (m?.user_id && m.user_id !== req.userId) throw new HttpError(409, 'Cette fiche est déjà liée à un autre compte');
        await c.query('UPDATE members SET user_id = $1 WHERE id = $2', [req.userId, inv.member_id]);
      } else {
        await c.query('INSERT INTO guardians (member_id, user_id, relation) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
          [inv.member_id, req.userId, 'parent']);
      }
    }
    await c.query('UPDATE invitations SET used_at = now(), used_by = $1 WHERE id = $2', [req.userId, inv.id]);
    return inv.club_id;
  });
  res.json({ club_id: clubId });
}));

export default router;
