import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api as http } from '../lib/api.js';
import { relativeDay } from '../lib/dates.js';
import { EventCard } from '../components/events.jsx';
import { eur, remaining, PAY_STATUS, isLate, dateFr } from '../lib/money.js';
import { DOC_TYPES } from '../lib/docs.js';
import PushCard from '../components/PushCard.jsx';
import { RequestsBanner } from './JoinRequests.jsx';
import { AnnouncementCard } from './News.jsx';
import { useAuth } from '../lib/auth.jsx';
import { age } from '../lib/api.js';
import { Avatar } from '../components/ui.jsx';
import { Icon } from '../components/Icon.jsx';

const CHECK_LINKS = { verify: 'verification', teams: 'teams', members: 'members', invite: 'members', events: 'planning' };

export default function Dashboard() {
  const { data, role, clubId } = useOutletContext();
  const [upcoming, setUpcoming] = useState(null);
  useEffect(() => {
    http.get(`/clubs/${clubId}/events?limit=3`).then((d) => setUpcoming(d.events)).catch(() => setUpcoming([]));
  }, [clubId]);
  const [mine, setMine] = useState([]);
  const [docsMine, setDocsMine] = useState([]);
  useEffect(() => {
    if (role !== 'member') return;
    http.get(`/clubs/${clubId}/memberships/mine`).then((d) => setMine(d.memberships)).catch(() => {});
    http.get(`/clubs/${clubId}/documents/mine`).then((d) => setDocsMine(d.members.filter((m) => m.missing.length))).catch(() => {});
  }, [clubId, role]);
  const vs = data.club.verification_status;
  const [news, setNews] = useState([]);
  useEffect(() => { http.get(`/clubs/${clubId}/announcements?limit=2`).then((d) => setNews(d.announcements)).catch(() => {}); }, [clubId]);
  const [pushHidden, setPushHidden] = useState(() => { try { return localStorage.getItem('clubly-push-hidden') === '1'; } catch { return false; } });
  const hidePush = () => { setPushHidden(true); try { localStorage.setItem('clubly-push-hidden', '1'); } catch {} };
  const onAnswered = (eventId, memberId, status) =>
    setUpcoming((l) => l.map((e) => (e.id !== eventId ? e : { ...e, my: e.my.map((m) => (m.member_id === memberId ? { ...m, status } : m)) })));
  const { user } = useAuth();
  const { stats, teams, checklist } = data;
  const done = checklist.filter((c) => c.done).length;
  const isAdmin = role === 'admin';
  const hour = new Date().getHours();
  const hello = hour < 6 ? 'Bonne nuit' : hour < 18 ? 'Bonjour' : 'Bonsoir';

  return (
    <div className="dash">
      <section className="dash-hero">
        <p className="muted">{hello} {user.first_name}</p>
        <h1>{data.club.name}</h1>
        <p className="muted">Saison {data.season?.label}{data.club.city ? ` · ${data.club.city}` : ''}</p>
      </section>

      {isAdmin && vs !== 'approved' && (
        <Link to="verification" className={`card verif-banner ${vs}`}>
          <span className="verif-icon"><Icon name={vs === 'submitted' ? 'clock' : vs === 'rejected' ? 'alert' : 'shield'} size={22} /></span>
          <div className="grow">
            <strong>{vs === 'submitted' ? 'Vérification en cours' : vs === 'rejected' ? 'Dossier de vérification refusé' : 'Fais vérifier ton club'}</strong>
            <span className="small">{vs === 'submitted' ? 'On contrôle tes justificatifs (48 h en général). Tu peux continuer à préparer le club.'
              : vs === 'rejected' ? (data.club.rejection_reason || 'Corrige ton dossier et renvoie-le.')
              : 'Envoie tes justificatifs (RNA, statuts, pièce d’identité) pour pouvoir inviter les familles.'}</span>
          </div>
          <Icon name="chevron" size={18} />
        </Link>
      )}

      {isAdmin && <RequestsBanner count={stats?.join_pending} clubId={clubId} />}

      {!pushHidden && <PushCard compact onDismiss={hidePush} />}

      {news.length > 0 && (
        <section className="dash-news">
          <div className="card-head"><h2>Annonces</h2><Link to="news" className="link-sm">Tout voir</Link></div>
          <AnnouncementCard a={news[0]} />
        </section>
      )}

      {docsMine.length > 0 && (
        <section className="card doc-todo">
          <div className="card-head"><h2>Documents à fournir</h2></div>
          <ul className="team-rows">
            {docsMine.map((m) => (
              <li key={m.member_id}>
                <Link to={`members/${m.member_id}`}>
                  <span className="doc-icon bad"><Icon name="file" size={16} /></span>
                  <div className="grow"><strong>{m.first_name}</strong><span className="muted small">{m.missing.map((t) => DOC_TYPES[t]).join(', ')}</span></div>
                  <span className="btn soft sm">Envoyer</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!stats && (
        <section className="card">
          <div className="card-head"><h2>{data.my_members.some((m) => m.relation === 'child') ? 'Mes enfants' : 'Ma fiche'}</h2></div>
          {data.my_members.length ? (
            <ul className="team-rows">
              {data.my_members.map((m) => (
                <li key={m.id}>
                  <Link to={`members/${m.id}`}>
                    <Avatar first={m.first_name} last={m.last_name} color={m.teams[0]?.color} />
                    <div className="grow"><strong>{m.first_name} {m.last_name}</strong>
                      <span className="muted small">{[m.birth_date && `${age(m.birth_date)} ans`, m.teams.map((t) => t.name).join(', ')].filter(Boolean).join(' · ')}</span></div>
                    <Icon name="chevron" size={18} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="muted small">Aucune fiche liée à ton compte pour l'instant.</p>}
        </section>
      )}

      {stats && <section className="stats">
        <Link to="members" className="stat">
          <span className="stat-icon"><Icon name="users" /></span>
          <strong>{stats.members}</strong><span>Membres</span>
        </Link>
        <Link to="teams" className="stat">
          <span className="stat-icon"><Icon name="shirt" /></span>
          <strong>{teams.length}</strong><span>Équipes</span>
        </Link>
        <Link to="planning" className="stat">
          <span className="stat-icon"><Icon name="calendar" /></span>
          <strong>{stats.events_week}</strong><span>Cette semaine</span>
        </Link>
        <Link to="payments" className={`stat ${stats.unpaid ? 'warn' : ''}`}>
          <span className="stat-icon"><Icon name="euro" /></span>
          <strong>{stats.unpaid}</strong><span>Impayés</span>
        </Link>
      </section>}

      {isAdmin && done < checklist.length && (
        <section className="card">
          <div className="card-head">
            <h2>Bien démarrer</h2>
            <span className="muted small">{done}/{checklist.length}</span>
          </div>
          <div className="progress"><div style={{ width: `${(done / checklist.length) * 100}%` }} /></div>
          <ul className="checklist">
            {checklist.map((c) => (
              <li key={c.key} className={c.done ? 'done' : ''}>
                {c.done || !CHECK_LINKS[c.key] ? (
                  <span className="check-row"><span className="tick"><Icon name="check" size={14} stroke={3} /></span>{c.label}</span>
                ) : (
                  <Link to={CHECK_LINKS[c.key]} className="check-row"><span className="tick" />{c.label}<Icon name="chevron" size={18} /></Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {mine.length > 0 && (
        <section className="card">
          <div className="card-head"><h2>Cotisation {data.season?.label}</h2></div>
          <ul className="ms-mine">
            {mine.map((m) => (
              <li key={m.id}>
                <div className="grow">
                  <strong>{m.first_name}</strong>
                  <span className="muted small">
                    {m.status === 'waived' ? 'Exonéré' : remaining(m) ? `Reste ${eur(remaining(m))} sur ${eur(m.amount_cents)}${m.due_on ? ` · avant le ${dateFr(m.due_on)}` : ''}` : `${eur(m.amount_cents)} réglés`}
                  </span>
                </div>
                <span className={`pill ${isLate(m) ? 'bad' : PAY_STATUS[m.status].cls}`}>{isLate(m) ? 'En retard' : PAY_STATUS[m.status].label}</span>
              </li>
            ))}
          </ul>
          {mine.some((m) => remaining(m) > 0) && <p className="muted tiny">Règle auprès du club (espèces, chèque, virement). Le paiement en ligne arrive bientôt.</p>}
        </section>
      )}

      {upcoming?.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>À venir</h2>
            <Link to="planning" className="link-sm">Planning</Link>
          </div>
          <div className="upcoming">
            {upcoming.map((e, i) => (
              <div key={e.id}>
                {(i === 0 || relativeDay(upcoming[i - 1].starts_at) !== relativeDay(e.starts_at)) && <span className="upcoming-day">{relativeDay(e.starts_at)}</span>}
                <EventCard e={e} clubId={clubId} staff={role !== 'member'} onAnswered={onAnswered} />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h2>Équipes</h2>
          <Link to="teams" className="link-sm">Tout voir</Link>
        </div>
        {teams.length ? (
          <ul className="team-rows">
            {teams.slice(0, 6).map((t) => (
              <li key={t.id}>
                <Link to={`teams/${t.id}`}>
                  <span className="team-dot" style={{ background: t.color }}>{t.name.slice(0, 3)}</span>
                  <div className="grow"><strong>{t.name}</strong><span className="muted small">{t.players} joueur{t.players > 1 ? 's' : ''}{t.coaches ? ` · ${t.coaches} coach` : ''}</span></div>
                  <Icon name="chevron" size={18} />
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="muted small">Aucune équipe pour l'instant.</p>}
      </section>

      {(stats?.docs_expiring > 0 || stats?.docs_pending > 0) && (
        <Link to="documents" className="card notice-card">
          <Icon name="file" />
          <p>
            {stats.docs_pending > 0 && <><strong>{stats.docs_pending} document{stats.docs_pending > 1 ? 's' : ''}</strong> à valider. </>}
            {stats.docs_expiring > 0 && <><strong>{stats.docs_expiring}</strong> expire{stats.docs_expiring > 1 ? 'nt' : ''} dans les 30 jours.</>}
          </p>
          <Icon name="chevron" size={18} />
        </Link>
      )}
    </div>
  );
}
