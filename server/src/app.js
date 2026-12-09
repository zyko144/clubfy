import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import authRoutes from './routes/auth.js';
import clubRoutes from './routes/clubs.js';
import memberRoutes from './routes/members.js';
import inviteRoutes from './routes/invitations.js';
import eventRoutes from './routes/events.js';
import membershipRoutes from './routes/memberships.js';
import verificationRoutes from './routes/verification.js';
import platformRoutes from './routes/platform.js';
import documentRoutes from './routes/documents.js';
import { query } from './db.js';
import { notificationRoutes, announcementRoutes } from './routes/notifications.js';
import joinRoutes from './routes/join.js';
import chatRoutes from './routes/chat.js';
import { eventReminders, cleanup } from './lib/scheduler.js';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'change-moi') {
  if (process.env.NODE_ENV === 'production') {
    console.error('JWT_SECRET doit être défini en production');
    process.exit(1);
  }
  console.warn('⚠️  JWT_SECRET par défaut : à changer avant la mise en ligne');
  process.env.JWT_SECRET ||= 'change-moi';
}

const app = express();
app.set('trust proxy', 1); // derrière Vercel / un proxy : vraie IP pour la limitation de tentatives
app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(','), credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.get('/api/health', async (_req, res) => {
  try {
    await query('SELECT 1');
    res.json({ ok: true, db: true });
  } catch (e) {
    console.error('[health]', e.message);
    res.status(503).json({ ok: false, db: false });
  }
});

// Rappels de la veille déclenchés par Vercel Cron (Authorization: Bearer CRON_SECRET)
app.get('/api/cron/reminders', async (req, res) => {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Non autorisé' });
  }
  const sent = await eventReminders(12, 36); // passage quotidien : fenêtre large, un seul rappel par événement
  await cleanup();
  res.json({ ok: true, events: sent });
});

// Données de démo en ligne (désactivé sauf ENABLE_SEED=1 + SEED_SECRET)
app.all('/api/dev/seed', async (req, res, next) => {
  try {
    const secret = req.headers['x-seed-secret'] || req.query.secret;
    if (process.env.ENABLE_SEED !== '1' || !process.env.SEED_SECRET || secret !== process.env.SEED_SECRET) {
      return res.status(404).json({ error: 'Route inconnue' });
    }
    const { seedDemo } = await import('./seedDemo.js');
    res.json(await seedDemo());
  } catch (e) {
    next(e);
  }
});
app.use('/api/auth', authRoutes);
app.use('/api/clubs', clubRoutes);
app.use('/api/clubs/:clubId/members', memberRoutes);
app.use('/api/clubs/:clubId/events', eventRoutes);
app.use('/api/clubs/:clubId/memberships', membershipRoutes);
app.use('/api/clubs/:clubId/verification', verificationRoutes);
app.use('/api/clubs/:clubId/announcements', announcementRoutes);
app.use('/api/clubs/:clubId', documentRoutes);
app.use('/api/platform', platformRoutes);
app.use('/api', inviteRoutes); // contient la page publique d'invitation : avant les routes protégées
app.use('/api', joinRoutes);
app.use('/api', chatRoutes);
app.use('/api', notificationRoutes);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Route inconnue' }));

app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Erreur serveur' : err.message });
});

// Administrateurs de la plateforme définis par e-mail (.env)
export const platformAdmins = (process.env.PLATFORM_ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
query('UPDATE users SET is_platform_admin = true WHERE lower(email) = ANY($1::text[])', [platformAdmins]).catch((e) => console.error('[admins]', e.message));

export default app;
