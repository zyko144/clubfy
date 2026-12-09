const nf = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const nf0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

export const eur = (cents) => nf.format((cents ?? 0) / 100);
export const eurShort = (cents) => ((cents ?? 0) % 100 === 0 ? nf0 : nf).format((cents ?? 0) / 100);

// "180", "180,50", "180.5" -> 18050
export function toCents(v) {
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

export const remaining = (m) => (m.status === 'waived' ? 0 : Math.max(0, m.amount_cents - m.paid_cents));

export const METHODS = [
  ['cash', 'Espèces'], ['check', 'Chèque'], ['transfer', 'Virement'], ['card', 'Carte'],
  ['passsport', "Pass'Sport"], ['helloasso', 'HelloAsso'], ['other', 'Autre']
];
export const methodLabel = (k) => METHODS.find(([m]) => m === k)?.[1] ?? k;

export const PAY_STATUS = {
  paid: { label: 'Payé', cls: 'ok' },
  partial: { label: 'Partiel', cls: 'warn' },
  unpaid: { label: 'Non payé', cls: 'bad' },
  waived: { label: 'Exonéré', cls: '' }
};

export const isLate = (m) => ['unpaid', 'partial'].includes(m.status) && m.due_on && m.due_on < new Date().toISOString().slice(0, 10);
export const dateFr = (d) => (d ? new Date(`${d}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
