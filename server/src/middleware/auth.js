import jwt from 'jsonwebtoken';
import { query } from '../db.js';
import { HttpError } from '../lib/http.js';

const COOKIE = 'clubly_session';
const MAX_AGE = 30 * 24 * 3600 * 1000; // 30 jours

export function setSession(res, userId) {
  const token = jwt.sign({ uid: userId }, process.env.JWT_SECRET, { expiresIn: '30d' });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE
  });
}

export function clearSession(res) {
  res.clearCookie(COOKIE);
}

export function requireAuth(req, _res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next(new HttpError(401, 'Non connecté'));
  try {
    const t = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = t.uid;
    req.tokenIat = t.iat;
    next();
  } catch {
    next(new HttpError(401, 'Session expirée'));
  }
}

// Vérifie l'appartenance au club (:clubId) et le rôle minimum
const RANK = { member: 1, coach: 2, admin: 3 };

export function requireClubRole(minRole = 'member') {
  return async (req, _res, next) => {
    try {
      const clubId = Number(req.params.clubId);
      if (!clubId) throw new HttpError(400, 'Club invalide');
      const { rows } = await query('SELECT role FROM club_roles WHERE club_id = $1 AND user_id = $2', [clubId, req.userId]);
      const role = rows[0]?.role;
      if (!role) throw new HttpError(404, 'Club introuvable');
      if (RANK[role] < RANK[minRole]) throw new HttpError(403, minRole === 'admin' ? 'Action réservée au bureau' : 'Action réservée au bureau et aux entraîneurs');
      req.clubId = clubId;
      req.clubRole = role;
      next();
    } catch (e) {
      next(e);
    }
  };
}
