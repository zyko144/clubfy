import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api, age } from '../lib/api.js';
import { Icon } from '../components/Icon.jsx';
import { Avatar, Empty, Field, PageHead, Sheet, Spinner } from '../components/ui.jsx';
import { RequestsBanner, JoinCodeCard } from './JoinRequests.jsx';

const EMPTY = { first_name: '', last_name: '', birth_date: '', email: '', phone: '', license_no: '', team_ids: [] };

export default function Members() {
  const { data, reload: reloadClub, clubId, role } = useOutletContext();
  const [members, setMembers] = useState(null);
  const [q, setQ] = useState('');
  const [team, setTeam] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isAdmin = role === 'admin';

  const load = useCallback(async () => {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (team) p.set('team', team);
    const d = await api.get(`/clubs/${clubId}/members?${p}`);
    setMembers(d.members);
  }, [clubId, q, team]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const toggleTeam = (id) => setForm((f) => ({ ...f, team_ids: f.team_ids.includes(id) ? f.team_ids.filter((x) => x !== id) : [...f.team_ids, id] }));

  async function submit(e, again = false) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post(`/clubs/${clubId}/members`, form);
      await Promise.all([load(), reloadClub()]);
      setForm(again ? { ...EMPTY, team_ids: form.team_ids } : EMPTY);
      if (!again) setOpen(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead
        title="Membres"
        subtitle={members ? `${members.length} membre${members.length > 1 ? 's' : ''}` : ' '}
        action={isAdmin && <button className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" size={18} /> Membre</button>}
      />

      {isAdmin && <RequestsBanner count={data.stats?.join_pending} clubId={clubId} />}

      <div className="toolbar">
        <label className="search">
          <Icon name="search" size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un membre" aria-label="Rechercher" />
        </label>
        <div className="filter-chips">
          <button className={!team ? 'on' : ''} onClick={() => setTeam('')}>Tous</button>
          {data.teams.map((t) => (
            <button key={t.id} className={team === String(t.id) ? 'on' : ''} onClick={() => setTeam(String(t.id))}>{t.name}</button>
          ))}
        </div>
      </div>

      {!members ? <Spinner /> : members.length === 0 ? (
        q || team ? <Empty icon="search" title="Aucun résultat" /> :
          <>
            <Empty icon="users" title="Aucun membre" text="Partage le code du club : joueurs et parents envoient leur demande depuis l’appli. Tu peux aussi les ajouter toi-même."
              action={isAdmin && <button className="btn primary" onClick={() => setOpen(true)}>Ajouter un membre</button>} />
            {isAdmin && <JoinCodeCard code={data.club.join_code} clubName={data.club.name} />}
          </>
      ) : (
        <ul className="card member-list">
          {members.map((m) => (
            <li key={m.id}>
              <Link to={String(m.id)}>
                <Avatar first={m.first_name} last={m.last_name} color={m.teams[0]?.color} />
                <div className="grow">
                  <strong>{m.first_name} {m.last_name}</strong>
                  <span className="muted small">
                    {[m.birth_date && `${age(m.birth_date)} ans`, m.teams.map((t) => t.name).join(', ') || 'Sans équipe'].filter(Boolean).join(' · ')}
                  </span>
                </div>
                {m.has_account || m.guardians ? (
                  <span className="pill ok">Connecté</span>
                ) : (
                  <span className="pill">À inviter</span>
                )}
                <Icon name="chevron" size={18} />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title="Nouveau membre">
        <form onSubmit={submit} className="stack">
          <div className="row2">
            <Field label="Prénom"><input className="input" value={form.first_name} onChange={set('first_name')} autoFocus /></Field>
            <Field label="Nom"><input className="input" value={form.last_name} onChange={set('last_name')} /></Field>
          </div>
          <div className="row2">
            <Field label="Date de naissance"><input className="input" type="date" value={form.birth_date} onChange={set('birth_date')} /></Field>
            <Field label="N° de licence"><input className="input" value={form.license_no} onChange={set('license_no')} placeholder="Optionnel" /></Field>
          </div>
          <div className="row2">
            <Field label="E-mail"><input className="input" type="email" value={form.email} onChange={set('email')} placeholder="Optionnel" /></Field>
            <Field label="Téléphone"><input className="input" type="tel" value={form.phone} onChange={set('phone')} placeholder="Optionnel" /></Field>
          </div>
          {data.teams.length > 0 && (
            <Field label="Équipes">
              <div className="chips">
                {data.teams.map((t) => (
                  <button type="button" key={t.id} className={`chip-toggle ${form.team_ids.includes(t.id) ? 'on' : ''}`} onClick={() => toggleTeam(t.id)}>
                    {form.team_ids.includes(t.id) && <Icon name="check" size={14} stroke={2.6} />}{t.name}
                  </button>
                ))}
              </div>
            </Field>
          )}
          {error && <div className="alert">{error}</div>}
          <div className="row-actions">
            <button type="button" className="btn soft" disabled={busy || !form.first_name || !form.last_name} onClick={(e) => submit(e, true)}>Ajouter + suivant</button>
            <button className="btn primary grow" disabled={busy || !form.first_name || !form.last_name}>Ajouter</button>
          </div>
        </form>
      </Sheet>
    </>
  );
}
