import multer from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { HttpError } from './http.js';
import { query } from '../db.js';

export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || './uploads');
// Stockage : 'disk' (local) ou 'db' (table stored_files : indispensable sur Vercel, disque éphémère)
const USE_DB = process.env.STORAGE === 'db';
const MAX_MB = Number(process.env.UPLOAD_MAX_MB) || 10;
const MAX = MAX_MB * 1024 * 1024;

// Fichier en mémoire, puis contrôle du contenu réel (pas seulement l'extension)
export const uploadOne = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX, files: 1 }
}).single('file');

// Express middleware wrapper avec messages clairs
export function receiveFile(req, res, next) {
  uploadOne(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, `Fichier trop lourd (${MAX_MB} Mo max)`));
    if (err) return next(new HttpError(400, 'Envoi du fichier impossible'));
    if (!req.file) return next(new HttpError(400, 'Aucun fichier reçu'));
    next();
  });
}

export function sniff(buf) {
  const head = buf.subarray(0, 16);
  if (head.subarray(0, 4).toString('latin1') === '%PDF') return { mime: 'application/pdf', ext: 'pdf' };
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (head.subarray(4, 8).toString('latin1') === 'ftyp' && /^(heic|heix|hevc|mif1|msf1)$/.test(head.subarray(8, 12).toString('latin1'))) return { mime: 'image/heic', ext: 'heic' };
  return null;
}

async function writeBlob(filePath, buffer, mime) {
  if (USE_DB) {
    await query('INSERT INTO stored_files (path, mime, data) VALUES ($1,$2,$3) ON CONFLICT (path) DO UPDATE SET data = EXCLUDED.data, mime = EXCLUDED.mime', [filePath, mime, buffer]);
    return;
  }
  await mkdir(path.dirname(path.join(UPLOAD_DIR, filePath)), { recursive: true });
  await writeFile(path.join(UPLOAD_DIR, filePath), buffer, { mode: 0o600 });
}

// Fichier déjà contrôlé par l'appelant (messagerie : formats en liste blanche)
export async function storeRaw(buffer, folder, ext, mime, originalName) {
  const name = `${crypto.randomUUID()}.${ext}`;
  const filePath = path.posix.join(folder, name);
  await writeBlob(filePath, buffer, mime);
  return { file_path: filePath, mime, size_bytes: buffer.length, original_name: (originalName || `fichier.${ext}`).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 120) };
}

// Utilisé par les données de démo
export async function storeBuffer(buffer, folder, name) {
  const type = sniff(buffer);
  const filePath = path.posix.join(folder, name);
  await writeBlob(filePath, buffer, type?.mime ?? 'application/octet-stream');
  return { file_path: filePath, mime: type?.mime ?? 'application/octet-stream', size_bytes: buffer.length, original_name: name };
}

export async function storeFile(file, folder) {
  const type = sniff(file.buffer);
  if (!type) throw new HttpError(415, 'Format non accepté (PDF, JPG, PNG, WEBP ou HEIC)');
  const name = `${crypto.randomUUID()}.${type.ext}`;
  await writeBlob(path.posix.join(folder, name), file.buffer, type.mime);
  return {
    file_path: path.posix.join(folder, name),
    mime: type.mime,
    size_bytes: file.size,
    original_name: (file.originalname || `document.${type.ext}`).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 120)
  };
}

export async function sendStored(res, row, { download = false } = {}) {
  res.setHeader('Content-Type', row.mime);
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(row.original_name)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  if (USE_DB) {
    const { rows: [f] } = await query('SELECT data FROM stored_files WHERE path = $1', [row.file_path]);
    if (!f) throw new HttpError(404, 'Fichier introuvable');
    return res.end(f.data);
  }
  const abs = path.resolve(UPLOAD_DIR, row.file_path);
  if (!abs.startsWith(UPLOAD_DIR + path.sep)) throw new HttpError(400, 'Chemin invalide');
  res.sendFile(abs);
}

export async function removeStored(filePath) {
  if (USE_DB) return query('DELETE FROM stored_files WHERE path = $1', [filePath]).catch(() => {});
  const abs = path.resolve(UPLOAD_DIR, filePath);
  if (abs.startsWith(UPLOAD_DIR + path.sep)) await unlink(abs).catch(() => {});
}
