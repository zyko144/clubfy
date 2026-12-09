import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { api } from '../lib/api.js';
import { Icon } from '../components/Icon.jsx';
import { Avatar, Empty, Field, PageHead, Sheet, Spinner } from '../components/ui.jsx';

export const timeAgo = (d) => {
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 3600) return `il y a ${Math.max(1, Math.floor(s / 60))} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
};

export function AnnouncementCard({ a, canManage, onPin, onDelete }) {
  return (
    <article className={`card ann ${a.pinned ? 'pinned' : ''}`}>
      <header className="ann-head">
        <Avatar first={a.author_first_name} last={a.author_last_name} size={36} />
        <div className="grow">
          <strong>{a.author_first_name} {a.author_last_name}</strong>
          <span className="muted tiny">{a.author_title ? `${a.author_title} · ` : ''}{timeAgo(a.created_at)}</span>
        </div>
        {a.pinned && <span className="pill ok"><Icon name="pin" size={12} /> Épinglé</span>}
        {a.team_name && <span className="team-tag" style={{ '--t': a.team_color }}>{a.team_name}</span>}
      </header>
      <h3 className="ann-title">{a.title}</h3>
      <p className="ann-body">{a.body}</p>
      {canManage && (
        <footer className="ann-actions">
          <button className="btn ghost sm" onClick={() => onPin(a)}>{a.pinned ? 'Désépingler' : 'Épingler'}</button>
          <button className="btn ghost sm danger-text" onClick={() => onDelete(a)}>Supprimer</button>
        </footer>
      )}
    </article>
  );
}

export default function News() {
  const { data, clubId, role } = useOutletContext();
  const staff = role !== 'member';
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: '', body: '', team_id: '', pinned: false });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');

  const load = useCallback(() => api.get(`/clubs/${clubId}/announcements`).then((d) => setList(d.announcements)), [clubId]);
  useEffect(() => { load(); }, [load]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.post(`/clubs/${clubId}/announcements`, { ...f, team_id: f.team_id ? Number(f.team_id) : null });
      setOpen(false);
      setF({ title: '', body: '', team_id: '', pinned: false });
      setToast(r.notified ? `Annonce envoyée à ${r.notified} personne${r.notified > 1 ? 's' : ''}` : 'Annonce publiée');
      setTimeout(() => setToast(''), 2600);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const pin = async (a) => { await api.patch(`/clubs/${clubId}/announcements/${a.id}`, { pinned: !a.pinned }); load(); };
  const del = async (a) => { if (window.confirm('Supprimer cette annonce ?')) { await api.del(`/clubs/${clubId}/announcements/${a.id}`); load(); } };

  return (
    <>
      <PageHead title="Annonces" subtitle="Les infos du club"
        action={staff && <button className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" size={18} /> Annonce</button>} />

      {!list ? <Spinner /> : list.length === 0 ? (
        <Empty icon="megaphone" title="Aucune annonce"
          text={staff ? 'Tournoi, changement de terrain, assemblée générale… Toutes les familles sont prévenues d’un coup.' : 'Les infos du club apparaîtront ici.'}
          action={staff && <button className="btn primary" onClick={() => setOpen(true)}>Écrire une annonce</button>} />
      ) : (
        <div className="ann-list">
          {list.map((a) => <AnnouncementCard key={a.id} a={a} canManage={staff} onPin={pin} onDelete={del} />)}
        </div>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title="Nouvelle annonce">
        <form className="stack" onSubmit={submit}>
          <Field label="Pour qui ?">
            <select className="input" value={f.team_id} onChange={(e) => setF({ ...f, team_id: e.target.value })}>
              <option value="">Tout le club</option>
              {data.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="Titre"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="ex : Tournoi de Noël samedi" maxLength={120} /></Field>
          <Field label="Message"><textarea className="input textarea" rows={5} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="Les détails…" maxLength={4000} /></Field>
          <label className="switch-row">
            <input type="checkbox" checked={f.pinned} onChange={(e) => setF({ ...f, pinned: e.target.checked })} />
            <span className="switch" /><span>Épingler en haut</span>
          </label>
          <p className="muted small">Chaque destinataire reçoit une notification.</p>
          {error && <div className="alert">{error}</div>}
          <button className="btn primary lg" disabled={busy || f.title.trim().length < 2 || !f.body.trim()}>Publier</button>
        </form>
      </Sheet>
      {toast && <div className="toast"><Icon name="check" size={16} stroke={2.6} />{toast}</div>}
    </>
  );
}
