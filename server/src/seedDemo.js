// Données de démo : npm run seed --prefix server
// ⚠️ Vide toutes les tables avant de remplir.
import { ensureRooms } from './routes/chat.js';
import bcrypt from 'bcryptjs';
import { pool } from './db.js';
import { storeBuffer } from './lib/uploads.js';
import { ID_FRONT, ID_BACK, ID_FRONT_2 } from './demoAssets.js';

const PASSWORD = 'clubly123';
const DAY = 86400_000;
const q = (t, p) => pool.query(t, p);
const one = async (t, p) => (await q(t, p)).rows[0];

// Date locale Paris "dans N jours à HH:MM" -> ISO
function at(days, hm) {
  const d = new Date(Date.now() + days * DAY);
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d);
  const offset = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Paris', timeZoneName: 'shortOffset' })
    .formatToParts(d).find((p) => p.type === 'timeZoneName').value.replace('GMT', '') || '+0';
  const [h, m = '00'] = offset.replace('+', '').split(':');
  const sign = offset.startsWith('-') ? '-' : '+';
  return new Date(`${ymd}T${hm}:00${sign}${String(Math.abs(Number(h))).padStart(2, '0')}:${m.padStart(2, '0')}`).toISOString();
}
const nextWeekday = (wd) => { const now = new Date(); return ((wd - now.getDay() + 7) % 7) || 7; }; // 0 = dimanche

export async function seedDemo() {
  console.log('Remise à zéro…');
  // Schéma explicite (DB_SCHEMA) : on ne vide jamais les tables d'une autre appli
  const S = (process.env.DB_SCHEMA || 'public').replace(/[^a-z0-9_]/gi, '');
  const tables = ['chat_reactions', 'chat_reads', 'chat_room_members', 'chat_messages', 'chat_rooms', 'notifications', 'push_subscriptions', 'announcements', 'documents', 'club_verification_docs', 'payments', 'memberships',
    'attendances', 'events', 'join_requests', 'invitations', 'team_members', 'guardians', 'members', 'teams', 'seasons', 'club_roles', 'clubs', 'users', 'stored_files'];
  await q(`TRUNCATE ${tables.map((t) => `"${S}"."${t}"`).join(', ')} RESTART IDENTITY CASCADE`);

  const hash = await bcrypt.hash(PASSWORD, 10);
  const user = (email, f, l, type, admin = false) =>
    one('INSERT INTO users (email, password_hash, first_name, last_name, account_type, is_platform_admin) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [email, hash, f, l, type, admin]);

  const pres = await user('president@clubly.test', 'Ath', 'Diallo', 'manager');
  const coach = await user('coach@clubly.test', 'Mehdi', 'Saidi', 'coach');
  const parent = await user('parent@clubly.test', 'Nadia', 'Benali', 'player');
  const parent2 = await user('parent2@clubly.test', 'Julien', 'Martin', 'player');
  await user('admin@clubly.test', 'Sarah', 'Clubly', 'manager', true);
  const newParent = await user('nouveau@clubly.test', 'Fatou', 'Ndiaye', 'player');
  const newPlayer = await user('joueur@clubly.test', 'Kevin', 'Roux', 'player');

  // Club vérifié
  const club = await one(
    `INSERT INTO clubs (name, slug, sport, city, color, created_by, join_code, verification_status, legal_name, rna, siret, president_name, submitted_at, verified_at)
     VALUES ('AS Saint-Ouen Football','as-saint-ouen-football','football','Saint-Ouen','#16a34a',$1,'ASO931','approved',
             'Association Sportive de Saint-Ouen','W931234567','73282932000074','Ath Diallo', now() - interval '3 days', now() - interval '2 days') RETURNING id`, [pres.id]);
  const C = club.id;
  await q(`INSERT INTO club_roles (club_id, user_id, role, title) VALUES ($1,$2,'admin','Président'), ($1,$3,'coach','Entraîneur U13'), ($1,$4,'member',NULL), ($1,$5,'member',NULL)`,
    [C, pres.id, coach.id, parent.id, parent2.id]);

  const y = new Date().getMonth() >= 6 ? new Date().getFullYear() : new Date().getFullYear() - 1;
  const season = await one(`INSERT INTO seasons (club_id, label, starts_on, ends_on, is_current) VALUES ($1,$2,$3,$4,true) RETURNING id`,
    [C, `${y}-${y + 1}`, `${y}-09-01`, `${y + 1}-08-31`]);

  const teams = {};
  for (const [name, color] of [['U9', '#f59e0b'], ['U11', '#2563eb'], ['U13', '#16a34a'], ['Seniors', '#7c3aed']]) {
    teams[name] = (await one('INSERT INTO teams (club_id, season_id, name, category, color) VALUES ($1,$2,$3,$3,$4) RETURNING id', [C, season.id, name, color])).id;
  }

  // Membres
  const people = [
    ['Yanis', 'Benali', `${y - 12}-05-02`, 'U13'], ['Léo', 'Martin', `${y - 12}-11-03`, 'U13'], ['Adam', 'Kone', `${y - 12}-02-11`, 'U13'],
    ['Lina', 'Petit', `${y - 12}-07-21`, 'U13'], ['Noah', 'Garcia', `${y - 12}-09-30`, 'U13'], ['Sami', 'Haddad', `${y - 13}-12-14`, 'U13'],
    ['Inès', 'Moreau', `${y - 10}-09-12`, 'U11'], ['Rayan', 'Diop', `${y - 10}-03-08`, 'U11'], ['Emma', 'Laurent', `${y - 10}-06-19`, 'U11'],
    ['Sofiane', 'Haddad', `${y - 8}-01-20`, 'U9'], ['Lucas', 'Bernard', `${y - 8}-04-27`, 'U9'],
    ['Karim', 'Traoré', '1994-03-15', 'Seniors'], ['Thomas', 'Roux', '1998-08-02', 'Seniors'], ['Moussa', 'Camara', '1996-11-23', 'Seniors']
  ];
  const M = {};
  for (const [f, l, b, t] of people) {
    const m = await one(`INSERT INTO members (club_id, first_name, last_name, birth_date, license_no) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [C, f, l, b, String(2500000 + Math.floor(Math.random() * 99999))]);
    M[f] = m.id;
    await q('INSERT INTO team_members (team_id, member_id) VALUES ($1,$2)', [teams[t], m.id]);
  }
  // Coach = fiche avec compte, encadrant U13
  const coachMember = await one(`INSERT INTO members (club_id, user_id, first_name, last_name, birth_date) VALUES ($1,$2,'Mehdi','Saidi','1990-02-10') RETURNING id`, [C, coach.id]);
  await q(`INSERT INTO team_members (team_id, member_id, role) VALUES ($1,$2,'coach')`, [teams.U13, coachMember.id]);
  // Parents
  await q(`INSERT INTO guardians (member_id, user_id) VALUES ($1,$3), ($2,$4)`, [M.Yanis, M['Léo'], parent.id, parent2.id]);

  // Planning : entraînements mardi + jeudi (U13), mercredi (U9/U11), match samedi
  const convoke = (eventId, teamId) => q(
    `INSERT INTO attendances (event_id, member_id) SELECT $1, member_id FROM team_members WHERE team_id = $2 AND role = 'player' ON CONFLICT DO NOTHING`, [eventId, teamId]);
  const event = async (teamId, type, title, days, start, end, extra = {}) => {
    const e = await one(`INSERT INTO events (club_id, team_id, type, title, starts_at, ends_at, meet_at, location, opponent, notes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [C, teamId, type, title, at(days, start), end ? at(days, end) : null, extra.meet ? at(days, extra.meet) : null,
        extra.location ?? 'Stade Bauer, terrain 2', extra.opponent ?? null, extra.notes ?? null]);
    await convoke(e.id, teamId);
    return e.id;
  };
  const firstTue = nextWeekday(2), firstThu = nextWeekday(4), firstWed = nextWeekday(3), firstSat = nextWeekday(6);
  const u13Events = [];
  for (let w = 0; w < 6; w++) {
    u13Events.push(await event(teams.U13, 'training', 'Entraînement', firstTue + w * 7, '18:00', '19:30', { notes: w === 0 ? 'Prévoir chasubles et gourde' : null }));
    u13Events.push(await event(teams.U13, 'training', 'Entraînement', firstThu + w * 7, '18:00', '19:30'));
    await event(teams.U11, 'training', 'Entraînement', firstWed + w * 7, '14:00', '15:30', { location: 'Gymnase Pablo Neruda' });
    await event(teams.U9, 'training', 'Entraînement', firstWed + w * 7, '15:45', '17:00', { location: 'Gymnase Pablo Neruda' });
    await event(teams.Seniors, 'training', 'Entraînement', firstThu + w * 7, '20:00', '21:30');
  }
  const match = await event(teams.U13, 'match', 'Match', firstSat, '14:30', '16:00', { meet: '13:45', location: 'Stade Racine, Clichy', opponent: 'FC Clichy' });
  await event(teams.Seniors, 'match', 'Match', firstSat + 1, '15:00', '17:00', { meet: '14:00', location: 'Stade Bauer', opponent: 'Red Star B' });
  await q(`INSERT INTO events (club_id, type, title, starts_at, ends_at, location, notes) VALUES ($1,'event','Tournoi de Noël',$2,$3,'Stade Bauer','Ouvert à toutes les catégories, buvette sur place.')`,
    [C, at(firstSat + 7, '09:00'), at(firstSat + 7, '17:00')]);

  // Réponses déjà données
  const answer = (e, m, s, by) => q(`UPDATE attendances SET status = $3, responded_by = $4, responded_at = now() WHERE event_id = $1 AND member_id = $2`, [e, m, s, by]);
  for (const [m, s] of [['Léo', 'present'], ['Adam', 'present'], ['Lina', 'absent'], ['Sami', 'present']]) await answer(u13Events[0], M[m], s, coach.id);
  for (const [m, s] of [['Léo', 'present'], ['Noah', 'maybe'], ['Adam', 'present']]) await answer(match, M[m], s, coach.id);

  // Cotisations
  const dueLate = `${y}-11-30`;
  const ms = {};
  for (const [f, , , t] of people) {
    const amount = t === 'Seniors' ? 22000 : 18000;
    ms[f] = (await one(`INSERT INTO memberships (club_id, season_id, member_id, amount_cents, due_on) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [C, season.id, M[f], amount, t === 'Seniors' ? `${y + 1}-01-31` : dueLate])).id;
  }
  const pay = (f, cents, method, ref = null) => q(
    `INSERT INTO payments (membership_id, amount_cents, method, reference, paid_on, recorded_by) VALUES ($1,$2,$3,$4, current_date - (random() * 40)::int, $5)`,
    [ms[f], cents, method, ref, pres.id]);
  await pay('Léo', 18000, 'check', 'n° 4471'); await pay('Adam', 5000, 'passsport', 'PS-2026-88');
  await pay('Adam', 13000, 'transfer'); await pay('Inès', 18000, 'cash'); await pay('Rayan', 9000, 'card');
  await pay('Lucas', 18000, 'helloasso'); await pay('Karim', 11000, 'transfer'); await pay('Thomas', 22000, 'card');
  await pay('Yanis', 8000, 'check', 'n° 1209');
  await q(`UPDATE memberships SET status = 'waived' WHERE id = $1`, [ms.Moussa]);
  await q(`UPDATE memberships m SET status = CASE WHEN m.status = 'waived' THEN 'waived'
             WHEN p.t >= m.amount_cents THEN 'paid' WHEN p.t > 0 THEN 'partial' ELSE 'unpaid' END
           FROM (SELECT ms.id, COALESCE(sum(pa.amount_cents), 0) t FROM memberships ms LEFT JOIN payments pa ON pa.membership_id = ms.id GROUP BY ms.id) p
           WHERE p.id = m.id`);

  // Documents (fichiers d'exemple)
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const doc = async (f, type, status, expires, by) => {
    const name = `${f}-${type}.pdf`;
    const stored = await storeBuffer(pdf, `documents/${C}`, name);
    await q(`INSERT INTO documents (club_id, member_id, type, file_path, original_name, mime, size_bytes, expires_on, status, uploaded_by)
             VALUES ($1,$2,$3,$4,$5,'application/pdf',$6,$7,$8,$9)`, [C, M[f], type, stored.file_path, name, pdf.length, expires, status, by]);
  };
  for (const f of ['Léo', 'Adam', 'Inès', 'Rayan', 'Lucas']) {
    await doc(f, 'health_questionnaire', 'valid', `${y + 1}-08-31`, pres.id);
    await doc(f, 'parental_authorization', 'valid', null, pres.id);
  }
  await doc('Karim', 'medical_certificate', 'valid', new Date(Date.now() + 18 * DAY).toISOString().slice(0, 10), pres.id);
  await doc('Thomas', 'medical_certificate', 'valid', `${y + 1}-06-30`, pres.id);
  await doc('Sami', 'health_questionnaire', 'pending', `${y + 1}-08-31`, parent2.id);

  // Demandes d'adhésion en attente (pièces FICTIVES)
  const jpg = (b64) => Buffer.from(b64, 'base64');
  const f1 = await storeBuffer(jpg(ID_FRONT), `join/${C}`, 'demo-fatou-recto.jpg');
  const b1 = await storeBuffer(jpg(ID_BACK), `join/${C}`, 'demo-fatou-verso.jpg');
  const f2 = await storeBuffer(jpg(ID_FRONT_2), `join/${C}`, 'demo-kevin-recto.jpg');
  const b2 = await storeBuffer(jpg(ID_BACK), `join/${C}`, 'demo-kevin-verso.jpg');
  await q(`INSERT INTO join_requests (club_id, user_id, requested_role, relation, child_first_name, child_last_name, child_birth_date, message, id_type, id_front_path, id_back_path, created_at, reason)
           VALUES ($1,$2,'member','parent','Aïcha','Ndiaye',$3,'Elle voudrait jouer en U11, merci !','id_card',$4,$5, now() - interval '2 hours','new')`,
    [C, newParent.id, `${y - 10}-05-17`, f1.file_path, b1.file_path]);
  await q(`INSERT INTO join_requests (club_id, user_id, requested_role, relation, message, id_type, id_front_path, id_back_path, created_at, reason)
           VALUES ($1,$2,'member','self','Je joue déjà en Seniors, je n’ai pas encore de compte.','id_card',$3,$4, now() - interval '30 minutes','returning')`,
    [C, newPlayer.id, f2.file_path, b2.file_path]);

  // Annonces
  await q(`INSERT INTO announcements (club_id, author_id, title, body, pinned, created_at) VALUES
    ($1,$2,'Tournoi de Noël','Samedi en 8, de 9h à 17h au stade Bauer. Toutes les catégories jouent, buvette sur place : on compte sur vous pour les gâteaux !', true, now() - interval '1 day'),
    ($1,$2,'Assemblée générale','L''AG aura lieu le 15 janvier à 19h au club-house. Ordre du jour : bilan, budget, élection du bureau.', false, now() - interval '4 days')`, [C, pres.id]);
  await q(`INSERT INTO announcements (club_id, team_id, author_id, title, body, created_at) VALUES ($1,$2,$3,'U13 : nouveaux maillots','Les maillots arrivent jeudi, distribution après l''entraînement.', now() - interval '2 days')`,
    [C, teams.U13, coach.id]);

  // Messagerie : salons par défaut + quelques échanges
  await ensureRooms(C);
  const room = async (kind, teamId) => (await one(`SELECT id FROM chat_rooms WHERE club_id = $1 AND kind = $2 ${teamId ? 'AND team_id = $3' : ''}`, teamId ? [C, kind, teamId] : [C, kind])).id;
  const clubRoom = await room('club');
  const u13Room = await room('team', teams.U13);
  const staffRoom = await room('staff');
  const say = (r, uid, body, mins, extra = {}) => one(
    `INSERT INTO chat_messages (room_id, user_id, kind, body, created_at, updated_at, pinned, reply_to) VALUES ($1,$2,$3,$4, now() - make_interval(mins => $5), now() - make_interval(mins => $5), $6, $7) RETURNING id`,
    [r, uid, uid ? 'text' : 'system', body, mins, extra.pinned ?? false, extra.reply ?? null]);
  await say(clubRoom, null, '👋 Bienvenue sur la messagerie du club', 3000);
  const m1 = await say(clubRoom, pres.id, 'Bonjour à tous ! Le tournoi de Noël approche : on cherche 4 bénévoles pour la buvette 🙏', 900, { pinned: true });
  const m2 = await say(clubRoom, parent.id, 'Je peux venir le matin avec un gâteau 🍰', 840, { reply: m1.id });
  await say(clubRoom, parent2.id, 'Présent l’après-midi pour la buvette 👍', 600);
  await say(clubRoom, coach.id, 'Merci à vous ! Les U13 jouent à 10h et 14h.', 120);
  await q(`INSERT INTO chat_reactions (message_id, user_id, emoji) VALUES ($1,$2,'❤️'), ($1,$3,'👍'), ($4,$2,'🙏')`, [m2.id, pres.id, coach.id, m1.id]);
  await say(u13Room, coach.id, 'Rappel : RDV 13h45 samedi à Clichy, maillot blanc et protège-tibias obligatoires ⚽', 300, { pinned: true });
  await say(u13Room, parent.id, 'Yanis sera là. Je peux emmener 2 enfants en voiture 🚗', 260);
  await say(u13Room, coach.id, 'Top merci Nadia !', 250);
  await say(staffRoom, pres.id, 'Point budget maillots jeudi après l’entraînement ?', 1500);
  await say(staffRoom, coach.id, 'OK pour moi', 1440);
  for (const [uid, r] of [[pres.id, clubRoom], [coach.id, clubRoom], [coach.id, u13Room], [pres.id, staffRoom], [coach.id, staffRoom]]) {
    await q(`INSERT INTO chat_reads (room_id, user_id, last_read_id) SELECT $1, $2, max(id) FROM chat_messages WHERE room_id = $1 ON CONFLICT DO NOTHING`, [r, uid]);
  }

  // Quelques notifications
  await q(`INSERT INTO notifications (user_id, club_id, type, title, body, url, created_at) VALUES
    ($1,$2,'event_new','📅 Convocation : Match vs FC Clichy','Samedi 14:30 · Stade Racine, Clichy. Réponds présent ou absent.',$3, now() - interval '3 hours'),
    ($1,$2,'announcement','📣 Tournoi de Noël','Samedi en 8, de 9h à 17h au stade Bauer…',$4, now() - interval '1 day'),
    ($1,$2,'payment_reminder','💶 Cotisation de Yanis','Il reste 100 € à régler. Merci !','/', now() - interval '2 days'),
    ($5,$2,'doc_pending','📄 Document à valider','Questionnaire de santé de Sami Haddad',$6, now() - interval '5 hours'),
    ($5,$2,'join_request','🙋 Nouvelle demande d’adhésion','Fatou Ndiaye pour Aïcha Ndiaye',$7, now() - interval '2 hours')`,
    [parent.id, C, `/c/${C}/planning/${match}`, `/c/${C}/news`, pres.id, `/c/${C}/documents`, `/c/${C}/requests`]);

  return {
    ok: true,
    password: PASSWORD,
    accounts: ['president@clubly.test', 'coach@clubly.test', 'parent@clubly.test', 'parent2@clubly.test', 'nouveau@clubly.test', 'joueur@clubly.test', 'admin@clubly.test']
  };
}

