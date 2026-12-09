import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, sportEmoji } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Icon } from './Icon.jsx';
import { Avatar, Sheet, Spinner } from './ui.jsx';
import { VERIF_STATUS } from '../lib/docs.js';
import ThemeToggle from './ThemeToggle.jsx';

const NAV = [
  { to: '', label: 'Accueil', icon: 'home', end: true },
  { to: 'planning', label: 'Planning', icon: 'calendar' },
  { to: 'news', label: 'Annonces', icon: 'megaphone' },
  { to: 'members', label: 'Membres', icon: 'users', minRole: 'coach' },
  { to: 'teams', label: 'Équipes', icon: 'shirt' },
  { to: 'payments', label: 'Cotisations', icon: 'euro', minRole: 'admin' },
  { to: 'documents', label: 'Documents', icon: 'file', minRole: 'coach' }
];
const RANK = { member: 1, coach: 2, admin: 3 };

export default function ClubLayout() {
  const { clubId } = useParams();
  const { user, clubs, logout } = useAuth();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const loc = useLocation();
  const navRef = useRef(null);
  const [pill, setPill] = useState(null);
  const immersive = /\/verification$/.test(loc.pathname);
  const [unread, setUnread] = useState(0);
  const refreshUnread = useCallback(() => api.get('/notifications/unread').then((d) => setUnread(d.unread)).catch(() => {}), []);
  useEffect(() => {
    refreshUnread();
    const t = setInterval(refreshUnread, 60_000);
    const onFocus = () => refreshUnread();
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, [refreshUnread]);

  const reload = useCallback(async () => {
    try {
      setData(await api.get(`/clubs/${clubId}`));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [clubId]);

  useEffect(() => { setData(null); reload(); }, [reload]);

  // Pastille de la barre flottante : suit l'onglet actif avec une animation
  useLayoutEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const place = () => {
      const a = el.querySelector('.active');
      if (!a) return setPill(null);
      setPill({ left: a.offsetLeft, width: a.offsetWidth });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [loc.pathname, data, more]);

  if (error) return <div className="center-screen"><div className="alert">{error}</div></div>;
  if (!data) return <div className="center-screen"><Spinner /></div>;

  const { club, role } = data;
  const items = NAV.filter((i) => !i.minRole || RANK[role] >= RANK[i.minRole]);
  const myTitle = clubs.find((c) => c.id === club.id)?.title;
  const vs = club.verification_status;
  const mobilePrimary = ['', 'planning', 'members', 'news'];
  const mobileItems = items.length > 5 ? items.filter((i) => mobilePrimary.includes(i.to)) : items;
  const overflow = items.length > 5 ? items.filter((i) => !mobilePrimary.includes(i.to)) : [];
  const joinPending = data.stats?.join_pending ?? 0;
  const doLogout = async () => { await logout(); nav('/'); };
  const isManager = user.account_type === 'manager';

  return (
    <div className={`shell ${immersive ? 'immersive' : ''}`} style={{ '--club': club.color }}>
      <aside className="sidebar">
        <div className="club-switch">
          <span className="club-badge" style={{ background: club.color }}>{sportEmoji(club.sport)}</span>
          <div className="club-switch-text">
            <strong>{club.name}</strong>
            <span>{data.season?.label ?? ''}</span>
          </div>
          <NavLink to="notifications" className="icon-btn ghost bell" aria-label={`Notifications${unread ? ` (${unread} non lues)` : ''}`}>
            <Icon name="bell" size={19} />{unread > 0 && <span className="badge">{unread > 9 ? '9+' : unread}</span>}
          </NavLink>
        </div>
        <nav className="side-nav">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => (isActive ? 'active' : '')}>
              <Icon name={i.icon} /> {i.label}
            </NavLink>
          ))}
        </nav>
        <div className="side-extra">
          {role === 'admin' && (
            <NavLink to="requests" className={({ isActive }) => `verif-link ${isActive ? 'active' : ''}`}>
              <Icon name="inbox" size={18} />
              <span className="grow">Demandes</span>
              {joinPending > 0 && <span className="count warn">{joinPending}</span>}
            </NavLink>
          )}
          {role === 'admin' && (
            <NavLink to="verification" className={({ isActive }) => `verif-link ${isActive ? 'active' : ''}`}>
              <Icon name={vs === 'approved' ? 'shield-check' : 'shield'} size={18} />
              <span className="grow">Vérification</span>
              <span className={`dot ${VERIF_STATUS[vs].cls}`} title={VERIF_STATUS[vs].label} />
            </NavLink>
          )}
          {user.is_platform_admin && <NavLink to="/admin" className="verif-link"><Icon name="shield-check" size={18} /><span className="grow">Admin Clubly</span></NavLink>}
          <NavLink to="/join/new" className="verif-link"><Icon name="plus" size={18} /><span className="grow">Rejoindre un autre club</span></NavLink>
          {clubs.length > 1 && clubs.filter((c) => c.id !== club.id).map((c) => (
            <NavLink key={c.id} to={`/c/${c.id}`} className="verif-link"><span className="club-dot" style={{ background: c.color }} /><span className="grow">{c.name}</span></NavLink>
          ))}
        </div>
        <div className="side-foot">
          <Avatar first={user.first_name} last={user.last_name} size={36} />
          <div className="side-user">
            <strong>{user.first_name} {user.last_name}</strong>
            <span>{myTitle || { admin: 'Bureau', coach: 'Entraîneur', member: 'Membre' }[role]}</span>
          </div>
          <ThemeToggle />
          <button className="icon-btn ghost" onClick={doLogout} aria-label="Déconnexion"><Icon name="logout" size={18} /></button>
        </div>
      </aside>

      <main className="main">
        <header className="mobile-top">
          <span className="club-badge sm" style={{ background: club.color }}>{sportEmoji(club.sport)}</span>
          <strong>{club.name}</strong>
          <ThemeToggle />
          <NavLink to="notifications" className="icon-btn ghost bell" aria-label={`Notifications${unread ? ` (${unread} non lues)` : ''}`}>
            <Icon name="bell" size={20} />{unread > 0 && <span className="badge">{unread > 9 ? '9+' : unread}</span>}
          </NavLink>
        </header>
        <div className="page">
          <Outlet context={{ data, reload, clubId: Number(clubId), role, refreshUnread }} />
        </div>
      </main>

      <nav className="bottom-nav" ref={navRef}>
        {pill && <span className="nav-pill" style={{ transform: `translateX(${pill.left}px)`, width: pill.width }} aria-hidden="true" />}
        {mobileItems.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => (isActive ? 'active' : '')}>
            <Icon name={i.icon} size={22} /><span>{i.label}</span>
          </NavLink>
        ))}
        {overflow.length > 0 && (
          <button onClick={() => setMore(true)} className={more || overflow.some((i) => loc.pathname.endsWith(`/${i.to}`)) || /\/(requests|notifications)$/.test(loc.pathname) ? 'active' : ''}>
            <span className="nav-icon-wrap"><Icon name="menu" size={22} />{joinPending > 0 && <em className="nav-dot" />}</span><span>Plus</span>
          </button>
        )}
      </nav>

      <Sheet open={more} onClose={() => setMore(false)} title="Menu">
        <nav className="more-menu" onClick={() => setMore(false)}>
          {role === 'admin' && <NavLink to="requests"><Icon name="inbox" /> Demandes d’adhésion {joinPending > 0 && <span className="count warn">{joinPending}</span>}</NavLink>}
          {overflow.map((i) => <NavLink key={i.to} to={i.to}><Icon name={i.icon} /> {i.label}</NavLink>)}
          {role === 'admin' && (
            <NavLink to="verification"><Icon name={vs === 'approved' ? 'shield-check' : 'shield'} /> Vérification du club <span className={`pill ${VERIF_STATUS[vs].cls}`}>{VERIF_STATUS[vs].label}</span></NavLink>
          )}
          {user.is_platform_admin && <NavLink to="/admin"><Icon name="shield-check" /> Admin Clubly</NavLink>}
          {clubs.filter((c) => c.id !== club.id).map((c) => <NavLink key={c.id} to={`/c/${c.id}`}><span className="club-dot" style={{ background: c.color }} /> {c.name}</NavLink>)}
          <NavLink to="/join/new"><Icon name="plus" /> Rejoindre un autre club</NavLink>
          {isManager && <NavLink to="/onboarding"><Icon name="building" /> Créer un autre club</NavLink>}
          <ThemeToggle withLabel className="theme-row" />
          <button onClick={doLogout}><Icon name="logout" /> Déconnexion</button>
        </nav>
      </Sheet>
    </div>
  );
}
