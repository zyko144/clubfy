import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { query } from '../db.js';
import { wrap, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireClubRole } from '../middleware/auth.js';
import { sniff, storeRaw, sendStored, removeStored } from '../lib/uploads.js';
import { notifySafe } from '../lib/notify.js';

const router = Router();
router.use('/clubs/:clubId/chat', requireAuth);
const MAX_MB = Number(process.env.UPLOAD_MAX_MB) || 10;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 } }).single('file');
const receive = (req, res, next) => upload(req, res, (err) => {
  if (err?.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, `Fichier trop lourd (${MAX_MB} Mo max)`));
  if (err) return next(new HttpError(400, 'Envoi du fichier impossible'));
  next();
});

const OFFICE = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };

// Formats acceptés dans la messagerie : liste blanche selon le contenu réel du fichier
function detect(file) {
  const base = sniff(file.buffer);
  if (base) return { ...base, kind: base.mime.startsWith('image/') ? 'image' : 'file' };
  const h = file.buffer.subarray(0, 16);
  const ext = (file.originalname?.split('.').pop() || '').toLowerCase();
  if (h[0] === 0x50 && h[1] === 0x4b && h[2] === 0x03 && h[3] === 0x04) {
    if (OFFICE[ext]) return { mime: OFFICE[ext], ext, kind: 'file' };
    return { mime: 'application/zip', ext: 'zip', kind: 'file' };
  }
  if (h[0] === 0x1a && h[1] === 0x45 && h[2] === 0xdf && h[3] === 0xa3) return { mime: 'audio/webm', ext: 'webm', kind: 'audio' };
  if (h.subarray(0, 4).toString('latin1') === 'OggS') return { mime: 'audio/ogg', ext: 'ogg', kind: 'audio' };
  if (h.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = h.subarray(8, 12).toString('latin1');
    if (/^M4A/.test(brand) || file.mimetype?.startsWith('audio/')) return { mime: 'audio/mp4', ext: 'm4a', kind: 'audio' };
    return { mime: 'video/mp4', ext: 'mp4', kind: 'file' };
  }
  if (h.subarray(0, 3).toString('latin1') === 'ID3' || (h[0] === 0xff && (h[1] & 0xe0) === 0xe0)) return { mime: 'audio/mpeg', ext: 'mp3', kind: 'audio' };
  return null;
}

// --- Qui voit quel salon
// club : tout le monde · staff : bureau + coachs · team : bureau, coachs et familles de l'équipe · group : membres choisis + bureau
const ACCESS = `(
  r.kind = 'club'
  OR (r.kind = 'staff' AND $ROLE IN ('coach','admin'))
  OR (r.kind = 'team' AND ($ROLE IN ('coach','admin') OR EXISTS (
        SELECT 1 FROM team_members tm JOIN members m ON m.id = tm.member_id
         WHERE tm.team_id = r.team_id AND NOT m.archived
           AND (m.user_id = $UID OR EXISTS (SELECT 1 FROM guardians g WHERE g.member_id = m.id AND g.user_id = $UID)))))
  OR (r.kind = 'group' AND ($ROLE = 'admin' OR EXISTS (SELECT 1 FROM chat_room_members rm WHERE rm.room_id = r.id AND rm.user_id = $UID)))
)`;
const access = (uidParam, roleParam) => ACCESS.replaceAll('$UID', uidParam).replaceAll('$ROLE', roleParam);

export async function ensureRooms(clubId) {
  await query(
    `INSERT INTO chat_rooms (club_id, kind, name, emoji) VALUES ($1, 'club', 'Tout le club', '📣'), ($1, 'staff', 'Bureau & coachs', '🧢')
     ON CONFLICT (club_id, kind) WHERE kind IN ('club','staff') DO NOTHING`, [clubId]);
  await query(
    `INSERT INTO chat_rooms (club_id, kind, team_id, name)
     SELECT t.club_id, 'team', t.id, t.name FROM teams t JOIN seasons s ON s.id = t.season_id AND s.is_current
      WHERE t.club_id = $1 AND NOT EXISTS (SELECT 1 FROM chat_rooms r WHERE r.kind = 'team' AND r.team_id = t.id)`, [clubId]);
  await query(`UPDATE chat_rooms r SET name = t.name FROM teams t WHERE r.team_id = t.id AND r.club_id = $1 AND r.name <> t.name`, [clubId]);
}

export async function postSystem(clubId, body) {
  try {
    await ensureRooms(clubId);
    await query(`INSERT INTO chat_messages (room_id, kind, body) SELECT id, 'system', $2 FROM chat_rooms WHERE club_id = $1 AND kind = 'club'`, [clubId, body]);
  } catch (e) { console.error('[chat] system', e.message); }
}

async function loadRoom(req) {
  const { rows: [room] } = await query(
    `SELECT r.* FROM chat_rooms r WHERE r.id = $1 AND r.club_id = $2 AND ${access('$3', '$4')}`,
    [req.params.roomId, req.clubId, req.userId, req.clubRole]);
  if (!room) throw new HttpError(404, 'Discussion introuvable');
  return room;
}

// Étiquette de chaque personne : rôle, équipe, « Parent de … » (pour bien se différencier)
async function people(clubId, userIds) {
  if (!userIds.length) return {};
  const { rows } = await query(
    `SELECT u.id, u.first_name, u.last_name, cr.role, cr.title,
            (SELECT string_agg(DISTINCT m.first_name, ', ') FROM guardians g JOIN members m ON m.id = g.member_id
              WHERE g.user_id = u.id AND m.club_id = $1 AND NOT m.archived) AS kids,
            (SELECT string_agg(DISTINCT t.name, ', ') FROM members m JOIN team_members tm ON tm.member_id = m.id JOIN teams t ON t.id = tm.team_id
              WHERE m.user_id = u.id AND m.club_id = $1) AS teams
       FROM users u LEFT JOIN club_roles cr ON cr.user_id = u.id AND cr.club_id = $1
      WHERE u.id = ANY($2::int[])`, [clubId, userIds]);
  const out = {};
  for (const p of rows) {
    let label = 'Ancien membre';
    if (p.role === 'admin') label = p.title || 'Bureau';
    else if (p.role === 'coach') label = p.teams ? `Coach ${p.teams}` : 'Coach';
    else if (p.role === 'member') label = p.kids ? `Parent de ${p.kids}` : p.teams ? `Joueur · ${p.teams}` : 'Membre';
    out[p.id] = { id: p.id, first_name: p.first_name, last_name: p.last_name, role: p.role ?? null, label };
  }
  return out;
}

const MSG_SELECT = `
  SELECT msg.id, msg.room_id, msg.user_id, msg.kind, msg.created_at, msg.updated_at, msg.pinned,
         (msg.deleted_at IS NOT NULL) AS deleted,
         CASE WHEN msg.deleted_at IS NULL THEN msg.body END AS body,
         CASE WHEN msg.deleted_at IS NULL THEN msg.file_mime END AS file_mime,
         CASE WHEN msg.deleted_at IS NULL THEN msg.file_name END AS file_name,
         CASE WHEN msg.deleted_at IS NULL THEN msg.file_size END AS file_size,
         msg.reply_to,
         (SELECT json_build_object('id', p.id, 'user_id', p.user_id, 'kind', p.kind, 'body', left(p.body, 140), 'deleted', p.deleted_at IS NOT NULL)
            FROM chat_messages p WHERE p.id = msg.reply_to) AS reply,
         COALESCE((SELECT json_agg(json_build_object('emoji', x.emoji, 'count', x.n, 'mine', x.mine) ORDER BY x.n DESC, x.emoji)
            FROM (SELECT emoji, count(*)::int AS n, bool_or(user_id = $UID) AS mine
                    FROM chat_reactions WHERE message_id = msg.id GROUP BY emoji) x), '[]') AS reactions
    FROM chat_messages msg`;

// ===== Salons
router.get('/clubs/:clubId/chat/rooms', requireClubRole('member'), wrap(async (req, res) => {
  await ensureRooms(req.clubId);
  const { rows } = await query(
    `SELECT r.id, r.kind, r.team_id, r.name, r.emoji, r.staff_write_only, t.color AS team_color,
            COALESCE(rd.muted, false) AS muted,
            (SELECT count(*)::int FROM chat_messages m WHERE m.room_id = r.id AND m.id > COALESCE(rd.last_read_id, 0)
                AND m.deleted_at IS NULL AND (m.user_id IS DISTINCT FROM $2) AND m.kind <> 'system') AS unread,
            (SELECT json_build_object('id', m.id, 'kind', m.kind, 'body', CASE WHEN m.deleted_at IS NULL THEN left(m.body, 90) END,
                    'deleted', m.deleted_at IS NOT NULL, 'created_at', m.created_at, 'user_id', m.user_id,
                    'first_name', u.first_name)
               FROM chat_messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.room_id = r.id ORDER BY m.id DESC LIMIT 1) AS last
       FROM chat_rooms r
       LEFT JOIN teams t ON t.id = r.team_id
       LEFT JOIN chat_reads rd ON rd.room_id = r.id AND rd.user_id = $2
      WHERE r.club_id = $1 AND ${access('$2', '$3')}
      ORDER BY CASE r.kind WHEN 'club' THEN 0 WHEN 'staff' THEN 1 WHEN 'team' THEN 2 ELSE 3 END, r.name`,
    [req.clubId, req.userId, req.clubRole]);
  res.json({ rooms: rows, can_create: req.clubRole !== 'member' });
}));

router.get('/clubs/:clubId/chat/unread', requireClubRole('member'), wrap(async (req, res) => {
  const { rows: [r] } = await query(
    `SELECT COALESCE(sum((SELECT count(*) FROM chat_messages m WHERE m.room_id = r.id AND m.id > COALESCE(rd.last_read_id, 0)
                 AND m.deleted_at IS NULL AND m.user_id IS DISTINCT FROM $2 AND m.kind <> 'system')), 0)::int AS unread
       FROM chat_rooms r LEFT JOIN chat_reads rd ON rd.room_id = r.id AND rd.user_id = $2
      WHERE r.club_id = $1 AND NOT COALESCE(rd.muted, false) AND ${access('$2', '$3')}`,
    [req.clubId, req.userId, req.clubRole]);
  res.json({ unread: r.unread });
}));

// Annuaire du club (pour créer un groupe)
router.get('/clubs/:clubId/chat/people', requireClubRole('coach'), wrap(async (req, res) => {
  const { rows } = await query('SELECT user_id FROM club_roles WHERE club_id = $1', [req.clubId]);
  const map = await people(req.clubId, rows.map((r) => r.user_id));
  res.json({ people: Object.values(map).sort((a, b) => a.first_name.localeCompare(b.first_name, 'fr')) });
}));

const groupSchema = z.object({
  name: z.string().trim().min(2, 'Donne un nom au groupe').max(50),
  emoji: z.string().trim().max(8).optional(),
  user_ids: z.array(z.number().int()).max(300).default([]),
  staff_write_only: z.boolean().optional()
});

router.post('/clubs/:clubId/chat/rooms', requireClubRole('coach'), wrap(async (req, res) => {
  const d = parse(groupSchema, req.body);
  const { rows: valid } = await query('SELECT user_id FROM club_roles WHERE club_id = $1 AND user_id = ANY($2::int[])', [req.clubId, [...d.user_ids, req.userId]]);
  const { rows: [room] } = await query(
    `INSERT INTO chat_rooms (club_id, kind, name, emoji, staff_write_only, created_by) VALUES ($1, 'group', $2, $3, $4, $5) RETURNING *`,
    [req.clubId, d.name, d.emoji || '💬', d.staff_write_only ?? false, req.userId]);
  for (const v of valid) await query('INSERT INTO chat_room_members (room_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [room.id, v.user_id]);
  const { rows: [me] } = await query('SELECT first_name FROM users WHERE id = $1', [req.userId]);
  await query(`INSERT INTO chat_messages (room_id, kind, body) VALUES ($1, 'system', $2)`, [room.id, `${me.first_name} a créé le groupe « ${d.name} »`]);
  res.status(201).json({ room });
}));

router.get('/clubs/:clubId/chat/rooms/:roomId', requireClubRole('member'), wrap(async (req, res) => {
  const room = await loadRoom(req);
  let memberIds;
  if (room.kind === 'club') memberIds = (await query('SELECT user_id FROM club_roles WHERE club_id = $1', [req.clubId])).rows;
  else if (room.kind === 'staff') memberIds = (await query(`SELECT user_id FROM club_roles WHERE club_id = $1 AND role IN ('admin','coach')`, [req.clubId])).rows;
  else if (room.kind === 'team') memberIds = (await query(
    `SELECT user_id FROM club_roles WHERE club_id = $1 AND role IN ('admin','coach')
     UNION SELECT m.user_id FROM team_members tm JOIN members m ON m.id = tm.member_id WHERE tm.team_id = $2 AND m.user_id IS NOT NULL AND NOT m.archived
     UNION SELECT g.user_id FROM team_members tm JOIN guardians g ON g.member_id = tm.member_id WHERE tm.team_id = $2`, [req.clubId, room.team_id])).rows;
  else memberIds = (await query(
    `SELECT user_id FROM chat_room_members WHERE room_id = $1 UNION SELECT user_id FROM club_roles WHERE club_id = $2 AND role = 'admin'`, [room.id, req.clubId])).rows;
  const ppl = await people(req.clubId, memberIds.map((r) => r.user_id));
  const { rows: [rd] } = await query('SELECT muted FROM chat_reads WHERE room_id = $1 AND user_id = $2', [room.id, req.userId]);
  const canWrite = !room.staff_write_only || req.clubRole !== 'member';
  res.json({
    room: { ...room, muted: rd?.muted ?? false },
    members: Object.values(ppl).sort((a, b) => (a.role === b.role ? a.first_name.localeCompare(b.first_name, 'fr') : ({ admin: 0, coach: 1 }[a.role] ?? 2) - ({ admin: 0, coach: 1 }[b.role] ?? 2))),
    can_write: canWrite,
    can_manage: req.clubRole === 'admin' || (room.kind === 'group' && room.created_by === req.userId)
  });
}));

router.patch('/clubs/:clubId/chat/rooms/:roomId', requireClubRole('member'), wrap(async (req, res) => {
  const room = await loadRoom(req);
  const d = parse(z.object({ muted: z.boolean().optional(), name: z.string().trim().min(2).max(50).optional(), emoji: z.string().max(8).optional(), staff_write_only: z.boolean().optional() }), req.body);
  if (d.muted !== undefined) {
    await query(`INSERT INTO chat_reads (room_id, user_id, muted) VALUES ($1,$2,$3) ON CONFLICT (room_id, user_id) DO UPDATE SET muted = EXCLUDED.muted`, [room.id, req.userId, d.muted]);
  }
  const manage = req.clubRole === 'admin' || (room.kind === 'group' && room.created_by === req.userId);
  if (d.name !== undefined || d.emoji !== undefined || d.staff_write_only !== undefined) {
    if (!manage) throw new HttpError(403, 'Réservé au bureau');
    await query(`UPDATE chat_rooms SET name = CASE WHEN kind = 'team' THEN name ELSE COALESCE($2, name) END, emoji = COALESCE($3, emoji),
                 staff_write_only = COALESCE($4, staff_write_only) WHERE id = $1`, [room.id, d.name ?? null, d.emoji ?? null, d.staff_write_only ?? null]);
  }
  res.json({ ok: true });
}));

router.delete('/clubs/:clubId/chat/rooms/:roomId', requireClubRole('coach'), wrap(async (req, res) => {
  const room = await loadRoom(req);
  if (room.kind !== 'group') throw new HttpError(400, 'Seuls les groupes créés peuvent être supprimés');
  if (req.clubRole !== 'admin' && room.created_by !== req.userId) throw new HttpError(403, 'Réservé au créateur du groupe');
  const { rows: files } = await query('SELECT file_path FROM chat_messages WHERE room_id = $1 AND file_path IS NOT NULL', [room.id]);
  await query('DELETE FROM chat_rooms WHERE id = $1', [room.id]);
  for (const f of files) await removeStored(f.file_path);
  res.json({ ok: true });
}));

// ===== Messages
router.get('/clubs/:clubId/chat/rooms/:roomId/messages', requireClubRole('member'), wrap(async (req, res) => {
  const room = await loadRoom(req);
  const after = Number(req.query.after) || 0;
  const before = Number(req.query.before) || 0;
  const since = req.query.since && !Number.isNaN(Date.parse(req.query.since)) ? req.query.since : null;
  const sel = MSG_SELECT.replaceAll('$UID', '$2');
  let rows;
  if (after) {
    ({ rows } = await query(`${sel} WHERE msg.room_id = $1 AND (msg.id > $3 OR ($4::timestamptz IS NOT NULL AND msg.updated_at > $4 AND msg.id >= $5))
                              ORDER BY msg.id LIMIT 200`, [room.id, req.userId, after, since, Number(req.query.from) || 0]));
  } else {
    ({ rows } = await query(`SELECT * FROM (${sel} WHERE msg.room_id = $1 ${before ? 'AND msg.id < $3' : ''} ORDER BY msg.id DESC LIMIT 50) x ORDER BY id`,
      before ? [room.id, req.userId, before] : [room.id, req.userId]));
  }
  const ids = new Set(rows.map((m) => m.user_id).filter(Boolean));
  rows.forEach((m) => m.reply?.user_id && ids.add(m.reply.user_id));
  const maxId = rows.reduce((a, m) => Math.max(a, Number(m.id)), 0);
  if (maxId) {
    await query(`INSERT INTO chat_reads (room_id, user_id, last_read_id) VALUES ($1,$2,$3)
                 ON CONFLICT (room_id, user_id) DO UPDATE SET last_read_id = GREATEST(chat_reads.last_read_id, EXCLUDED.last_read_id)`, [room.id, req.userId, maxId]);
  }
  let pinned = [];
  if (!after) ({ rows: pinned } = await query(`SELECT id, left(body, 120) AS body, kind, file_name FROM chat_messages WHERE room_id = $1 AND pinned AND deleted_at IS NULL ORDER BY id DESC LIMIT 3`, [room.id]));
  res.json({ messages: rows, people: await people(req.clubId, [...ids]), pinned, server_time: new Date().toISOString(), has_more: !after && rows.length === 50 });
}));

async function roomUsers(room) {
  let r;
  if (room.kind === 'club') r = await query('SELECT user_id FROM club_roles WHERE club_id = $1', [room.club_id]);
  else if (room.kind === 'staff') r = await query(`SELECT user_id FROM club_roles WHERE club_id = $1 AND role IN ('admin','coach')`, [room.club_id]);
  else if (room.kind === 'team') r = await query(
    `SELECT user_id FROM club_roles WHERE club_id = $1 AND role IN ('admin','coach')
     UNION SELECT m.user_id FROM team_members tm JOIN members m ON m.id = tm.member_id WHERE tm.team_id = $2 AND m.user_id IS NOT NULL
     UNION SELECT g.user_id FROM team_members tm JOIN guardians g ON g.member_id = tm.member_id WHERE tm.team_id = $2`, [room.club_id, room.team_id]);
  else r = await query(`SELECT user_id FROM chat_room_members WHERE room_id = $1 UNION SELECT user_id FROM club_roles WHERE club_id = $2 AND role = 'admin'`, [room.id, room.club_id]);
  return r.rows.map((x) => x.user_id);
}

router.post('/clubs/:clubId/chat/rooms/:roomId/messages', requireClubRole('member'), receive, wrap(async (req, res) => {
  const room = await loadRoom(req);
  if (room.staff_write_only && req.clubRole === 'member') throw new HttpError(403, 'Seuls le bureau et les coachs écrivent ici');
  const d = parse(z.object({ body: z.string().trim().max(4000).optional(), reply_to: z.coerce.number().int().optional() }), req.body);
  if (!d.body && !req.file) throw new HttpError(400, 'Message vide');
  let kind = 'text';
  let f = null;
  if (req.file) {
    const t = detect(req.file);
    if (!t) throw new HttpError(415, 'Format non accepté (photos, PDF, Word, Excel, audio, vidéo MP4)');
    kind = t.kind;
    f = await storeRaw(req.file.buffer, `chat/${req.clubId}`, t.ext, t.mime, req.file.originalname || (kind === 'audio' ? `vocal.${t.ext}` : undefined));
  }
  let replyTo = null;
  if (d.reply_to) {
    const { rows: [p] } = await query('SELECT id FROM chat_messages WHERE id = $1 AND room_id = $2', [d.reply_to, room.id]);
    replyTo = p?.id ?? null;
  }
  const { rows: [prev] } = await query('SELECT COALESCE(max(id), 0) AS id FROM chat_messages WHERE room_id = $1', [room.id]);
  const { rows: [m] } = await query(
    `INSERT INTO chat_messages (room_id, user_id, kind, body, file_path, file_mime, file_name, file_size, reply_to)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [room.id, req.userId, kind, d.body || null, f?.file_path ?? null, f?.mime ?? null, f?.original_name ?? null, f?.size_bytes ?? null, replyTo]);
  await query(`INSERT INTO chat_reads (room_id, user_id, last_read_id) VALUES ($1,$2,$3)
               ON CONFLICT (room_id, user_id) DO UPDATE SET last_read_id = GREATEST(chat_reads.last_read_id, EXCLUDED.last_read_id)`, [room.id, req.userId, m.id]);

  // Notification : seulement au premier message non lu (pas une alerte par message), sauf discussions en sourdine
  const all = (await roomUsers(room)).filter((u) => u !== req.userId);
  if (all.length) {
    const { rows: quiet } = await query(
      'SELECT user_id FROM chat_reads WHERE room_id = $1 AND user_id = ANY($2::int[]) AND (muted OR last_read_id < $3)', [room.id, all, prev.id]);
    const skip = new Set(quiet.map((q) => q.user_id));
    const { rows: [me] } = await query('SELECT first_name FROM users WHERE id = $1', [req.userId]);
    const preview = kind === 'text' ? d.body.slice(0, 120) : { image: '📷 Photo', file: `📎 ${f.original_name}`, audio: '🎤 Message vocal' }[kind];
    notifySafe(all.filter((u) => !skip.has(u)), { clubId: req.clubId, type: 'chat', title: `${room.emoji ?? '💬'} ${room.name}`, body: `${me.first_name} : ${preview}`, url: `/c/${req.clubId}/chat/${room.id}` });
  }
  const { rows: [full] } = await query(`${MSG_SELECT.replaceAll('$UID', '$2')} WHERE msg.id = $1`, [m.id, req.userId]);
  res.status(201).json({ message: full });
}));

async function loadMessage(req, room) {
  const { rows: [m] } = await query('SELECT * FROM chat_messages WHERE id = $1 AND room_id = $2', [req.params.msgId, room.id]);
  if (!m) throw new HttpError(404, 'Message introuvable');
  return m;
}

router.get('/clubs/:clubId/chat/rooms/:roomId/messages/:msgId/file', requireClubRole('member'), wrap(async (req, res) => {
  const room = await loadRoom(req);
  const m = await loadMessage(req, room);
  if (!m.file_path || m.deleted_at) throw new HttpError(404, 'Fichier introuvable');
  const inline = /^(image|audio|video)\//.test(m.file_mime) || m.file_mime === 'application/pdf';
  await sendStored(res, { file_path: m.file_path, mime: m.file_mime, original_name: m.file_name || 'fichier' }, { download: !inline || req.query.dl === '1' });
}));

router.post('/clubs/:clubId/chat/rooms/:roomId/messages/:msgId/react', requireClubRole('member'), wrap(async (req, res) => {
  const room = await loadRoom(req);
  const m = await loadMessage(req, room);
  const { emoji } = parse(z.object({ emoji: z.enum(['👍', '❤️', '😂', '🔥', '👏', '😮', '🙏', '⚽']) }), req.body);
  const del = await query('DELETE FROM chat_reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3', [m.id, req.userId, emoji]);
  if (!del.rowCount) await query('INSERT INTO chat_reactions (message_id, user_id, emoji) VALUES ($1,$2,$3)', [m.id, req.userId, emoji]);
  await query('UPDATE chat_messages SET updated_at = now() WHERE id = $1', [m.id]);
  res.json({ ok: true });
}));

router.post('/clubs/:clubId/chat/rooms/:roomId/messages/:msgId/pin', requireClubRole('coach'), wrap(async (req, res) => {
  const room = await loadRoom(req);
  const m = await loadMessage(req, room);
  await query('UPDATE chat_messages SET pinned = NOT pinned, updated_at = now() WHERE id = $1', [m.id]);
  res.json({ ok: true });
}));

router.delete('/clubs/:clubId/chat/rooms/:roomId/messages/:msgId', requireClubRole('member'), wrap(async (req, res) => {
  const room = await loadRoom(req);
  const m = await loadMessage(req, room);
  if (m.user_id !== req.userId && req.clubRole !== 'admin') throw new HttpError(403, 'Tu ne peux supprimer que tes messages');
  await query('UPDATE chat_messages SET deleted_at = now(), updated_at = now(), pinned = false, body = NULL, file_path = NULL WHERE id = $1', [m.id]);
  if (m.file_path) await removeStored(m.file_path);
  res.json({ ok: true });
}));

export default router;
