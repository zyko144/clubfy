async function request(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Erreur ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function upload(path, fields, file) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields ?? {})) if (v !== undefined && v !== null) fd.append(k, v);
  fd.append('file', file);
  const res = await fetch(`/api${path}`, { method: 'POST', credentials: 'include', body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
  return data;
}

// Réduit les grosses photos avant envoi (les PDF passent tels quels)
export function shrinkImage(file, max = 2200, quality = 0.85) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.5 * 1024 * 1024) return Promise.resolve(file);
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => resolve(b ? new File([b], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' }) : file), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

export const api = {
  upload,
  get: (p) => request('GET', p),
  post: (p, b) => request('POST', p, b ?? {}),
  patch: (p, b) => request('PATCH', p, b),
  put: (p, b) => request('PUT', p, b),
  del: (p) => request('DELETE', p)
};

export const SPORTS = [
  ['football', 'Football', '⚽'], ['basketball', 'Basket', '🏀'], ['handball', 'Handball', '🤾'],
  ['volleyball', 'Volley', '🏐'], ['rugby', 'Rugby', '🏉'], ['tennis', 'Tennis', '🎾'],
  ['judo', 'Judo', '🥋'], ['karate', 'Karaté', '🥋'], ['boxe', 'Boxe', '🥊'],
  ['natation', 'Natation', '🏊'], ['athletisme', 'Athlétisme', '🏃'], ['danse', 'Danse', '💃'],
  ['gym', 'Gym', '🤸'], ['autre', 'Autre', '🏅']
];
export const sportEmoji = (s) => SPORTS.find(([k]) => k === s)?.[2] ?? '🏅';

export const COLORS = ['#16a34a', '#2563eb', '#dc2626', '#f59e0b', '#7c3aed', '#0891b2', '#db2777', '#111827'];

export function age(birth) {
  if (!birth) return null;
  const b = new Date(birth);
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--;
  return a;
}

export const initials = (f = '', l = '') => `${f[0] ?? ''}${l[0] ?? ''}`.toUpperCase();
