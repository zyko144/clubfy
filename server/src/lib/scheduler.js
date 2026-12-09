import { query } from '../db.js';
import { notify, usersForMembers, fmtWhen } from './notify.js';

// Rappel la veille : événements qui commencent dans 20 à 28 h, une seule fois
async function eventReminders(fromHours = 20, toHours = 28) {
  const { rows: events } = await query(
    `UPDATE events SET reminder_sent_at = now()
      WHERE reminder_sent_at IS NULL AND starts_at BETWEEN now() + make_interval(hours => $1) AND now() + make_interval(hours => $2)
      RETURNING id, club_id, type, title, opponent, starts_at, meet_at, location`, [fromHours, toHours]);
  for (const e of events) {
    const { rows } = await query(`SELECT member_id, status FROM attendances WHERE event_id = $1 AND status IN ('pending','present','maybe')`, [e.id]);
    if (!rows.length) continue;
    const pending = rows.filter((r) => r.status === 'pending').map((r) => r.member_id);
    const going = rows.filter((r) => r.status !== 'pending').map((r) => r.member_id);
    const name = e.type === 'match' && e.opponent ? `Match vs ${e.opponent}` : e.title;
    const where = e.location ? ` · ${e.location}` : '';
    const meet = e.meet_at ? ` (RDV ${new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(e.meet_at))})` : '';
    const url = `/c/${e.club_id}/planning/${e.id}`;
    if (pending.length) {
      await notify(await usersForMembers(pending), { clubId: e.club_id, type: 'event_reminder', title: `⏰ Demain : ${name}`, body: `Tu n'as pas encore répondu. ${fmtWhen(e.starts_at)}${where}`, url });
    }
    if (going.length) {
      await notify(await usersForMembers(going), { clubId: e.club_id, type: 'event_reminder', title: `⏰ Demain : ${name}`, body: `${fmtWhen(e.starts_at)}${meet}${where}`, url });
    }
  }
  return events.length;
}

// Nettoyage des vieilles notifications lues
async function cleanup() {
  await query(`DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at < now() - interval '90 days'`);
}

export function startScheduler() {
  const tick = async () => {
    try {
      const n = await eventReminders();
      if (n) console.log(`[rappels] ${n} événement(s) rappelé(s)`);
      if (new Date().getMinutes() < 10) await cleanup();
    } catch (e) {
      console.error('[scheduler]', e.message);
    }
  };
  setTimeout(tick, 5000);
  return setInterval(tick, 10 * 60 * 1000); // toutes les 10 min
}

export { eventReminders, cleanup };
