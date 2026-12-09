import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, sportEmoji } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Icon } from '../components/Icon.jsx';
import { Field, Spinner } from '../components/ui.jsx';
import { ChoiceCard, StepScreen, SuccessScreen } from '../components/flow.jsx';
import IdCapture from '../components/IdCapture.jsx';

export const REASONS = [
  { key: 'new', icon: 'sparkle', title: 'Je débute', text: 'Première inscription dans un club' },
  { key: 'transfer', icon: 'arrow', title: 'Je viens d’un autre club', text: 'Mutation ou changement de club' },
  { key: 'returning', icon: 'check', title: 'Je suis déjà au club', text: 'Je crée juste mon compte' },
  { key: 'trial', icon: 'calendar', title: 'Je veux faire un essai', text: 'Quelques séances pour découvrir' },
  { key: 'coach', icon: 'whistle', title: 'Je viens encadrer', text: 'Entraîneur, éducateur, bénévole' },
  { key: 'other', icon: 'megaphone', title: 'Autre raison', text: 'Explique en dessous' }
];
const ID_TYPES = [
  { key: 'id_card', icon: 'idcard', title: 'Carte d’identité', text: 'Recto et verso' },
  { key: 'passport', icon: 'passport', title: 'Passeport', text: 'Page avec la photo' },
  { key: 'residence_permit', icon: 'idcard', title: 'Titre de séjour', text: 'Recto et verso' }
];

const STATUS = {
  pending: { label: 'En attente', cls: 'warn', icon: 'clock' },
  approved: { label: 'Acceptée', cls: 'ok', icon: 'check' },
  rejected: { label: 'Refusée', cls: 'bad', icon: 'x' }
};

// Accueil sans club : mes demandes + rejoindre un club
export function JoinHome() {
  const { user, clubs, refresh, logout } = useAuth();
  const nav = useNavigate();
  const [requests, setRequests] = useState(null);

  const load = useCallback(() => api.get('/join-requests/mine').then((d) => setRequests(d.requests)), []);
  useEffect(() => {
    load();
    const t = setInterval(async () => { await load(); const me = await refresh(); if (me?.clubs?.length && !clubs.length) nav(`/c/${me.clubs[0].id}`); }, 20000);
    return () => clearInterval(t);
  }, [load, refresh, nav, clubs.length]);

  if (!requests) return <div className="center-screen"><Spinner /></div>;
  if (!requests.length) return <JoinFlow />;

  return (
    <div className="step-screen">
      <header className="step-top">
        {clubs.length ? <button className="icon-btn ghost" onClick={() => nav(`/c/${clubs[0].id}`)} aria-label="Retour"><Icon name="back" /></button> : <span className="step-top-spacer" />}
        <span className="step-top-spacer" />
        <button className="btn ghost sm" onClick={logout}>Déconnexion</button>
      </header>
      <div className="step-body">
        <h1 className="step-title">Salut {user.first_name}</h1>
        <p className="step-subtitle">Voici où en sont tes demandes.</p>
        <div className="stack">
          {requests.map((r) => (
            <article key={r.id} className={`card req-card ${r.status}`}>
              <span className="club-badge" style={{ background: r.color }}>{sportEmoji(r.sport)}</span>
              <div className="grow">
                <strong>{r.club_name}</strong>
                <span className="muted small">{r.relation === 'parent' ? `Pour ${r.child_first_name} ${r.child_last_name}` : r.requested_role === 'coach' ? 'En tant qu’entraîneur' : 'Pour moi'}{r.club_city ? ` · ${r.club_city}` : ''}</span>
                {r.status === 'pending' && <span className="muted tiny">Le bureau du club va vérifier ta demande. Tu recevras une notification.</span>}
                {r.status === 'rejected' && r.rejection_reason && <span className="small c-bad">Motif : {r.rejection_reason}</span>}
              </div>
              <span className={`pill ${STATUS[r.status].cls}`}><Icon name={STATUS[r.status].icon} size={12} stroke={2.6} /> {STATUS[r.status].label}</span>
              {r.status === 'approved' && <Link className="btn primary sm" to={`/c/${r.club_id}`}>Ouvrir</Link>}
              {r.status === 'pending' && (
                <button className="btn ghost sm" onClick={async () => { if (window.confirm('Annuler cette demande ?')) { await api.del(`/join-requests/${r.id}`); load(); } }}>Annuler</button>
              )}
            </article>
          ))}
        </div>
      </div>
      <footer className="step-footer">
        <Link to="/join/new" className="btn primary xl">Rejoindre un autre club</Link>
        <Link to="/onboarding" className="btn ghost xl"><Icon name="building" size={18} /> Créer mon club</Link>
      </footer>
    </div>
  );
}

// Parcours : club → pour qui → (enfant) → pièce d'identité → photos → récap → envoyé
export function JoinFlow() {
  const { user, clubs } = useAuth();
  const nav = useNavigate();
  const isCoach = user.account_type === 'coach';
  const [step, setStep] = useState('club');
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [club, setClub] = useState(null);
  const [relation, setRelation] = useState(isCoach ? 'self' : '');
  const [child, setChild] = useState({ first_name: '', last_name: user.last_name, birth_date: '' });
  const [idType, setIdType] = useState('');
  const [front, setFront] = useState(null);
  const [back, setBack] = useState(null);
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState(isCoach ? 'coach' : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (step !== 'club') return;
    const t = setTimeout(() => api.get(`/clubs-directory?q=${encodeURIComponent(q)}`).then((d) => setResults(d.clubs)).catch(() => setResults([])), 220);
    return () => clearTimeout(t);
  }, [q, step]);

  const order = ['club', ...(isCoach ? [] : ['who']), ...(relation === 'parent' ? ['child'] : []), 'reason', 'idtype', 'front', ...(idType && idType !== 'passport' ? ['back'] : []), 'review'];
  const idx = order.indexOf(step);
  const go = (s) => { setError(''); setStep(s); };
  const next = () => go(order[idx + 1]);
  const prev = () => (idx > 0 ? go(order[idx - 1]) : clubs.length ? nav(`/c/${clubs[0].id}`) : nav('/join'));

  async function send() {
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('club_id', club.id);
      fd.append('relation', relation);
      fd.append('id_type', idType);
      if (relation === 'parent') {
        fd.append('child_first_name', child.first_name);
        fd.append('child_last_name', child.last_name);
        if (child.birth_date) fd.append('child_birth_date', child.birth_date);
      }
      if (message.trim()) fd.append('message', message.trim());
      fd.append('reason', reason);
      fd.append('id_front', front, 'recto.jpg');
      if (back && idType !== 'passport') fd.append('id_back', back, 'verso.jpg');
      const res = await fetch('/api/join-requests', { method: 'POST', credentials: 'include', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
      go('done');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (step === 'front' || step === 'back') {
    return (
      <IdCapture key={step} docType={idType} side={step}
        onCancel={() => go('idtype')}
        onDone={(blob) => { if (step === 'front') setFront(blob); else setBack(blob); next(); }} />
    );
  }

  if (step === 'done') {
    return (
      <div className="step-screen">
        <SuccessScreen title="Demande envoyée"
          text={`Le bureau de ${club.name} va vérifier ta demande. Tu recevras une notification dès qu’elle est acceptée. Ta pièce d’identité sera supprimée juste après.`}>
          <button className="btn primary xl" onClick={() => { window.location.href = '/join'; }}>Suivre ma demande</button>
        </SuccessScreen>
      </div>
    );
  }

  const total = order.length;
  const common = { step: idx, total, onBack: prev };

  if (step === 'club') {
    return (
      <StepScreen {...common} title={isCoach ? 'Quel club entraînes-tu ?' : 'Quel club veux-tu rejoindre ?'} subtitle="Cherche par nom, par ville, ou entre le code du club (6 caractères)."
        cta={next} ctaDisabled={!club}
        secondary={<Link to="/onboarding" className="btn ghost xl"><Icon name="building" size={18} /> Je veux créer mon club</Link>}>
        <label className="search big">
          <Icon name="search" size={20} />
          <input value={q} onChange={(e) => { setQ(e.target.value); setClub(null); }} placeholder="Nom, ville ou code club" autoFocus aria-label="Rechercher un club" />
        </label>
        <div className="club-results">
          {results === null ? <Spinner /> : results.length === 0 ? (
            <p className="muted small center">Aucun club trouvé. Demande le code au bureau de ton club.</p>
          ) : results.map((c) => (
            <button key={c.id} type="button" className={`club-result ${club?.id === c.id ? 'on' : ''}`} disabled={c.is_member && !isCoach} onClick={() => setClub(c)}>
              <span className="club-badge" style={{ background: c.color }}>{sportEmoji(c.sport)}</span>
              <span className="grow"><strong>{c.name}</strong><span className="muted small">{[c.city, `${c.members} membres`].filter(Boolean).join(' · ')}</span></span>
              {c.is_member ? <span className="pill ok">Déjà membre</span> : c.pending ? <span className="pill warn">En attente</span> : <span className="pill"><Icon name="shield-check" size={12} /> Vérifié</span>}
            </button>
          ))}
        </div>
      </StepScreen>
    );
  }

  if (step === 'who') {
    return (
      <StepScreen {...common} title="Pour qui ?" subtitle={`Tu rejoins ${club.name}…`} cta={next} ctaDisabled={!relation}>
        <div className="choices">
          <ChoiceCard icon="user" title="Pour moi" text="Je suis joueur ou joueuse" selected={relation === 'self'} onClick={() => setRelation('self')} />
          <ChoiceCard icon="child" title="Pour mon enfant" text="Je suis parent ou responsable légal" selected={relation === 'parent'} onClick={() => setRelation('parent')} />
        </div>
      </StepScreen>
    );
  }

  if (step === 'child') {
    const ok = child.first_name.trim() && child.last_name.trim();
    return (
      <StepScreen {...common} title="Ton enfant" subtitle="Le club l’ajoutera à la bonne équipe." cta={next} ctaDisabled={!ok}>
        <div className="stack">
          <Field label="Prénom"><input className="input lg" value={child.first_name} onChange={(e) => setChild({ ...child, first_name: e.target.value })} autoFocus /></Field>
          <Field label="Nom"><input className="input lg" value={child.last_name} onChange={(e) => setChild({ ...child, last_name: e.target.value })} /></Field>
          <Field label="Date de naissance"><input className="input lg" type="date" value={child.birth_date} onChange={(e) => setChild({ ...child, birth_date: e.target.value })} /></Field>
        </div>
      </StepScreen>
    );
  }

  if (step === 'reason') {
    const who = relation === 'parent' ? child.first_name || 'ton enfant' : 'toi';
    const list = isCoach ? REASONS.filter((r) => ['coach', 'transfer', 'other'].includes(r.key)) : REASONS.filter((r) => r.key !== 'coach');
    return (
      <StepScreen {...common} title={relation === 'parent' ? `Pourquoi ${who} rejoint le club ?` : 'Pourquoi tu rejoins le club ?'}
        subtitle="Ça aide le bureau à te placer dans la bonne équipe." cta={next} ctaDisabled={!reason}>
        <div className="choices compact">
          {list.map((r) => <ChoiceCard key={r.key} {...r} selected={reason === r.key} onClick={() => setReason(r.key)} />)}
        </div>
        <Field label="Précise si tu veux (optionnel)">
          <textarea className="input textarea" rows={3} value={message} onChange={(e) => setMessage(e.target.value)}
            placeholder={relation === 'parent' ? 'ex : il a joué 2 ans en U11 au FC Pantin, poste gardien' : 'ex : je joue milieu, niveau départemental'} maxLength={500} />
        </Field>
      </StepScreen>
    );
  }

  if (step === 'idtype') {
    return (
      <StepScreen {...common} title="Vérifions ton identité"
        subtitle={relation === 'parent' ? 'C’est ta pièce à toi, l’adulte responsable, qui est demandée.' : 'Le club vérifie qui le rejoint, pour la sécurité de tous.'}
        cta={() => { setFront(null); setBack(null); next(); }} ctaLabel="Prendre la photo" ctaDisabled={!idType}>
        <div className="choices">
          {ID_TYPES.map((t) => <ChoiceCard key={t.key} {...t} selected={idType === t.key} onClick={() => setIdType(t.key)} />)}
        </div>
        <div className="privacy-note">
          <Icon name="lock" size={18} />
          <p>Seul le bureau du club voit ta pièce, le temps de valider ta demande. Elle est <strong>supprimée automatiquement</strong> juste après.</p>
        </div>
      </StepScreen>
    );
  }

  // Récapitulatif
  const frontUrl = front ? URL.createObjectURL(front) : null;
  const backUrl = back && idType !== 'passport' ? URL.createObjectURL(back) : null;
  return (
    <StepScreen {...common} title="Tout est bon ?" subtitle="Vérifie avant d’envoyer ta demande." cta={send} ctaLabel="Envoyer ma demande" busy={busy}>
      <div className="card recap">
        <div className="recap-row"><span className="club-badge sm" style={{ background: club.color }}>{sportEmoji(club.sport)}</span><div><span className="muted tiny">Club</span><strong>{club.name}</strong></div></div>
        <div className="recap-row"><span className="recap-icon"><Icon name={relation === 'parent' ? 'child' : isCoach ? 'whistle' : 'user'} size={18} /></span>
          <div><span className="muted tiny">{isCoach ? 'Rôle' : 'Pour'}</span><strong>{isCoach ? 'Entraîneur' : relation === 'parent' ? `${child.first_name} ${child.last_name}` : `${user.first_name} ${user.last_name}`}</strong></div>
        </div>
        <div className="recap-row"><span className="recap-icon"><Icon name="sparkle" size={18} /></span>
          <div><span className="muted tiny">Motif</span><strong>{REASONS.find((r) => r.key === reason)?.title}</strong>{message && <span className="muted small">« {message} »</span>}</div>
          <button type="button" className="btn ghost sm" onClick={() => go('reason')}>Modifier</button>
        </div>
        <div className="recap-ids">
          {frontUrl && <figure><img src={frontUrl} alt="Recto" /><figcaption>{idType === 'passport' ? 'Page photo' : 'Recto'}</figcaption></figure>}
          {backUrl && <figure><img src={backUrl} alt="Verso" /><figcaption>Verso</figcaption></figure>}
        </div>
        <button type="button" className="btn ghost sm" onClick={() => go('front')}>Refaire les photos</button>
      </div>
      {error && <div className="alert">{error}</div>}
    </StepScreen>
  );
}
