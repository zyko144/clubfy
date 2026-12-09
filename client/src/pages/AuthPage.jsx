import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Field } from '../components/ui.jsx';

export default function AuthPage({ mode }) {
  const isLogin = mode === 'login';
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') || '/';
  const [form, setForm] = useState({ first_name: '', last_name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={next} replace />;

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.post(isLogin ? '/auth/login' : '/auth/register', form);
      await refresh();
      nav(next, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const keepNext = next !== '/' ? `?next=${encodeURIComponent(next)}` : '';

  return (
    <div className="auth">
      <aside className="auth-side">
        <div className="logo light"><span className="logo-mark">C</span>Clubly</div>
        <div>
          <h2>Le bureau de ton club,<br />dans une appli.</h2>
          <ul className="auth-points">
            <li>Membres, équipes et familles</li>
            <li>Planning et convocations</li>
            <li>Cotisations et relances</li>
            <li>Certificats et licences</li>
          </ul>
        </div>
        <p className="tiny">Gratuit pour les clubs de moins de 50 membres.</p>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <div className="logo mobile-only"><span className="logo-mark">C</span>Clubly</div>
          <h1>{isLogin ? 'Bon retour 👋' : 'Créer ton compte'}</h1>
          <p className="muted">{isLogin ? 'Connecte-toi pour retrouver ton club.' : 'Pour gérer ton club ou rejoindre celui de tes enfants.'}</p>

          <form onSubmit={submit} className="stack">
            {!isLogin && (
              <div className="row2">
                <Field label="Prénom"><input className="input" value={form.first_name} onChange={set('first_name')} autoComplete="given-name" required /></Field>
                <Field label="Nom"><input className="input" value={form.last_name} onChange={set('last_name')} autoComplete="family-name" required /></Field>
              </div>
            )}
            <Field label="E-mail"><input className="input" type="email" value={form.email} onChange={set('email')} autoComplete="email" required /></Field>
            <Field label="Mot de passe" hint={!isLogin ? '8 caractères minimum' : null}>
              <input className="input" type="password" value={form.password} onChange={set('password')} autoComplete={isLogin ? 'current-password' : 'new-password'} required minLength={isLogin ? 1 : 8} />
            </Field>
            {error && <div className="alert">{error}</div>}
            <button className="btn primary lg" disabled={busy}>{busy ? '…' : isLogin ? 'Se connecter' : 'Créer mon compte'}</button>
          </form>

          <p className="muted center small">
            {isLogin ? <>Pas encore de compte ? <Link to={`/register${keepNext}`}>Inscription</Link></>
              : <>Déjà inscrit ? <Link to={`/login${keepNext}`}>Connexion</Link></>}
          </p>
        </div>
      </main>
    </div>
  );
}
