import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, sportEmoji } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Spinner } from '../components/ui.jsx';

export default function InvitePage() {
  const { token } = useParams();
  const { user, loading, refresh } = useAuth();
  const nav = useNavigate();
  const [inv, setInv] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get(`/invitations/${token}`).then((d) => setInv(d.invitation)).catch((e) => setError(e.message));
  }, [token]);

  async function accept() {
    setBusy(true);
    try {
      const { club_id } = await api.post(`/invitations/${token}/accept`);
      await refresh();
      nav(`/c/${club_id}`, { replace: true });
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  const next = encodeURIComponent(`/invite/${token}`);

  return (
    <div className="center-screen invite-page">
      <div className="auth-card">
        <div className="logo"><span className="logo-mark">C</span>Clubly</div>
        {error ? (
          <>
            <h1>Oups</h1>
            <div className="alert">{error}</div>
            <Link to="/" className="btn soft">Retour à l'accueil</Link>
          </>
        ) : !inv || loading ? <Spinner /> : (
          <>
            <span className="club-badge xl" style={{ background: inv.color }}>{sportEmoji(inv.sport)}</span>
            <h1>Rejoins {inv.club_name}</h1>
            <p className="muted">
              {inv.member_first_name
                ? inv.relation === 'parent'
                  ? <>Tu es invité en tant que parent de <strong>{inv.member_first_name} {inv.member_last_name}</strong> : planning, convocations, cotisation et documents.</>
                  : <>Ta fiche <strong>{inv.member_first_name} {inv.member_last_name}</strong> t'attend.</>
                : <>Tu es invité à rejoindre le club{inv.role === 'admin' ? ' en tant que membre du bureau' : inv.role === 'coach' ? ' en tant qu’entraîneur' : ''}.</>}
            </p>
            {user ? (
              <button className="btn primary lg" disabled={busy} onClick={accept}>{busy ? '…' : `Rejoindre en tant que ${user.first_name}`}</button>
            ) : (
              <div className="stack">
                <Link to={`/register?next=${next}`} className="btn primary lg">Créer mon compte</Link>
                <Link to={`/login?next=${next}`} className="btn soft lg">J'ai déjà un compte</Link>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
