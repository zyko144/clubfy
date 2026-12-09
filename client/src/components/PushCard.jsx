import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { pushSupport, enablePush, disablePush, currentSubscription } from '../lib/push.js';
import { Icon } from './Icon.jsx';

// Carte d'activation des notifications push (accueil + page notifications)
export default function PushCard({ compact, onDismiss }) {
  const [state, setState] = useState(() => pushSupport());
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [serverOn, setServerOn] = useState(true);

  useEffect(() => {
    currentSubscription().then((s) => setSubscribed(Boolean(s))).catch(() => {});
    api.get('/push/key').then((d) => setServerOn(d.enabled)).catch(() => setServerOn(false));
  }, []);

  if (!serverOn) return compact ? null : <p className="muted small">Les notifications push ne sont pas encore configurées sur le serveur. Tu les retrouves quand même ici, dans l'appli.</p>;
  if (compact && (subscribed || state === 'denied' || state === 'unsupported')) return null;

  async function on() {
    setBusy(true);
    setMsg('');
    try {
      await enablePush();
      setSubscribed(true);
      setState('granted');
      await api.post('/push/test');
    } catch (e) {
      setMsg(e.message);
      setState(pushSupport());
    } finally {
      setBusy(false);
    }
  }

  async function off() {
    setBusy(true);
    await disablePush();
    setSubscribed(false);
    setBusy(false);
  }

  if (state === 'ios-install') {
    return (
      <section className={`card push-card ${compact ? 'compact' : ''}`}>
        <span className="push-icon"><Icon name="bell" size={20} /></span>
        <div className="grow">
          <strong>Reçois les convocations sur ton iPhone</strong>
          <p className="muted small">Touche <b>Partager</b> puis <b>Sur l’écran d’accueil</b>, ouvre Clubly depuis l’icône, puis active les notifications.</p>
        </div>
        {onDismiss && <button className="icon-btn ghost sm" onClick={onDismiss} aria-label="Masquer"><Icon name="x" size={16} /></button>}
      </section>
    );
  }

  return (
    <section className={`card push-card ${compact ? 'compact' : ''}`}>
      <span className="push-icon"><Icon name="bell" size={20} /></span>
      <div className="grow">
        <strong>{subscribed ? 'Notifications activées sur cet appareil' : 'Active les notifications'}</strong>
        <p className="muted small">
          {state === 'denied' ? 'Bloquées dans ton navigateur : autorise-les dans les réglages du site.'
            : state === 'unsupported' ? 'Ton navigateur ne gère pas les notifications push.'
            : subscribed ? 'Convocations, rappels la veille, changements et infos du club.'
            : 'Convocations, rappels la veille des matchs, changements d’horaire, infos du club.'}
        </p>
        {msg && <p className="small c-bad">{msg}</p>}
      </div>
      {state !== 'denied' && state !== 'unsupported' && (
        subscribed
          ? !compact && <button className="btn ghost sm" onClick={off} disabled={busy}>Désactiver</button>
          : <button className="btn primary sm" onClick={on} disabled={busy}>{busy ? '…' : 'Activer'}</button>
      )}
      {compact && onDismiss && !subscribed && <button className="icon-btn ghost sm" onClick={onDismiss} aria-label="Masquer"><Icon name="x" size={16} /></button>}
    </section>
  );
}
