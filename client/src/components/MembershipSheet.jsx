import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { eur, toCents, remaining, METHODS, methodLabel, PAY_STATUS, isLate, dateFr } from '../lib/money.js';
import { Icon } from './Icon.jsx';
import { Field, Sheet, Spinner } from './ui.jsx';

export default function MembershipSheet({ clubId, membershipId, clubName, seasonLabel, onClose, onChanged }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ amount: '', method: 'cash', reference: '', paid_on: new Date().toISOString().slice(0, 10) });
  const [busy, setBusy] = useState(false);
  const [editAmount, setEditAmount] = useState(null);
  const [reminded, setReminded] = useState(0);

  const load = useCallback(async () => {
    const r = await api.get(`/clubs/${clubId}/memberships/${membershipId}`);
    setD(r);
    setForm((f) => ({ ...f, amount: (remaining(r.membership) / 100).toString().replace('.', ',') }));
  }, [clubId, membershipId]);

  useEffect(() => { if (membershipId) { setD(null); setError(''); setEditAmount(null); setReminded(0); load(); } }, [membershipId, load]);

  async function run(fn) {
    setError('');
    setBusy(true);
    try {
      await fn();
      await load();
      onChanged?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const addPayment = (e) => {
    e.preventDefault();
    const amount_cents = toCents(form.amount);
    if (!amount_cents) return setError('Montant invalide');
    run(() => api.post(`/clubs/${clubId}/memberships/${membershipId}/payments`, { ...form, amount_cents }));
  };

  const m = d?.membership;
  const left = m ? remaining(m) : 0;

  function reminderText() {
    const due = m.due_on ? ` avant le ${dateFr(m.due_on)}` : '';
    return `Bonjour, petit rappel de ${clubName} : la cotisation ${seasonLabel} de ${m.first_name} n'est pas encore réglée (reste ${eur(left)}${due}). Merci beaucoup !`;
  }
  const emails = d?.contacts.map((c) => c.email).filter(Boolean) ?? [];
  const phone = d?.contacts.find((c) => c.phone)?.phone?.replace(/[^\d+]/g, '').replace(/^0/, '33');

  return (
    <Sheet open={Boolean(membershipId)} onClose={onClose} title={m ? `${m.first_name} ${m.last_name}` : 'Cotisation'}>
      {!d ? <Spinner /> : (
        <div className="stack">
          <div className="ms-head">
            <div>
              <span className="muted small">Cotisation {seasonLabel}</span>
              {editAmount === null ? (
                <strong className="ms-amount">{eur(m.amount_cents)}
                  <button className="icon-btn ghost sm" onClick={() => setEditAmount((m.amount_cents / 100).toString().replace('.', ','))} aria-label="Modifier le montant"><Icon name="edit" size={16} /></button>
                </strong>
              ) : (
                <form className="inline-add" onSubmit={(e) => { e.preventDefault(); const c = toCents(editAmount); if (c === null) return; run(async () => { await api.patch(`/clubs/${clubId}/memberships/${m.id}`, { amount_cents: c }); setEditAmount(null); }); }}>
                  <input className="input" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} inputMode="decimal" autoFocus aria-label="Montant" />
                  <button className="btn primary" disabled={busy}>OK</button>
                </form>
              )}
            </div>
            <span className={`pill ${isLate(m) ? 'bad' : PAY_STATUS[m.status].cls}`}>{isLate(m) ? 'En retard' : PAY_STATUS[m.status].label}</span>
          </div>

          {m.status !== 'waived' && (
            <div className="ms-progress">
              <div className="progress"><div style={{ width: `${Math.min(100, (m.paid_cents / (m.amount_cents || 1)) * 100)}%` }} /></div>
              <div className="ms-progress-legend">
                <span><strong>{eur(m.paid_cents)}</strong> payé</span>
                <span>{left ? <><strong>{eur(left)}</strong> restant</> : 'Soldé ✓'}</span>
              </div>
              {m.due_on && <span className="muted tiny">Échéance : {dateFr(m.due_on)}</span>}
            </div>
          )}

          {m.status !== 'waived' && left > 0 && (
            <form className="pay-form" onSubmit={addPayment}>
              <h3>Encaisser un paiement</h3>
              <div className="method-chips">
                {METHODS.map(([k, l]) => (
                  <button type="button" key={k} className={form.method === k ? 'on' : ''} onClick={() => setForm({ ...form, method: k })}>{l}</button>
                ))}
              </div>
              <div className="row2">
                <Field label="Montant (€)"><input className="input" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} inputMode="decimal" /></Field>
                <Field label="Date"><input className="input" type="date" value={form.paid_on} onChange={(e) => setForm({ ...form, paid_on: e.target.value })} /></Field>
              </div>
              {['check', 'transfer', 'passsport', 'other'].includes(form.method) && (
                <Field label={form.method === 'check' ? 'N° de chèque' : form.method === 'passsport' ? 'Code Pass’Sport' : 'Référence'}>
                  <input className="input" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="Optionnel" />
                </Field>
              )}
              <button className="btn primary lg" disabled={busy}>Enregistrer {toCents(form.amount) ? eur(toCents(form.amount)) : ''}</button>
            </form>
          )}

          {error && <div className="alert">{error}</div>}

          {d.payments.length > 0 && (
            <div>
              <h3 className="sub">Historique</h3>
              <ul className="pay-list">
                {d.payments.map((p) => (
                  <li key={p.id}>
                    <span className="pay-icon"><Icon name="euro" size={16} /></span>
                    <div className="grow">
                      <strong>{eur(p.amount_cents)}</strong>
                      <span className="muted small">{methodLabel(p.method)}{p.reference ? ` · ${p.reference}` : ''} · {dateFr(p.paid_on)}{p.recorded_by_name ? ` · par ${p.recorded_by_name}` : ''}</span>
                    </div>
                    <button className="icon-btn ghost sm" aria-label="Annuler ce paiement" disabled={busy}
                      onClick={() => window.confirm(`Annuler le paiement de ${eur(p.amount_cents)} ?`) && run(() => api.del(`/clubs/${clubId}/memberships/${m.id}/payments/${p.id}`))}>
                      <Icon name="trash" size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {left > 0 && (
            <div className="remind">
              <h3 className="sub">Relancer</h3>
              {d.contacts.length === 0 && <p className="muted small">Aucun parent connecté : invite la famille depuis la fiche du membre, ou copie le message.</p>}
              <div className="remind-actions">
                <button className="btn primary sm" disabled={busy || d.contacts.length === 0}
                  onClick={async () => { setBusy(true); setError(''); try { const r = await api.post(`/clubs/${clubId}/memberships/${m.id}/remind`); setReminded(r.notified); } catch (e) { setError(e.message); } finally { setBusy(false); } }}>
                  <Icon name="bell" size={15} /> {reminded ? `Envoyé ✓` : 'Notifier dans l’appli'}
                </button>
                <a className="btn soft sm" href={`https://wa.me/${phone ?? ''}?text=${encodeURIComponent(reminderText())}`} target="_blank" rel="noreferrer">WhatsApp</a>
                {emails.length > 0 && (
                  <a className="btn soft sm" href={`mailto:${emails.join(',')}?subject=${encodeURIComponent(`Cotisation ${seasonLabel} – ${clubName}`)}&body=${encodeURIComponent(reminderText())}`}>E-mail</a>
                )}
                <button className="btn ghost sm" onClick={() => navigator.clipboard?.writeText(reminderText())}><Icon name="copy" size={16} /> Copier le message</button>
              </div>
            </div>
          )}

          <div className="ms-footer">
            {m.status === 'waived'
              ? <button className="btn ghost sm" disabled={busy} onClick={() => run(() => api.patch(`/clubs/${clubId}/memberships/${m.id}`, { waived: false }))}>Annuler l'exonération</button>
              : m.paid_cents === 0 && <button className="btn ghost sm" disabled={busy} onClick={() => window.confirm(`Exonérer ${m.first_name} de cotisation cette saison ?`) && run(() => api.patch(`/clubs/${clubId}/memberships/${m.id}`, { waived: true }))}>Exonérer</button>}
          </div>
        </div>
      )}
    </Sheet>
  );
}
