import { useTheme } from '../lib/theme.js';
import { Icon } from './Icon.jsx';

export default function ThemeToggle({ withLabel, className = '' }) {
  const [theme, toggle] = useTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Passer en thème clair' : 'Passer en thème sombre';
  if (withLabel) {
    return (
      <button type="button" className={className} onClick={toggle} aria-label={label}>
        <Icon name={dark ? 'sun' : 'moon'} /> {dark ? 'Thème clair' : 'Thème sombre'}
      </button>
    );
  }
  return (
    <button type="button" className={`icon-btn ghost ${className}`} onClick={toggle} aria-label={label} title={label}>
      <Icon name={dark ? 'sun' : 'moon'} size={18} />
    </button>
  );
}
