import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { wrap, parse, HttpError } from '../lib/http.js';
import { setSession, clearSession, requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(['/login', '/register'], rateLimit({ windowMs: 15 * 60_000, limit: 30 }));

const registerSchema = z.object({
  first_name: z.string().trim().min(1, 'Prénom requis').max(60),
  last_name: z.string().trim().min(1, 'Nom requis').max(60),
  email: z.string().trim().toLowerCase().email('E-mail invalide'),
  password: z.string().min(8, 'Mot de passe : 8 caractères minimum').max(200),
  account_type: z.enum(['player', 'coach', 'manager']).default('player')
});

const publicUser = (u) => ({ id: u.id, email: u.email, first_name: u.first_name, last_name: u.last_name, account_type: u.account_type, tour_done: u.tour_done, is_platform_admin: u.is_platform_admin });

router.post('/register', wrap(async (req, res) => {
  const d = parse(registerSchema, req.body);
  const exists = await query('SELECT 1 FROM users WHERE email = $1', [d.email]);
  if (exists.rowCount) throw new HttpError(409, 'Un compte existe déjà avec cet e-mail');
  const hash = await bcrypt.hash(d.password, 11);
  const { rows } = await query(
    'INSERT INTO users (email, password_hash, first_name, last_name, account_type, is_platform_admin) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
    [d.email, hash, d.first_name, d.last_name, d.account_type, (process.env.PLATFORM_ADMIN_EMAILS || '').toLowerCase().split(',').map((e) => e.trim()).includes(d.email)]
  );
  setSession(res, rows[0].id);
  res.status(201).json({ user: publicUser(rows[0]) });
}));

router.post('/login', wrap(async (req, res) => {
  const d = parse(z.object({ email: z.string().trim().toLowerCase(), password: z.string() }), req.body);
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [d.email]);
  const ok = rows[0] && (await bcrypt.compare(d.password, rows[0].password_hash));
  if (!ok) throw new HttpError(401, 'E-mail ou mot de passe incorrect');
  setSession(res, rows[0].id);
  res.json({ user: publicUser(rows[0]) });
}));

router.post('/logout', (_req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, wrap(async (req, res) => {
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [req.userId]);
  // Session émise avant la création du compte (ex. base remise à zéro) : on la ferme
  if (!rows[0] || (req.tokenIat && new Date(rows[0].created_at).getTime() / 1000 > req.tokenIat + 5)) {
    clearSession(res);
    throw new HttpError(401, 'Session expirée');
  }
  const clubs = await query(
    `SELECT c.id, c.name, c.slug, c.sport, c.city, c.color, c.verification_status, r.role, r.title
       FROM club_roles r JOIN clubs c ON c.id = r.club_id
      WHERE r.user_id = $1 ORDER BY c.name`,
    [req.userId]
  );
  const { rows: [jr] } = await query(`SELECT count(*)::int AS n FROM join_requests WHERE user_id = $1 AND status = 'pending'`, [req.userId]);
  res.json({ user: publicUser(rows[0]), clubs: clubs.rows, pending_requests: jr.n });
}));

// Changer de profil (ex : un parent qui devient responsable d'un club)
router.patch('/me', requireAuth, wrap(async (req, res) => {
  const d = parse(z.object({
    account_type: z.enum(['player', 'coach', 'manager']).optional(),
    tour_done: z.boolean().optional(),
    first_name: z.string().trim().min(1).max(60).optional(),
    last_name: z.string().trim().min(1).max(60).optional()
  }), req.body);
  const { rows: [u] } = await query(
    `UPDATE users SET account_type = COALESCE($2, account_type), tour_done = COALESCE($3, tour_done),
            first_name = COALESCE($4, first_name), last_name = COALESCE($5, last_name) WHERE id = $1 RETURNING *`,
    [req.userId, d.account_type ?? null, d.tour_done ?? null, d.first_name ?? null, d.last_name ?? null]);
  res.json({ user: publicUser(u) });
}));

export default router;
