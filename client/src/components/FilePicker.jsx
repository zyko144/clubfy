import { useRef, useState } from 'react';
import { shrinkImage } from '../lib/api.js';
import { Icon } from './Icon.jsx';

// Bouton d'envoi de fichier (photo ou PDF), avec appareil photo sur mobile
export default function FilePicker({ onFile, label = 'Ajouter', busy, compact }) {
  const ref = useRef(null);
  const [err, setErr] = useState('');

  async function pick(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setErr('');
    if (f.size > 20 * 1024 * 1024) return setErr('Fichier trop lourd (4 Mo max)');
    const file = await shrinkImage(f);
    if (file.size > 4 * 1024 * 1024) return setErr('Fichier trop lourd (4 Mo max). Prends plutôt une photo du document.');
    onFile(file);
  }

  return (
    <>
      <button type="button" className={`btn ${compact ? 'soft sm' : 'soft'}`} onClick={() => ref.current?.click()} disabled={busy}>
        <Icon name={busy ? 'clock' : 'upload'} size={16} /> {busy ? 'Envoi…' : label}
      </button>
      <input ref={ref} type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif" hidden onChange={pick} />
      {err && <span className="field-error">{err}</span>}
    </>
  );
}
