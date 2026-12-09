import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { relativeDay, timeFr, TYPE_META, STATUS_META } from '../lib/dates.js';
import { Icon } from '../components/Icon.jsx';
import { Avatar, PageHead, Spinner } from '../components/ui.jsx';
import { AttendanceBar, RsvpButtons } from '../components/events.jsx';

const FILTERS = [['all', 'Tous'], ['present', 'Présents'], ['pending', 'En attente'], ['absent', 'Absents']];

export default function EventDetail() {
  const { eventId } = useParams();
  const { clubId, reload: reloadClub } = useOutletContext();
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');

  const load = useCallback(() => api.get(`/clubs/${clubId}/events/${eventId}`).then(setD).catch((e) => setError(e.message)), [clubId, eventId]);
  useEffect(() => { load(); }, [load]);

  async function remove() {
    if (!window.confirm('Supprimer cet événement ? Les réponses seront perdues.')) return;
    await api.del(`/clubs/${clubId}/events/${eventId}`);
    await reloadClub();
    nav(`/c/${clubId}/planning`);
  }

  if (error) return <div className="alert">{error}</div>;
  if (!d) return <Spinner />;
  const e = d.event;
  const meta = TYPE_META[e.type];
  const started = new Date(e.starts_at) < new Date();
  const list = d.attendances.filter((a) => filter === 'all' || a.status === filter || (filter === 'pending' && a.status === 'maybe'));

  return (
    <>
      <PageHead
        back={<Link to={`/c/${clubId}/planning`} className="icon-btn" aria-label="Retour"><Icon name="back" /></Link>}
        title={e.type === 'match' && e.opponent ? `vs ${e.opponent}` : e.title}
        subtitle={`${meta.label}${e.team_name ? ` · ${e.team_name}` : ' · Tout le club'}`}
        action={d.can_manage && <button className="icon-btn danger" onClick={remove} aria-label="Supprimer"><Icon name="trash" size={18} /></button>}
      />

      <section className="card event-info" style={{ '--type': meta.color }}>
        <div className="info-row"><span className="info-icon"><Icon name="calendar" size={18} /></span>
          <div><strong>{relativeDay(e.starts_at)}</strong><span className="muted small">{timeFr(e.starts_at)}{e.ends_at ? ` – ${timeFr(e.ends_at)}` : ''}{e.meet_at ? ` · rendez-vous ${timeFr(e.meet_at)}` : ''}</span></div>
        </div>
        {e.location && (
          <a className="info-row" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.location)}`} target="_blank" rel="noreferrer">
            <span className="info-icon"><Icon name="pin" size={18} /></span>
            <div><strong>{e.location}</strong><span className="muted small">Ouvrir l'itinéraire</span></div>
          </a>
        )}
        {e.notes && <p className="event-notes">{e.notes}</p>}
      </section>

      {d.can_manage ? (
        <section className="card">
          <div className="card-head"><h2>Convocations</h2><span className="muted small">{e.convoked} joueur{e.convoked > 1 ? 's' : ''}</span></div>
          {e.convoked > 0 ? (
            <>
              <AttendanceBar e={e} />
              <div className="att-counts">
                {['present', 'maybe', 'absent', 'pending'].map((s) => (
                  <div key={s}><strong style={{ color: STATUS_META[s].color }}>{e[s]}</strong><span>{STATUS_META[s].label}</span></div>
                ))}
              </div>
              <div className="filter-chips">
                {FILTERS.map(([k, l]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>)}
              </div>
              <ul className="att-list">
                {list.map((a) => (
                  <li key={a.member_id}>
                    <Avatar first={a.first_name} last={a.last_name} color={e.team_color} size={36} />
                    <div className="grow">
                      <strong>{a.first_name} {a.last_name}</strong>
                      <span className="small" style={{ color: STATUS_META[a.status].color }}>
                        {STATUS_META[a.status].label}{a.responder_first_name && a.status !== 'pending' ? ` · par ${a.responder_first_name}` : ''}
                      </span>
                    </div>
                    <RsvpButtons compact clubId={clubId} eventId={e.id} memberId={a.member_id} status={a.status} onChange={load} />
                  </li>
                ))}
                {list.length === 0 && <li className="muted small">Personne dans cette catégorie.</li>}
              </ul>
            </>
          ) : <p className="muted small">Aucun joueur convoqué (événement ouvert à tout le club).</p>}
        </section>
      ) : (
        <section className="card">
          <h2 className="card-title">Ta réponse</h2>
          {d.attendances.length ? (
            <div className="stack">
              {d.attendances.map((a) => (
                <div key={a.member_id} className="my-rsvp-row big">
                  <div><strong>{a.first_name}</strong><span className="small" style={{ color: STATUS_META[a.status].color }}>{STATUS_META[a.status].label}</span></div>
                  <RsvpButtons clubId={clubId} eventId={e.id} memberId={a.member_id} status={a.status} disabled={started} onChange={load} />
                </div>
              ))}
              {started && <p className="muted tiny">L'événement a commencé : les réponses sont fermées.</p>}
            </div>
          ) : <p className="muted small">Pas de convocation pour cet événement.</p>}
        </section>
      )}
    </>
  );
}
