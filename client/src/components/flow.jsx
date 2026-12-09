import { Icon } from './Icon.jsx';

// Fond animé : lueurs vertes qui dérivent lentement
export function GlowBackground() {
  return (
    <div className="glow-bg" aria-hidden="true">
      <span className="glow g1" />
      <span className="glow g2" />
      <span className="glow g3" />
      <Silk />
    </div>
  );
}

// Écran d'une étape (style Revolut) : retour + progression, gros titre, contenu, bouton fixe en bas
export function StepScreen({ step, total, onBack, title, subtitle, children, cta, ctaLabel = 'Continuer', ctaDisabled, busy, secondary, wide }) {
  return (
    <div className={`step-screen ${wide ? 'wide' : ''}`}>
      <header className="step-top">
        {onBack ? (
          <button type="button" className="icon-btn ghost" onClick={onBack} aria-label="Retour"><Icon name="back" /></button>
        ) : <span className="step-top-spacer" />}
        {total > 1 && (
          <div className="step-progress" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={step + 1}>
            {Array.from({ length: total }, (_, i) => <span key={i} className={i <= step ? 'on' : ''} />)}
          </div>
        )}
        <span className="step-top-spacer" />
      </header>

      <div className="step-body" key={step}>
        {title && <h1 className="step-title">{title}</h1>}
        {subtitle && <p className="step-subtitle">{subtitle}</p>}
        <div className="step-content">{children}</div>
      </div>

      {(cta || secondary) && (
        <footer className="step-footer">
          {cta && (
            <button type="button" className="btn primary xl" onClick={cta} disabled={ctaDisabled || busy}>
              {busy ? <span className="btn-spinner" /> : ctaLabel}
            </button>
          )}
          {secondary}
        </footer>
      )}
    </div>
  );
}

// Grande carte de choix (radio)
export function ChoiceCard({ icon, title, text, selected, onClick, badge }) {
  return (
    <button type="button" className={`choice ${selected ? 'on' : ''}`} onClick={onClick} aria-pressed={selected}>
      <span className="choice-icon"><Icon name={icon} size={22} /></span>
      <span className="choice-text">
        <strong>{title}{badge && <em className="choice-badge">{badge}</em>}</strong>
        {text && <span>{text}</span>}
      </span>
      <span className="choice-radio" aria-hidden="true">{selected && <Icon name="check" size={14} stroke={3} />}</span>
    </button>
  );
}

// Écran de réussite animé
export function SuccessScreen({ title, text, children }) {
  return (
    <div className="success-screen">
      <div className="success-check"><Icon name="check" size={44} stroke={2.6} /></div>
      <h1 className="step-title center">{title}</h1>
      {text && <p className="step-subtitle center">{text}</p>}
      <div className="success-actions">{children}</div>
    </div>
  );
}

// Fond « tissu soyeux » façon Revolut, teinté à la couleur du club, qui s'assombrit en descendant
export function Silk() {
  return (
    <div className="silk">
      <svg viewBox="0 0 400 600" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">
        <defs>
          <linearGradient id="sk-a" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: 'color-mix(in srgb, var(--club, #16a34a) 35%, #0b1410)' }} />
            <stop offset=".45" style={{ stopColor: 'color-mix(in srgb, var(--club, #16a34a) 70%, #dfffea)' }} />
            <stop offset="1" style={{ stopColor: 'color-mix(in srgb, var(--club, #16a34a) 30%, #050806)' }} />
          </linearGradient>
          <linearGradient id="sk-b" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity=".55" />
            <stop offset=".5" stopColor="#fff" stopOpacity="0" />
            <stop offset="1" stopColor="#000" stopOpacity=".5" />
          </linearGradient>
          <radialGradient id="sk-c" cx=".3" cy=".25" r=".8">
            <stop offset="0" stopColor="#fff" stopOpacity=".35" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <filter id="sk-weave" x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="1.4 0.55" numOctaves="2" seed="7" result="n" />
            <feColorMatrix in="n" type="saturate" values="0" />
            <feComponentTransfer><feFuncA type="linear" slope=".55" /></feComponentTransfer>
            <feComposite in2="SourceGraphic" operator="in" />
          </filter>
          <filter id="sk-soft"><feGaussianBlur stdDeviation="10" /></filter>
        </defs>
        <rect width="400" height="600" fill="url(#sk-a)" />
        <g filter="url(#sk-soft)">
          <path d="M-60 120 C 80 40, 160 260, 320 150 S 520 40, 520 140 L 520 330 C 380 260, 260 420, 120 330 S -80 300, -60 300 Z" fill="url(#sk-b)" />
          <path d="M-40 360 C 100 260, 220 470, 360 340 S 520 320, 520 360 L 520 520 C 360 470, 240 600, 80 500 S -60 480, -40 480 Z" fill="url(#sk-b)" opacity=".8" />
          <ellipse cx="250" cy="250" rx="150" ry="110" fill="url(#sk-c)" />
          <path d="M120 -20 C 200 120, 120 260, 230 380 S 260 560, 200 640" stroke="#000" strokeOpacity=".28" strokeWidth="38" fill="none" />
          <path d="M300 -20 C 380 140, 280 280, 380 420" stroke="#fff" strokeOpacity=".22" strokeWidth="26" fill="none" />
        </g>
        <rect width="400" height="600" fill="#fff" filter="url(#sk-weave)" opacity=".16" style={{ mixBlendMode: 'overlay' }} />
      </svg>
    </div>
  );
}
