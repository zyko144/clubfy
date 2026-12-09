export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Valide req.body avec un schéma zod, renvoie les données propres
export function parse(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new HttpError(400, first?.message || 'Données invalides');
  }
  return r.data;
}

export function slugify(s) {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    .slice(0, 40) || 'club';
}

// Saison sportive courante (sept → août)
export function currentSeasonDates(now = new Date()) {
  const y = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1; // à partir de juillet = nouvelle saison
  return { label: `${y}-${y + 1}`, starts_on: `${y}-09-01`, ends_on: `${y + 1}-08-31` };
}
