import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api, SPORTS, COLORS } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Field } from '../components/ui.jsx';
import { Icon } from '../components/Icon.jsx';
import { StepScreen, SuccessScreen } from '../components/flow.jsx';

const TEAM_PRESETS = {
  football: ['U7', 'U9', 'U11', 'U13', 'U15', 'U17', 'Seniors', 'Vétérans'],
  basketball: ['U9', 'U11', 'U13', 'U15', 'U18', 'Seniors'],
  handball: ['-11 ans', '-13 ans', '-15 ans', '-18 ans', 'Seniors'],
  default: ['Enfants', 'Ados', 'Adultes', 'Loisirs', 'Compétition']
};
const TITLES = ['Président', 'Vice-président', 'Trésorier', 'Secrétaire', 'Bénévole'];

// Création du club, une question par écran
export default function Onboarding() {
  const { user, clubs, refresh, logout } = useAuth();
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ name: '', sport: '', city: '', title: 'Président', color: COLORS[0] });
  const [teams, setTeams] = useState([]);
  const [custom, setCustom] = useState('');
  const [created, setCreated] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user.account_type !== 'manager') {
    return (
      <StepScreen onBack={() => nav(-1)} title="Créer un club ?" subtitle="La création d’un club est réservée aux responsables (président, trésorier, secrétaire). Joueurs, parents et entraîneurs rejoignent un club existant."
        cta={() => nav('/join')} ctaLabel="Rejoindre un club"
        secondary={<button className="btn ghost xl" onClick={async () => { await api.patch('/auth/me', { account_type: 'manager' }); await refresh(); }}>Je suis responsable d’un club</button>} />
    );
  }

  const presets = TEAM_PRESETS[f.sport] ?? TEAM_PRESETS.default;
  const toggle = (t) => setTeams((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]));

  async function create() {
    setError('');
    setBusy(true);
    try {
      const { club } = await api.post('/clubs', { ...f, teams: teams.map((name) => ({ name, category: name })) });
      await refresh();
      setCreated(club);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    return (
      <div className="step-screen">
        <SuccessScreen title={`${created.name} est créé`} text="Dernière étape pour ouvrir le club aux familles : le faire vérifier. Ça prend 3 minutes, on te guide.">
          <button className="btn primary xl" onClick={() => nav(`/c/${created.id}/verification`)}>Faire vérifier mon club</button>
          <button className="btn ghost xl" onClick={() => nav(`/c/${created.id}`)}>Plus tard</button>
        </SuccessScreen>
      </div>
    );
  }

  const screens = [
    {
      title: `Bienvenue ${user.first_name} 👋`, subtitle: 'Comment s’appelle ton club ?', ok: f.name.trim().length >= 2,
      body: <Field label="Nom du club"><input className="input lg" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="ex : AS Saint-Ouen Football" autoFocus /></Field>
    },
    {
      title: 'Quel sport ?', subtitle: 'Pour te proposer les bonnes catégories.', ok: !!f.sport,
      body: (
        <div className="sport-grid big">
          {SPORTS.map(([k, label, emoji]) => (
            <button type="button" key={k} className={`sport ${f.sport === k ? 'on' : ''}`} onClick={() => { setF({ ...f, sport: k }); setTeams([]); }}>
              <span>{emoji}</span>{label}
            </button>
          ))}
        </div>
      )
    },
    {
      title: 'Où et quel rôle ?', subtitle: 'Les familles retrouveront le club grâce à sa ville.', ok: f.city.trim().length >= 2,
      body: (
        <div className="stack">
          <Field label="Ville"><input className="input lg" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} placeholder="ex : Saint-Ouen" autoFocus /></Field>
          <Field label="Ton rôle au bureau">
            <div className="chips">
              {TITLES.map((t) => <button type="button" key={t} className={`chip-toggle ${f.title === t ? 'on' : ''}`} onClick={() => setF({ ...f, title: t })}>{t}</button>)}
            </div>
          </Field>
        </div>
      )
    },
    {
      title: 'La couleur du club', subtitle: 'Elle habille l’appli pour tous tes membres.', ok: true,
      body: (
        <div className="color-pick">
          <div className="color-preview" style={{ '--c': f.color }}><span>{SPORTS.find(([k]) => k === f.sport)?.[2]}</span><strong>{f.name}</strong></div>
          <div className="colors big">
            {COLORS.map((c) => (
              <button type="button" key={c} className={`swatch ${f.color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setF({ ...f, color: c })} aria-label={c}>
                {f.color === c && <Icon name="check" size={18} stroke={3} />}
              </button>
            ))}
          </div>
        </div>
      )
    },
    {
      title: 'Tes équipes', subtitle: 'Sélectionne les catégories. Tu pourras en ajouter plus tard.', ok: true,
      body: (
        <>
          <div className="chips">
            {[...new Set([...presets, ...teams])].map((t) => (
              <button type="button" key={t} className={`chip-toggle ${teams.includes(t) ? 'on' : ''}`} onClick={() => toggle(t)}>
                {teams.includes(t) && <Icon name="check" size={14} stroke={2.6} />}{t}
              </button>
            ))}
          </div>
          <form className="inline-add" onSubmit={(e) => { e.preventDefault(); const v = custom.trim(); if (v && !teams.includes(v)) setTeams([...teams, v]); setCustom(''); }}>
            <input className="input" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Autre équipe (ex : U13 B)" />
            <button className="btn soft" disabled={!custom.trim()} aria-label="Ajouter"><Icon name="plus" size={18} /></button>
          </form>
          {error && <div className="alert" style={{ marginTop: 12 }}>{error}</div>}
        </>
      )
    }
  ];
  const s = screens[step];
  const last = step === screens.length - 1;

  return (
    <StepScreen step={step} total={screens.length}
      onBack={step ? () => setStep(step - 1) : clubs.length ? () => nav(-1) : undefined}
      title={s.title} subtitle={s.subtitle} busy={busy} ctaDisabled={!s.ok}
      cta={() => (last ? create() : setStep(step + 1))}
      ctaLabel={last ? (teams.length ? `Créer le club (${teams.length} équipe${teams.length > 1 ? 's' : ''})` : 'Créer le club') : 'Continuer'}
      secondary={step === 0 && !clubs.length && <button className="btn ghost" onClick={logout}>Déconnexion</button>}>
      <form onSubmit={(e) => { e.preventDefault(); if (s.ok && !last) setStep(step + 1); }}>{s.body}<button hidden /></form>
    </StepScreen>
  );
}

export function RequireManagerRedirect() {
  return <Navigate to="/join" replace />;
}
