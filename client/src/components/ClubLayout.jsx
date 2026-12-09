import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, sportEmoji, initials } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Icon } from './Icon.jsx';
import { Avatar, Sheet, Spinner } from './ui.jsx';
import { VERIF_STATUS } from '../lib/docs.js';
import ThemeToggle from './ThemeToggle.jsx';
import LiquidNav from './LiquidNav.jsx';
import Tour, { tourSteps } from './Tour.jsx';
import PushCard from './PushCard.jsx';

const RANK = { member: 1, coach: 2, admin: 3 };
const ROLE_LABEL = { admin: 'Bureau', coach: 'Entraîneur', member: 'Membre' };

// Menu rangé par catégories (même structure sur ordi et dans « Plus »)
function sections(role, joinPending, vs) {
  const r = RANK[role];
  return [
    { title: 'Au quotidien', items: [
      { to: '', label: 'Accueil', icon: 'home', end: true, tour: 'nav-home' },
      { to: 'planning', label: 'Planning', icon: 'calendar', tour: 'nav-planning' },
      { to: 'chat', label: 'Messages', icon: 'chat', tour: 'nav-chat' },
      { to: 'news', label: 'Annonces', icon: 'megaphone' }
    ] },
    { title: 'Le club', items: [
      ...(r >= 2 ? [{ to: 'members', label: 'Membres', icon: 'users', tour: 'nav-members' }] : []),
      { to: 'teams', label: 'Sections & équipes', icon: 'shirt' },
      ...(r >= 3 ? [{ to: 'requests', label: 'Demandes d’adhésion', icon: 'inbox', count: joinPending }] : [])
    ] },
    ...(r >= 2 ? [{ title: 'Gestion', items: [
      ...(r >= 3 ? [{ to: 'payments', label: 'Cotisations', icon: 'euro' }] : []),
      { to: 'documents', label: 'Documents', icon: 'file' },
      ...(r >= 3 ? [{ to: 'verification', label: 'Vérification du club', icon: vs === 'approved' ? 'shield' : 'shield', pill: VERIF_STATUS[vs] }] : [])
    ] }] : [])
  ];
}

export default function ClubLayout() {
  const { clubId } = useParams();
  const { user, clubs, logout, refresh } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(null); // 'more' | 'profile' | 'search'
  const [tour, setTour] = useState(false);
  const [unread, setUnread] = useState(0);
  const [chatUnread, setChatUnread] = useState(0);
  const immersive = /\/verification$/.test(loc.pathname);
  const chatRoom = /\/chat\/\d+$/.test(loc.pathname);

  const refreshUnread = useCallback(() => {
    api.get('/notifications/unread').then((d) => setUnread(d.unread)).catch(() => {});
    api.get(`/clubs/${clubId}/chat/unread`).then((d) => setChatUnread(d.unread)).catch(() => {});
  }, [clubId]);
  useEffect(() => {
    refreshUnread();
    const t = setInterval(refreshUnread, 20_000);
    window.addEventListener('focus', refreshUnread);
    return () => { clearInterval(t); window.removeEventListener('focus', refreshUnread); };
  }, [refreshUnread, loc.pathname]);

  const reload = useCallback(async () => {
    try { setData(await api.get(`/clubs/${clubId}`)); setError(''); } catch (e) { setError(e.message); }
  }, [clubId]);
  useEffect(() => { setData(null); reload(); }, [reload]);

  // Lumière du verre qui suit le défilement
  useEffect(() => {
    const el = document.documentElement;
    const on = () => el.style.setProperty('--sy', String(Math.round(window.scrollY)));
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  // Visite guidée au premier passage
  useEffect(() => {
    if (data && user && !user.tour_done && !immersive && !chatRoom) {
      const t = setTimeout(() => setTour(true), 700);
      return () => clearTimeout(t);
    }
  }, [data, user?.tour_done]); // eslint-disable-line react-hooks/exhaustive-deps
  const endTour = async () => {
    setTour(false);
    await api.patch('/auth/me', { tour_done: true }).catch(() => {});
    refresh();
  };

  useEffect(() => { setSheet(null); }, [loc.pathname]);
  useEffect(() => {
    if (data?.club?.color) document.documentElement.style.setProperty('--club', data.club.color);
    return () => document.documentElement.style.removeProperty('--club');
  }, [data?.club?.color]);

  if (error) return <div className="center-screen"><div className="alert">{error}</div></div>;
  if (!data) return <div className="center-screen"><Spinner /></div>;

  const { club, role } = data;
  const joinPending = data.stats?.join_pending ?? 0;
  const vs = club.verification_status;
  const secs = sections(role, joinPending, vs);
  const myTitle = clubs.find((c) => c.id === club.id)?.title || ROLE_LABEL[role];
  const doLogout = async () => { await logout(); nav('/'); };
  const base = `/c/${club.id}`;
  const navItems = [
    { to: '', end: true, label: 'Accueil', icon: 'home' },
    { to: 'planning', label: 'Planning', icon: 'calendar' },
    { to: 'chat', label: 'Messages', icon: 'chat', badge: chatUnread },
    role === 'member' ? { to: 'teams', label: 'Équipes', icon: 'shirt' } : { to: 'members', label: 'Membres', icon: 'users' }
  ].map((i) => ({ ...i, href: i.to ? `${base}/${i.to}` : base }));
  const inNav = (p) => navItems.some((i) => (i.to ? p.startsWith(`${base}/${i.to}`) : p === base || p === `${base}/`));
  const moreActive = sheet === 'more' || !inNav(loc.pathname);

  return (
    <div className={`shell ${immersive ? 'immersive' : ''} ${chatRoom ? 'chatmode' : ''}`} style={{ '--club': club.color }}>
      {/* ===== Ordinateur : barre latérale par catégories ===== */}
      <aside className="sidebar">
        <div className="club-switch">
          <span className="club-badge" style={{ background: club.color }}>{sportEmoji(club.sport)}</span>
          <div className="club-switch-text"><strong>{club.name}</strong><span>{data.season?.label ?? ''}</span></div>
        </div>
        <button className="side-search" onClick={() => setSheet('search')}><Icon name="search" size={17} /> Rechercher</button>
        <nav className="side-nav">
          {secs.map((s) => (
            <div key={s.title} className="side-group">
              <span className="side-title">{s.title}</span>
              {s.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.end} data-tour={i.tour} className={({ isActive }) => (isActive ? 'active' : '')}>
                  <Icon name={i.icon} size={19} /> <span className="grow">{i.label}</span>
                  {i.to === 'chat' && chatUnread > 0 && <span className="count">{chatUnread}</span>}
                  {i.count > 0 && <span className="count warn">{i.count}</span>}
                  {i.pill && <span className={`dot ${i.pill.cls}`} title={i.pill.label} />}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <button className="side-foot" onClick={() => setSheet('profile')} data-tour="profile">
          <Avatar first={user.first_name} last={user.last_name} size={38} />
          <div className="side-user"><strong>{user.first_name} {user.last_name}</strong><span>{myTitle}</span></div>
          <Icon name="settings" size={18} />
        </button>
      </aside>

      <main className="main">
        {/* ===== Mobile : en-tête façon Revolut ===== */}
        <header className="rv-top">
          <button className="rv-avatar" onClick={() => setSheet('profile')} aria-label="Mon profil" data-tour="profile">
            <span>{initials(user.first_name, user.last_name)}</span>
            {(unread > 0) && <em />}
          </button>
          <button className="rv-search" onClick={() => setSheet('search')}><Icon name="search" size={19} /> Rechercher</button>
          <Link to="chat" className="rv-round" aria-label="Messages"><Icon name="chat" size={20} />{chatUnread > 0 && <em>{chatUnread > 9 ? '9+' : chatUnread}</em>}</Link>
          <Link to="notifications" className="rv-round" aria-label={`Notifications${unread ? ` (${unread})` : ''}`}><Icon name="bell" size={20} />{unread > 0 && <em>{unread > 9 ? '9+' : unread}</em>}</Link>
        </header>
        <div className="page">
          <Outlet context={{ data, reload, clubId: Number(clubId), role, refreshUnread, chatUnread, openSheet: setSheet, startTour: () => setTour(true) }} />
        </div>
      </main>

      {!immersive && !chatRoom && (
        <LiquidNav items={navItems} onMore={() => setSheet('more')} moreActive={moreActive} moreBadge={joinPending > 0} />
      )}

      {/* ===== Plus : tout, rangé par catégorie ===== */}
      <Sheet open={sheet === 'more'} onClose={() => setSheet(null)} title="Menu">
        <div className="menu-grid">
          {secs.map((s) => (
            <section key={s.title}>
              <h4>{s.title}</h4>
              <div className="menu-tiles">
                {s.items.map((i) => (
                  <NavLink key={i.to} to={i.to} end={i.end} className="menu-tile">
                    <span className="mt-icon"><Icon name={i.icon} size={20} />{(i.count > 0 || (i.to === 'chat' && chatUnread > 0)) && <em>{i.count || chatUnread}</em>}</span>
                    <span>{i.label}</span>
                  </NavLink>
                ))}
              </div>
            </section>
          ))}
          <section>
            <h4>Mes clubs</h4>
            <div className="menu-list">
              {clubs.filter((c) => c.id !== club.id).map((c) => <NavLink key={c.id} to={`/c/${c.id}`}><span className="club-dot" style={{ background: c.color }} /> {c.name}<Icon name="chevron" size={16} /></NavLink>)}
              <NavLink to="/join/new"><Icon name="plus" /> Rejoindre un autre club<Icon name="chevron" size={16} /></NavLink>
              {user.account_type === 'manager' && <NavLink to="/onboarding"><Icon name="building" /> Créer un club<Icon name="chevron" size={16} /></NavLink>}
              {user.is_platform_admin && <NavLink to="/admin"><Icon name="shield" /> Admin Clubly<Icon name="chevron" size={16} /></NavLink>}
            </div>
          </section>
          <section>
            <h4>Compte</h4>
            <div className="menu-list">
              <button onClick={() => setSheet('profile')}><Icon name="user" /> Mon profil<Icon name="chevron" size={16} /></button>
              <button onClick={() => { setSheet(null); setTour(true); }}><Icon name="help" /> Revoir le tutoriel<Icon name="chevron" size={16} /></button>
              <button className="danger" onClick={doLogout}><Icon name="logout" /> Se déconnecter</button>
            </div>
          </section>
        </div>
      </Sheet>

      <ProfileSheet open={sheet === 'profile'} onClose={() => setSheet(null)} user={user} club={club} title={myTitle} role={role}
        onLogout={doLogout} onTour={() => { setSheet(null); setTour(true); }} refresh={refresh} />
      <SearchSheet open={sheet === 'search'} onClose={() => setSheet(null)} data={data} role={role} secs={secs} clubId={club.id} />

      {tour && <Tour steps={tourSteps(role, club.name)} onFinish={endTour} />}
    </div>
  );
}

function ProfileSheet({ open, onClose, user, club, title, role, onLogout, onTour, refresh }) {
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ first_name: user.first_name, last_name: user.last_name });
  const save = async () => { await api.patch('/auth/me', f); await refresh(); setEdit(false); };
  return (
    <Sheet open={open} onClose={onClose} title="Mon profil">
      <div className="profile">
        <div className="profile-hero">
          <span className="profile-avatar">{initials(user.first_name, user.last_name)}</span>
          {edit ? (
            <div className="row gap wrap center">
              <input className="input" value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} aria-label="Prénom" />
              <input className="input" value={f.last_name} onChange={(e) => setF({ ...f, last_name: e.target.value })} aria-label="Nom" />
              <button className="btn primary sm" onClick={save}>Enregistrer</button>
            </div>
          ) : (
            <>
              <h3>{user.first_name} {user.last_name}</h3>
              <p className="muted">{user.email}</p>
              <div className="row gap center">
                <span className="pill ok">{title} · {club.name}</span>
                <button className="btn ghost sm" onClick={() => setEdit(true)}><Icon name="edit" size={15} /> Modifier</button>
              </div>
            </>
          )}
        </div>
        <div className="menu-list">
          <ThemeToggle withLabel className="theme-row" />
          <button onClick={onTour}><Icon name="help" /> Revoir le tutoriel<Icon name="chevron" size={16} /></button>
          <Link to="notifications"><Icon name="bell" /> Mes notifications<Icon name="chevron" size={16} /></Link>
          <Link to="/join/new"><Icon name="plus" /> Rejoindre un autre club<Icon name="chevron" size={16} /></Link>
        </div>
        <PushCard />
        <button className="btn danger-soft xl" onClick={onLogout}><Icon name="logout" /> Se déconnecter</button>
        <p className="muted tiny center">{ROLE_LABEL[role]} · Clubly</p>
      </div>
    </Sheet>
  );
}

function SearchSheet({ open, onClose, data, role, secs, clubId }) {
  const [q, setQ] = useState('');
  const [members, setMembers] = useState([]);
  const nav = useNavigate();
  useEffect(() => {
    if (!open) return setQ('');
    if (role !== 'member') api.get(`/clubs/${clubId}/members`).then((d) => setMembers(d.members || [])).catch(() => {});
  }, [open, role, clubId]);
  const n = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const res = useMemo(() => {
    const t = n(q.trim());
    const pages = secs.flatMap((s) => s.items).filter((i) => !t || n(i.label).includes(t));
    const teams = data.teams.filter((x) => t && n(x.name).includes(t));
    const ms = members.filter((m) => t && n(`${m.first_name} ${m.last_name}`).includes(t)).slice(0, 8);
    return { pages, teams, ms };
  }, [q, data, members, secs]);
  const go = (to) => { onClose(); nav(to); };
  return (
    <Sheet open={open} onClose={onClose} title="Rechercher">
      <div className="search big glass-search"><Icon name="search" size={19} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Membre, équipe, page…" /></div>
      <div className="search-results">
        {res.ms.length > 0 && <h4>Membres</h4>}
        {res.ms.map((m) => <button key={m.id} onClick={() => go(`/c/${clubId}/members/${m.id}`)}><Avatar first={m.first_name} last={m.last_name} size={32} /> <span className="grow">{m.first_name} {m.last_name}</span><span className="muted small">{m.teams?.map((t) => t.name).join(', ')}</span></button>)}
        {res.teams.length > 0 && <h4>Équipes</h4>}
        {res.teams.map((t) => <button key={t.id} onClick={() => go(`/c/${clubId}/teams/${t.id}`)}><span className="team-dot sm" style={{ background: t.color }}>{t.name.slice(0, 3)}</span><span className="grow">{t.name}</span></button>)}
        <h4>Pages</h4>
        {res.pages.map((i) => <button key={i.to} onClick={() => go(`/c/${clubId}/${i.to}`)}><span className="mt-icon sm"><Icon name={i.icon} size={17} /></span><span className="grow">{i.label}</span><Icon name="chevron" size={16} /></button>)}
        {q && !res.pages.length && !res.teams.length && !res.ms.length && <p className="muted center">Aucun résultat pour « {q} »</p>}
      </div>
    </Sheet>
  );
}
