import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { timeFr, toIso, TYPE_META, STATUS_META, dayKey } from '../lib/dates.js';
import { Icon } from './Icon.jsx';
import { Field } from './ui.jsx';

// Boutons de réponse présent / absent
export function RsvpButtons({ clubId, eventId, memberId, status, onChange, disabled, compact }) {
  const [busy, setBusy] = useState(false);
  async function answer(s) {
    if (busy || disabled) return;
    const next = s === status ? 'pending' : s;
    setBusy(true);
    try {
      await api.put(`/clubs/${clubId}/events/${eventId}/attendance/${memberId}`, { status: next });
      onChange?.(next);
    } catch (e) {
      window.alert(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`rsvp ${compact ? 'compact' : ''}`} role="group" aria-label="Réponse">
      <button className={`rsvp-btn yes ${status === 'present' ? 'on' : ''}`} onClick={(e) => { e.preventDefault(); answer('present'); }} disabled={disabled || busy}>
        <Icon name="check" size={15} stroke={2.6} />{!compact && 'Présent'}
      </button>
      <button className={`rsvp-btn no ${status === 'absent' ? 'on' : ''}`} onClick={(e) => { e.preventDefault(); answer('absent'); }} disabled={disabled || busy}>
        <Icon name="x" size={15} stroke={2.6} />{!compact && 'Absent'}
      </button>
    </div>
  );
}

export function AttendanceBar({ e }) {
  if (!e.convoked) return null;
  const pct = (n) => `${(n / e.convoked) * 100}%`;
  return (
    <div className="att">
      <div className="att-bar">
        <span style={{ width: pct(e.present), background: STATUS_META.present.color }} />
        <span style={{ width: pct(e.maybe), background: STATUS_META.maybe.color }} />
        <span style={{ width: pct(e.absent), background: STATUS_META.absent.color }} />
      </div>
      <span className="att-label"><strong>{e.present}</strong>/{e.convoked} présents{e.pending ? ` · ${e.pending} en attente` : ''}</span>
    </div>
  );
}

export function EventCard({ e, clubId, staff, onAnswered }) {
  const meta = TYPE_META[e.type];
  const started = new Date(e.starts_at) < new Date();
  const nav = useNavigate();
  const open = () => nav(`/c/${clubId}/planning/${e.id}`);
  return (
    <div role="link" tabIndex={0} className="event-card" style={{ '--type': meta.color }}
      onClick={(ev) => { if (!ev.target.closest('.rsvp')) open(); }}
      onKeyDown={(ev) => { if (ev.key === 'Enter' && ev.target === ev.currentTarget) open(); }}>
      <div className="event-time">
        <strong>{timeFr(e.starts_at)}</strong>
        {e.ends_at && <span>{timeFr(e.ends_at)}</span>}
      </div>
      <div className="event-body">
        <div className="event-top">
          <span className="type-tag">{meta.label}</span>
          {e.team_name && <span className="team-tag" style={{ '--t': e.team_color }}>{e.team_name}</span>}
        </div>
        <strong className="event-title">{e.type === 'match' && e.opponent ? `vs ${e.opponent}` : e.title}</strong>
        {(e.location || e.meet_at) && (
          <span className="muted small event-loc">
            {e.location}{e.location && e.meet_at ? ' · ' : ''}{e.meet_at && `RDV ${timeFr(e.meet_at)}`}
          </span>
        )}
        {staff ? <AttendanceBar e={e} /> : e.my?.length > 0 && (
          <div className="my-rsvp">
            {e.my.map((m) => (
              <div key={m.member_id} className="my-rsvp-row">
                <span className="small">{m.first_name}</span>
                <RsvpButtons clubId={clubId} eventId={e.id} memberId={m.member_id} status={m.status} disabled={started} compact={false}
                  onChange={(s) => onAnswered?.(e.id, m.member_id, s)} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const plus = (date, days) => {
  const d = new Date(`${date}T12:00`);
  d.setDate(d.getDate() + days);
  return dayKey(d);
};

export function EventForm({ clubId, teams, onDone, initialTeam }) {
  const tomorrow = dayKey(new Date(Date.now() + 86400_000));
  const [f, setF] = useState({
    type: 'training', title: '', team_id: initialTeam ?? teams[0]?.id ?? '', date: tomorrow,
    start: '18:00', end: '19:30', meet: '', location: '', opponent: '', notes: '', repeat: false, until: plus(tomorrow, 56)
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const weeks = f.repeat && f.until > f.date
    ? Math.min(40, Math.floor((new Date(`${f.until}T12:00`) - new Date(`${f.date}T12:00`)) / (7 * 86400_000)))
    : 0;

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const r = await api.post(`/clubs/${clubId}/events`, {
        type: f.type,
        title: f.title,
        team_id: f.team_id ? Number(f.team_id) : null,
        starts_at: toIso(f.date, f.start),
        ends_at: f.end ? toIso(f.date, f.end) : null,
        meet_at: f.meet ? toIso(f.date, f.meet) : null,
        location: f.location,
        opponent: f.opponent,
        notes: f.notes,
        repeat_weeks: weeks
      });
      onDone?.(r);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="stack">
      <div className="segmented">
        {Object.entries(TYPE_META).map(([k, m]) => (
          <button type="button" key={k} className={f.type === k ? 'on' : ''} onClick={() => setF({ ...f, type: k })}>{m.label}</button>
        ))}
      </div>
      <div className="row2">
        <Field label="Équipe">
          <select className="input" value={f.team_id} onChange={set('team_id')}>
            {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value="">Tout le club</option>
          </select>
        </Field>
        {f.type === 'match'
          ? <Field label="Adversaire"><input className="input" value={f.opponent} onChange={set('opponent')} placeholder="ex : FC Clichy" /></Field>
          : <Field label="Titre (optionnel)"><input className="input" value={f.title} onChange={set('title')} placeholder={TYPE_META[f.type].label} /></Field>}
      </div>
      <Field label="Date"><input className="input" type="date" value={f.date} onChange={set('date')} required /></Field>
      <div className="row3">
        <Field label="Début"><input className="input" type="time" value={f.start} onChange={set('start')} required /></Field>
        <Field label="Fin"><input className="input" type="time" value={f.end} onChange={set('end')} /></Field>
        <Field label="Rendez-vous"><input className="input" type="time" value={f.meet} onChange={set('meet')} /></Field>
      </div>
      <Field label="Lieu"><input className="input" value={f.location} onChange={set('location')} placeholder="ex : Stade Bauer, terrain 2" /></Field>
      <Field label="Infos (optionnel)"><textarea className="input textarea" value={f.notes} onChange={set('notes')} placeholder="ex : prévoir chasubles, gourde" rows={2} /></Field>

      <label className="switch-row">
        <input type="checkbox" checked={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.checked })} />
        <span className="switch" />
        <span>Répéter chaque semaine</span>
      </label>
      {f.repeat && (
        <Field label="Jusqu'au" hint={`${weeks + 1} séance${weeks ? 's' : ''} créée${weeks ? 's' : ''}`}>
          <input className="input" type="date" value={f.until} min={f.date} onChange={set('until')} />
        </Field>
      )}

      {f.team_id && <p className="muted small">Les joueurs de l'équipe seront convoqués automatiquement.</p>}
      {error && <div className="alert">{error}</div>}
      <button className="btn primary lg" disabled={busy}>{busy ? 'Création…' : weeks ? `Créer ${weeks + 1} séances` : 'Créer'}</button>
    </form>
  );
}
