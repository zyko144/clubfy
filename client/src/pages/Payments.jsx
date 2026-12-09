import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { api } from '../lib/api.js';
import { eur, eurShort, toCents, remaining, PAY_STATUS, isLate, methodLabel } from '../lib/money.js';
import { Icon } from '../components/Icon.jsx';
import { Avatar, Empty, Field, PageHead, Sheet, Spinner } from '../components/ui.jsx';
import MembershipSheet from '../components/MembershipSheet.jsx';

const FILTERS = [['', 'Tous'], ['unpaid', 'Non payés'], ['partial', 'Partiels'], ['late', 'En retard'], ['paid', 'Payés'], ['waived', 'Exonérés']];

export default function Payments() {
  const { data, clubId, reload: reloadClub } = useOutletContext();
  const [d, setD] = useState(null);
  const [status, setStatus] = useState('');
  const [team, setTeam] = useState('');
  const [openId, setOpenId] = useState(null);
  const [setup, setSetup] = useState(false);
  const [toast, setToast] = useState('');

  const load = useCallback(async () => {
    const p = new URLSearchParams();
    if (status) p.set('status', status);
    if (team) p.set('team', team);
    setD(await api.get(`/clubs/${clubId}/memberships?${p}`));
  }, [clubId, status, team]);

  useEffect(() => { load(); }, [load]);

  const flash = (t) => { setToast(t); setTimeout(() => setToast(''), 2500); };
  const changed = () => { load(); reloadClub(); };

  if (!d) return <Spinner />;
  const s = d.summary;
  const pct = s.expected_cents ? Math.min(100, Math.round((s.collected_cents / s.expected_cents) * 100)) : 0;
  const total = s.paid + s.partial + s.unpaid + s.waived;

  return (
    <>
      <PageHead
        title="Cotisations"
        subtitle={`Saison ${d.season.label}`}
        action={
          <div className="head-actions">
            {total > 0 && <a className="icon-btn" href={`/api/clubs/${clubId}/memberships/export.csv`} aria-label="Exporter en CSV" title="Exporter (Excel)"><Icon name="download" size={18} /></a>}
            <button className="btn primary" onClick={() => setSetup(true)}><Icon name="plus" size={18} /> Cotisations</button>
          </div>
        }
      />

      {total === 0 ? (
        <Empty icon="euro" title="Aucune cotisation"
          text="Définis le montant de la saison pour tout le club ou par équipe : chaque membre aura sa cotisation à suivre."
          action={<button className="btn primary" onClick={() => setSetup(true)}>Définir les cotisations</button>} />
      ) : (
        <>
          <section className="card treasury">
            <div className="treasury-main">
              <span className="muted small">Encaissé</span>
              <strong>{eurShort(s.collected_cents)}</strong>
              <span className="muted small">sur {eurShort(s.expected_cents)} attendus</span>
            </div>
            <div className="ring-wrap" aria-label={`${pct} % encaissé`}>
              <svg viewBox="0 0 80 80" width="84" height="84">
                <circle cx="40" cy="40" r="33" className="ring-bg" />
                <circle cx="40" cy="40" r="33" className="ring-fg" strokeDasharray={2 * Math.PI * 33} strokeDashoffset={2 * Math.PI * 33 * (1 - pct / 100)} />
              </svg>
              <span>{pct}%</span>
            </div>
            <div className="treasury-stats">
              <button onClick={() => setStatus('paid')}><strong className="c-ok">{s.paid}</strong><span>Payés</span></button>
              <button onClick={() => setStatus('partial')}><strong className="c-warn">{s.partial}</strong><span>Partiels</span></button>
              <button onClick={() => setStatus('unpaid')}><strong className="c-bad">{s.unpaid}</strong><span>Non payés</span></button>
              <button onClick={() => setStatus('late')}><strong className="c-bad">{s.late}</strong><span>En retard</span></button>
            </div>
            {s.by_method.length > 0 && (
              <div className="methods">
                {s.by_method.map((m) => <span key={m.method} className="pill">{methodLabel(m.method)} · {eurShort(m.cents)}</span>)}
              </div>
            )}
          </section>

          {s.without > 0 && (
            <button className="card notice-card as-button" onClick={() => setSetup(true)}>
              <Icon name="alert" />
              <p><strong>{s.without} membre{s.without > 1 ? 's' : ''}</strong> sans cotisation cette saison.</p>
              <Icon name="chevron" size={18} />
            </button>
          )}

          <div className="toolbar">
            <div className="filter-chips">
              {FILTERS.map(([k, l]) => <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}
            </div>
            {data.teams.length > 1 && (
              <select className="input sm-select" value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Équipe">
                <option value="">Toutes les équipes</option>
                {data.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            )}
          </div>

          {d.memberships.length === 0 ? <Empty icon="search" title="Personne ici" /> : (
            <ul className="card member-list pay-rows">
              {d.memberships.map((m) => {
                const left = remaining(m);
                const late = isLate(m);
                return (
                  <li key={m.id}>
                    <button onClick={() => setOpenId(m.id)}>
                      <Avatar first={m.first_name} last={m.last_name} color={m.teams[0]?.color} />
                      <div className="grow">
                        <strong>{m.first_name} {m.last_name}</strong>
                        <span className="muted small">{m.teams.map((t) => t.name).join(', ') || 'Sans équipe'}</span>
                      </div>
                      <div className="pay-amount">
                        <strong>{m.status === 'waived' ? '—' : left ? eur(left) : eur(m.amount_cents)}</strong>
                        <span className={`pill ${late ? 'bad' : PAY_STATUS[m.status].cls}`}>{late ? 'En retard' : PAY_STATUS[m.status].label}</span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <SetupSheet open={setup} onClose={() => setSetup(false)} clubId={clubId} teams={data.teams}
        onDone={(r) => { setSetup(false); flash(`${r.created} cotisation${r.created > 1 ? 's' : ''} créée${r.created > 1 ? 's' : ''}${r.updated ? `, ${r.updated} mise${r.updated > 1 ? 's' : ''} à jour` : ''}`); changed(); }} />

      <MembershipSheet clubId={clubId} membershipId={openId} clubName={data.club.name} seasonLabel={d.season.label}
        onClose={() => setOpenId(null)} onChanged={changed} />

      {toast && <div className="toast"><Icon name="check" size={16} stroke={2.6} />{toast}</div>}
    </>
  );
}

function SetupSheet({ open, onClose, clubId, teams, onDone }) {
  const [f, setF] = useState({ amount: '', team_id: '', due_on: '', update_existing: false });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const amount_cents = toCents(f.amount);
    if (amount_cents === null || f.amount === '') return setError('Montant invalide');
    setError('');
    setBusy(true);
    try {
      const r = await api.post(`/clubs/${clubId}/memberships/bulk`, {
        amount_cents, team_id: f.team_id ? Number(f.team_id) : null, due_on: f.due_on || null, update_existing: f.update_existing
      });
      setF({ amount: '', team_id: '', due_on: '', update_existing: false });
      onDone(r);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Définir les cotisations">
      <form onSubmit={submit} className="stack">
        <p className="muted small">Crée la cotisation de la saison pour chaque membre concerné. Les membres qui en ont déjà une ne sont pas touchés, sauf si tu coches la mise à jour.</p>
        <Field label="Pour qui ?">
          <select className="input" value={f.team_id} onChange={(e) => setF({ ...f, team_id: e.target.value })}>
            <option value="">Tout le club</option>
            {teams.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.players} joueur{t.players > 1 ? 's' : ''})</option>)}
          </select>
        </Field>
        <div className="row2">
          <Field label="Montant (€)"><input className="input" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" placeholder="ex : 180" autoFocus /></Field>
          <Field label="Échéance (optionnel)"><input className="input" type="date" value={f.due_on} onChange={(e) => setF({ ...f, due_on: e.target.value })} /></Field>
        </div>
        <label className="switch-row">
          <input type="checkbox" checked={f.update_existing} onChange={(e) => setF({ ...f, update_existing: e.target.checked })} />
          <span className="switch" />
          <span>Mettre à jour le montant des cotisations existantes</span>
        </label>
        {error && <div className="alert">{error}</div>}
        <button className="btn primary lg" disabled={busy || !f.amount}>Créer les cotisations</button>
      </form>
    </Sheet>
  );
}
