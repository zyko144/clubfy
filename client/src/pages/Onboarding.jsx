import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, SPORTS, COLORS } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Field } from '../components/ui.jsx';
import { Icon } from '../components/Icon.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';

const TEAM_PRESETS = {
  football: ['U7', 'U9', 'U11', 'U13', 'U15', 'U17', 'Seniors', 'Vétérans'],
  basketball: ['U9', 'U11', 'U13', 'U15', 'U18', 'Seniors'],
  handball: ['-11 ans', '-13 ans', '-15 ans', '-18 ans', 'Seniors'],
  default: ['Enfants', 'Ados', 'Adultes', 'Loisirs', 'Compétition']
};

export default function Onboarding() {
  const { user, refresh, logout } = useAuth();
  const nav = useNavigate();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({ name: '', sport: 'football', city: '', title: 'Président', color: COLORS[0] });
  const [teams, setTeams] = useState([]);
  const [custom, setCustom] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const presets = TEAM_PRESETS[form.sport] ?? TEAM_PRESETS.default;
  const toggle = (t) => setTeams((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]));

  async function create() {
    setError('');
    setBusy(true);
    try {
      const { club } = await api.post('/clubs', { ...form, teams: teams.map((name) => ({ name, category: name })) });
      await refresh();
      nav(`/c/${club.id}`, { replace: true });
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <div className="onboarding">
      <header className="onb-top">
        <div className="logo"><span className="logo-mark">C</span>Clubly</div>
        <div className="row-inline"><ThemeToggle /><button className="btn ghost sm" onClick={logout}>Déconnexion</button></div>
      </header>

      <div className="onb-card">
        <div className="steps">
          {[1, 2].map((n) => <span key={n} className={n <= step ? 'on' : ''} />)}
        </div>

        {step === 1 && (
          <>
            <h1>Salut {user?.first_name} 👋<br />Créons ton club.</h1>
            <p className="muted">Ça prend 1 minute. Tu pourras tout modifier ensuite.</p>
            <div className="stack">
              <Field label="Nom du club">
                <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ex : AS Saint-Ouen Football" autoFocus />
              </Field>
              <Field label="Sport">
                <div className="sport-grid">
                  {SPORTS.map(([k, label, emoji]) => (
                    <button type="button" key={k} className={`sport ${form.sport === k ? 'on' : ''}`} onClick={() => { setForm({ ...form, sport: k }); setTeams([]); }}>
                      <span>{emoji}</span>{label}
                    </button>
                  ))}
                </div>
              </Field>
              <div className="row2">
                <Field label="Ville"><input className="input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="ex : Saint-Ouen" /></Field>
                <Field label="Ton rôle">
                  <select className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}>
                    {['Président', 'Vice-président', 'Trésorier', 'Secrétaire', 'Entraîneur', 'Bénévole'].map((t) => <option key={t}>{t}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="Couleur du club">
                <div className="colors">
                  {COLORS.map((c) => (
                    <button type="button" key={c} className={`swatch ${form.color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setForm({ ...form, color: c })} aria-label={c}>
                      {form.color === c && <Icon name="check" size={16} stroke={3} />}
                    </button>
                  ))}
                </div>
              </Field>
              <button className="btn primary lg" disabled={form.name.trim().length < 2} onClick={() => setStep(2)}>Continuer</button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h1>Tes équipes</h1>
            <p className="muted">Sélectionne les catégories du club (tu peux en ajouter plus tard).</p>
            <div className="chips">
              {[...new Set([...presets, ...teams])].map((t) => (
                <button type="button" key={t} className={`chip-toggle ${teams.includes(t) ? 'on' : ''}`} onClick={() => toggle(t)}>
                  {teams.includes(t) && <Icon name="check" size={14} stroke={2.6} />}{t}
                </button>
              ))}
            </div>
            <form className="inline-add" onSubmit={(e) => { e.preventDefault(); const v = custom.trim(); if (v && !teams.includes(v)) setTeams([...teams, v]); setCustom(''); }}>
              <input className="input" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Autre équipe (ex : U13 B)" />
              <button className="btn soft" disabled={!custom.trim()}><Icon name="plus" size={18} /></button>
            </form>
            {error && <div className="alert">{error}</div>}
            <div className="row-actions">
              <button className="btn ghost" onClick={() => setStep(1)}>Retour</button>
              <button className="btn primary lg grow" disabled={busy} onClick={create}>
                {busy ? 'Création…' : teams.length ? `Créer le club (${teams.length} équipe${teams.length > 1 ? 's' : ''})` : 'Créer le club'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
