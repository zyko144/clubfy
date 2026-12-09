import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Field } from '../components/ui.jsx';
import { ChoiceCard, StepScreen } from '../components/flow.jsx';

export const PROFILES = [
  { key: 'player', icon: 'user', title: 'Joueur ou parent', text: 'Je rejoins un club pour moi ou pour mon enfant' },
  { key: 'coach', icon: 'whistle', title: 'Entraîneur', text: 'J’encadre une ou plusieurs équipes' },
  { key: 'manager', icon: 'building', title: 'Responsable de club', text: 'Président, trésorier, secrétaire : je crée et gère le club' }
];

const afterAuth = (user, clubs, next) => {
  if (next && next !== '/') return next;
  if (clubs?.length) return `/c/${(clubs.find((c) => c.role === 'admin') ?? clubs[0]).id}`;
  if (user.is_platform_admin) return '/admin';
  return user.account_type === 'manager' ? '/onboarding' : '/join';
};

export default function AuthPage({ mode }) {
  return mode === 'login' ? <Login /> : <Register />;
}

function Login() {
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') || '/';
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user && !busy) return <Navigate to={next} replace />;

  async function submit(e) {
    e?.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.post('/auth/login', form);
      const me = await refresh();
      nav(afterAuth(me.user, me.clubs, next), { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <StepScreen onBack={() => nav('/')} title="Bon retour 👋" subtitle="Connecte-toi pour retrouver ton club."
      cta={submit} ctaLabel="Se connecter" busy={busy} ctaDisabled={!form.email || !form.password}
      secondary={<p className="muted center small">Pas encore de compte ? <Link className="link-strong" to={`/register${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`}>Créer un compte</Link></p>}>
      <form className="stack" onSubmit={submit}>
        <Field label="E-mail"><input className="input lg" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" autoFocus /></Field>
        <Field label="Mot de passe"><input className="input lg" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" /></Field>
        {error && <div className="alert">{error}</div>}
        <button hidden />
      </form>
    </StepScreen>
  );
}

function Register() {
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') || '/';
  const invited = next.startsWith('/invite/');
  const preset = ['manager', 'coach', 'player'].includes(params.get('profil')) ? params.get('profil') : '';
  const [step, setStep] = useState(invited || preset ? 1 : 0);
  const [f, setF] = useState({ account_type: invited ? 'player' : preset, first_name: '', last_name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user && !busy) return <Navigate to={next} replace />;

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const back = () => (step === 0 || (invited && step === 1) ? nav(-1) : setStep(step - 1));
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email);

  async function create() {
    setError('');
    setBusy(true);
    try {
      await api.post('/auth/register', f);
      const me = await refresh();
      nav(afterAuth(me.user, me.clubs, next), { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
      if (/e-mail/i.test(err.message)) setStep(2);
    }
  }

  const screens = [
    {
      title: 'Tu es…', subtitle: 'On adapte l’appli à ton rôle.', ok: !!f.account_type,
      body: (
        <div className="choices">
          {PROFILES.map((p) => <ChoiceCard key={p.key} {...p} selected={f.account_type === p.key} onClick={() => setF({ ...f, account_type: p.key })} />)}
        </div>
      )
    },
    {
      title: 'Comment tu t’appelles ?', subtitle: f.account_type === 'player' ? 'Ton nom à toi (celui de ton enfant viendra après).' : 'Ton nom tel que le club te connaît.',
      ok: f.first_name.trim() && f.last_name.trim(),
      body: (
        <div className="stack">
          <Field label="Prénom"><input className="input lg" value={f.first_name} onChange={set('first_name')} autoComplete="given-name" autoFocus /></Field>
          <Field label="Nom"><input className="input lg" value={f.last_name} onChange={set('last_name')} autoComplete="family-name" /></Field>
        </div>
      )
    },
    {
      title: 'Ton e-mail', subtitle: 'Pour te connecter et recevoir les infos importantes.', ok: emailOk,
      body: <Field label="E-mail"><input className="input lg" type="email" value={f.email} onChange={set('email')} autoComplete="email" autoFocus inputMode="email" /></Field>
    },
    {
      title: 'Choisis un mot de passe', subtitle: '8 caractères minimum.', ok: f.password.length >= 8,
      body: (
        <>
          <Field label="Mot de passe"><input className="input lg" type="password" value={f.password} onChange={set('password')} autoComplete="new-password" autoFocus /></Field>
          <div className="pw-meter"><span style={{ width: `${Math.min(100, f.password.length * 8)}%` }} className={f.password.length >= 12 ? 'strong' : f.password.length >= 8 ? 'ok' : ''} /></div>
        </>
      )
    }
  ];
  const s = screens[step];
  const last = step === screens.length - 1;

  return (
    <StepScreen step={step} total={screens.length} onBack={back} title={s.title} subtitle={s.subtitle}
      cta={() => (last ? create() : setStep(step + 1))} ctaLabel={last ? 'Créer mon compte' : 'Continuer'} ctaDisabled={!s.ok} busy={busy}
      secondary={step === 0 && <p className="muted center small">Déjà inscrit ? <Link className="link-strong" to="/login">Connexion</Link></p>}>
      <form onSubmit={(e) => { e.preventDefault(); if (s.ok) (last ? create() : setStep(step + 1)); }}>
        {s.body}
        {error && <div className="alert" style={{ marginTop: 14 }}>{error}</div>}
        <button hidden />
      </form>
    </StepScreen>
  );
}
