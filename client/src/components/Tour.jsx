import { useEffect, useLayoutEffect, useState } from 'react';
import { Icon } from './Icon.jsx';

// Visite guidée : écrans d'intro puis projecteur sur les vraies zones de l'appli
export function tourSteps(role, clubName) {
  const staff = role !== 'member';
  return [
    { intro: true, emoji: '👋', title: `Bienvenue à ${clubName}`, text: 'Petit tour de l’appli en 30 secondes. Tu pourras le revoir quand tu veux depuis ton profil.' },
    { target: 'next', title: 'Ton prochain rendez-vous', text: 'Entraînement ou match : il est toujours encadré en vert ici. Réponds présent ou absent en un tap.' },
    { target: 'actions', title: 'Les raccourcis', text: staff ? 'Crée un événement, ajoute un membre ou publie une annonce directement d’ici.' : 'Messages, planning, documents et cotisation : tout est à un tap.' },
    { target: 'nav-chat', title: 'La messagerie du club', text: 'Un groupe pour tout le club, un par équipe' + (staff ? ', et un pour le bureau et les coachs.' : '.') + ' Photos, fichiers, vocaux, réactions.' },
    { target: 'nav-planning', title: 'Le planning', text: 'Tous les entraînements et matchs, filtrés par équipe, avec les présences.' },
    ...(staff ? [{ target: 'nav-members', title: 'Les membres', text: 'Fiches, familles, documents et cotisations de chaque joueur.' }] : []),
    { target: 'nav-more', title: 'Tout le reste', text: 'Annonces, sections, documents, cotisations… rangés par catégorie dans « Plus ».' },
    { target: 'profile', title: 'Ton profil', text: 'Ton compte, le thème, les notifications, changer de club et la déconnexion.' },
    { intro: true, emoji: '🚀', title: 'C’est parti !', text: staff ? 'Commence par inviter tes familles avec le code du club.' : 'Pense à activer les notifications pour ne rien rater.' }
  ];
}

function findTarget(name) {
  const els = [...document.querySelectorAll(`[data-tour="${name}"]`)];
  return els.find((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  });
}

export default function Tour({ steps, onFinish }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const step = steps[i];

  useLayoutEffect(() => {
    if (step.intro) return setRect(null);
    const el = findTarget(step.target);
    if (!el) return setRect(null);
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const place = () => {
      const r = el.getBoundingClientRect();
      setRect({ x: r.left - 8, y: r.top - 8, w: r.width + 16, h: r.height + 16 });
    };
    place();
    const t = setTimeout(place, 380);
    window.addEventListener('resize', place);
    return () => { clearTimeout(t); window.removeEventListener('resize', place); };
  }, [i, step]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onFinish();
      if (e.key === 'ArrowRight' || e.key === 'Enter') next();
      if (e.key === 'ArrowLeft') setI((v) => Math.max(0, v - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const next = () => (i < steps.length - 1 ? setI(i + 1) : onFinish());
  const vh = window.innerHeight;
  const below = rect && rect.y + rect.h / 2 < vh / 2;
  const bubbleStyle = rect
    ? below ? { top: Math.min(rect.y + rect.h + 14, vh - 230) } : { bottom: Math.max(vh - rect.y + 14, 16) }
    : {};

  return (
    <div className={`tour ${step.intro ? 'is-intro' : ''}`} role="dialog" aria-modal="true" aria-label="Visite guidée">
      {rect ? (
        <div className="tour-spot" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} />
      ) : <div className="tour-dim" />}
      <div className={`tour-card ${rect ? 'anchored' : 'center'}`} style={bubbleStyle} key={i}>
        {step.intro && <div className="tour-emoji">{step.emoji}</div>}
        <div className="tour-dots">{steps.map((_, k) => <span key={k} className={k === i ? 'on' : k < i ? 'done' : ''} />)}</div>
        <h3>{step.title}</h3>
        <p>{step.text}</p>
        <div className="tour-actions">
          {i < steps.length - 1 ? <button className="btn ghost" onClick={onFinish}>Passer</button> : <span />}
          <div className="row gap">
            {i > 0 && <button className="icon-btn glass-btn" onClick={() => setI(i - 1)} aria-label="Précédent"><Icon name="back" size={18} /></button>}
            <button className="btn primary" onClick={next}>{i === 0 ? 'Commencer' : i === steps.length - 1 ? 'Terminer' : 'Suivant'} <Icon name="arrow" size={16} /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
