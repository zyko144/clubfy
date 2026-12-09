import webpush from 'web-push';
import { query } from '../db.js';

const pushReady = Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
if (pushReady) {
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:contact@clubly.app', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
} else {
  console.warn('⚠️  Clés VAPID absentes : notifications dans l’appli seulement (npm run vapid --prefix server)');
}
export const isPushReady = () => pushReady;

// --- Destinataires
// Comptes liés à des fiches : le membre lui-même + ses parents
export async function usersForMembers(memberIds) {
  if (!memberIds?.length) return [];
  const { rows } = await query(
    `SELECT user_id FROM members WHERE id = ANY($1::int[]) AND user_id IS NOT NULL
     UNION SELECT user_id FROM guardians WHERE member_id = ANY($1::int[])`, [memberIds]);
  return rows.map((r) => r.user_id);
}

export async function usersForTeam(teamId) {
  const { rows } = await query(
    `SELECT tm.member_id FROM team_members tm JOIN members m ON m.id = tm.member_id WHERE tm.team_id = $1 AND NOT m.archived`, [teamId]);
  const fromMembers = await usersForMembers(rows.map((r) => r.member_id));
  const { rows: staff } = await query(
    `SELECT DISTINCT m.user_id FROM team_members tm JOIN members m ON m.id = tm.member_id
      WHERE tm.team_id = $1 AND tm.role = 'coach' AND m.user_id IS NOT NULL`, [teamId]);
  return [...new Set([...fromMembers, ...staff.map((r) => r.user_id)])];
}

export async function usersForClub(clubId, roles = ['admin', 'coach', 'member']) {
  const { rows } = await query('SELECT user_id FROM club_roles WHERE club_id = $1 AND role = ANY($2::text[])', [clubId, roles]);
  return rows.map((r) => r.user_id);
}

// --- Envoi : notification dans l'appli + push sur les appareils abonnés
export async function notify(userIds, { clubId = null, type, title, body = null, url = null, excludeUserId = null }) {
  const ids = [...new Set(userIds)].filter((id) => id && id !== excludeUserId);
  if (!ids.length) return 0;
  await query(
    `INSERT INTO notifications (user_id, club_id, type, title, body, url)
     SELECT unnest($1::int[]), $2, $3, $4, $5, $6`, [ids, clubId, type, title, body, url]);

  if (pushReady) {
    const { rows: subs } = await query('SELECT id, endpoint, keys FROM push_subscriptions WHERE user_id = ANY($1::int[])', [ids]);
    const payload = JSON.stringify({ title, body, url: url || '/', tag: `${type}-${clubId ?? ''}` });
    await Promise.allSettled(subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: 24 * 3600 });
      } catch (e) {
        // Abonnement expiré ou révoqué : on le supprime
        if (e.statusCode === 404 || e.statusCode === 410) await query('DELETE FROM push_subscriptions WHERE id = $1', [s.id]);
        else console.warn('[push]', e.statusCode, e.body?.slice?.(0, 120));
      }
    }));
  }
  return ids.length;
}

// Ne jamais faire échouer une action à cause d'une notification
export function notifySafe(...args) {
  notify(...args).catch((e) => console.error('[notify]', e.message));
}

export const fmtWhen = (d) => new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris'
}).format(new Date(d));
