import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon.jsx';

const FEATURES = [
  ['calendar', 'Planning & convocations', 'Présent ou absent en un tap'],
  ['euro', 'Cotisations', 'Qui a payé, relances automatiques'],
  ['file', 'Documents', 'Certificats et autorisations au même endroit'],
  ['bell', 'Notifications', 'Les infos du club, en direct']
];

export default function Welcome() {
  return (
    <div className="welcome">
      <header className="welcome-top">
        <div className="logo"><span className="logo-mark">C</span>Clubly</div>
        <Link to="/login" className="btn glass sm">Connexion</Link>
      </header>

      <main className="welcome-hero">
        <span className="eyebrow"><Icon name="sparkle" size={14} /> Pour les clubs et les familles</span>
        <h1>Ton club.<br /><span className="neon-text">Simplifié.</span></h1>
        <p>Membres, planning, cotisations et documents : tout le club dans une seule appli, pour le bureau, les coachs et les familles.</p>

        <div className="welcome-cards">
          {FEATURES.map(([icon, t, s], i) => (
            <div key={t} className="mini-card" style={{ '--i': i }}>
              <span className="mini-icon"><Icon name={icon} size={18} /></span>
              <div><strong>{t}</strong><span>{s}</span></div>
            </div>
          ))}
        </div>
      </main>

      <footer className="welcome-cta">
        <Link to="/register" className="btn primary xl">Commencer</Link>
        <Link to="/register?profil=manager" className="btn glass xl"><Icon name="building" size={18} /> Créer mon club</Link>
        <Link to="/login" className="btn ghost xl">J’ai déjà un compte</Link>
      </footer>
    </div>
  );
}
