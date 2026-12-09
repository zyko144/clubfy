import { Icon } from './Icon.jsx';

// Fond animé : lueurs vertes qui dérivent lentement
export function GlowBackground() {
  return (
    <div className="glow-bg" aria-hidden="true">
      <span className="glow g1" />
      <span className="glow g2" />
      <span className="glow g3" />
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
