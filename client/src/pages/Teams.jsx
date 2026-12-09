import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api, COLORS } from '../lib/api.js';
import { Icon } from '../components/Icon.jsx';
import { Empty, Field, PageHead, Sheet } from '../components/ui.jsx';

export default function Teams() {
  const { data, reload, clubId, role } = useOutletContext();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', category: '', color: data.club.color });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isAdmin = role === 'admin';
  const canCreate = role !== 'member';

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post(`/clubs/${clubId}/teams`, form);
      await reload();
      setOpen(false);
      setForm({ name: '', category: '', color: data.club.color });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead
        title="Équipes"
        subtitle={`${data.teams.length} équipe${data.teams.length > 1 ? 's' : ''} · saison ${data.season?.label}`}
        action={canCreate && <button className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" size={18} /> Section</button>}
      />

      {data.teams.length === 0 ? (
        <Empty icon="shirt" title="Aucune équipe" text="Crée tes catégories (U11, Seniors, Loisirs…) pour organiser tes membres."
          action={canCreate && <button className="btn primary" onClick={() => setOpen(true)}>Créer une section</button>} />
      ) : (
        <div className="team-grid">
          {data.teams.map((t) => (
            <Link key={t.id} to={String(t.id)} className="team-card">
              <span className="team-band" style={{ background: t.color }} />
              <div className="team-card-body">
                <span className="team-dot lg" style={{ background: t.color }}>{t.name.slice(0, 3)}</span>
                <strong>{t.name}</strong>
                {t.category && t.category !== t.name && <span className="muted small">{t.category}</span>}
                <div className="team-meta">
                  <span><Icon name="users" size={15} /> {t.players}</span>
                  <span>Coach : {t.coaches || '—'}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title="Nouvelle équipe">
        <form onSubmit={submit} className="stack">
          <Field label="Nom"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ex : U13 B" autoFocus /></Field>
          <Field label="Catégorie (optionnel)"><input className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="ex : U13" /></Field>
          <Field label="Couleur">
            <div className="colors">
              {COLORS.map((c) => (
                <button type="button" key={c} className={`swatch ${form.color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setForm({ ...form, color: c })} aria-label={c}>
                  {form.color === c && <Icon name="check" size={16} stroke={3} />}
                </button>
              ))}
            </div>
          </Field>
          {error && <div className="alert">{error}</div>}
          <button className="btn primary lg" disabled={busy || !form.name.trim()}>Créer l'équipe</button>
        </form>
      </Sheet>
    </>
  );
}
