const fmt = (opts) => new Intl.DateTimeFormat('fr-FR', opts);

export const timeFr = (d) => fmt({ hour: '2-digit', minute: '2-digit' }).format(new Date(d));
export const dayFr = (d) => fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(d));
export const shortDayFr = (d) => fmt({ weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(d));

export function dayKey(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

export function relativeDay(d) {
  const k = dayKey(d);
  const today = new Date();
  const tomorrow = new Date(Date.now() + 86400_000);
  if (k === dayKey(today)) return "Aujourd'hui";
  if (k === dayKey(tomorrow)) return 'Demain';
  const s = dayFr(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// "2026-12-10" + "17:30" (heure locale) -> ISO UTC
export const toIso = (date, time) => (date && time ? new Date(`${date}T${time}`).toISOString() : null);

export const TYPE_META = {
  training: { label: 'Entraînement', short: 'Entraîn.', color: '#16a34a' },
  match: { label: 'Match', short: 'Match', color: '#2563eb' },
  event: { label: 'Événement', short: 'Événement', color: '#7c3aed' }
};

export const STATUS_META = {
  present: { label: 'Présent', color: 'var(--ok)' },
  absent: { label: 'Absent', color: 'var(--danger)' },
  maybe: { label: 'Peut-être', color: 'var(--warn)' },
  pending: { label: 'En attente', color: 'var(--muted)' }
};
