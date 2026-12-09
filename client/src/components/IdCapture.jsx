import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';

// Format des pièces : carte ID-1 (85,6 × 54 mm) ou passeport ouvert (125 × 88 mm)
const RATIO = { id_card: 85.6 / 54, residence_permit: 85.6 / 54, passport: 125 / 88 };
const MAX_W = 1400;

/**
 * Photo d'une pièce d'identité dans un cadre dessiné (façon Revolut).
 * Caméra arrière en direct → l'utilisateur cadre → on recadre exactement sur le cadre → aperçu → valider / reprendre.
 * Pas d'import depuis la galerie : si la caméra n'est pas disponible, on ouvre l'appareil photo du téléphone.
 */
export default function IdCapture({ docType = 'id_card', side = 'front', onDone, onCancel }) {
  const videoRef = useRef(null);
  const frameRef = useRef(null);
  const streamRef = useRef(null);
  const fallbackRef = useRef(null);
  const [state, setState] = useState('starting'); // starting | live | preview | unavailable
  const [shot, setShot] = useState(null); // { blob, url }
  const [flash, setFlash] = useState(false);
  const ratio = RATIO[docType] ?? RATIO.id_card;

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const start = useCallback(async () => {
    setState('starting');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera api');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false
      });
      streamRef.current = stream;
      const v = videoRef.current;
      v.srcObject = stream;
      await v.play();
      setState('live');
    } catch {
      setState('unavailable');
    }
  }, []);

  useEffect(() => {
    start();
    return stop;
  }, [start, stop]);

  useEffect(() => () => shot?.url && URL.revokeObjectURL(shot.url), [shot]);

  function capture() {
    const v = videoRef.current;
    const frame = frameRef.current;
    if (!v?.videoWidth || !frame) return;
    // Correspondance cadre (écran) → pixels de la vidéo (object-fit: cover)
    const vb = v.getBoundingClientRect();
    const fb = frame.getBoundingClientRect();
    const scale = Math.max(vb.width / v.videoWidth, vb.height / v.videoHeight);
    const offX = (v.videoWidth * scale - vb.width) / 2;
    const offY = (v.videoHeight * scale - vb.height) / 2;
    const sx = (fb.left - vb.left + offX) / scale;
    const sy = (fb.top - vb.top + offY) / scale;
    const sw = fb.width / scale;
    const sh = fb.height / scale;
    const outW = Math.min(MAX_W, Math.round(sw));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = Math.round(outW / ratio);
    canvas.getContext('2d').drawImage(v, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    setFlash(true);
    setTimeout(() => setFlash(false), 180);
    canvas.toBlob((blob) => {
      if (!blob) return;
      setShot({ blob, url: URL.createObjectURL(blob) });
      setState('preview');
      stop();
    }, 'image/jpeg', 0.86);
  }

  // Secours : appareil photo natif du téléphone (capture=environment), recadré au bon format
  function fromNativeCamera(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const r = img.width / img.height;
      let sw = img.width, sh = img.height;
      if (r > ratio) sw = img.height * ratio; else sh = img.width / ratio;
      const outW = Math.min(MAX_W, Math.round(sw));
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = Math.round(outW / ratio);
      canvas.getContext('2d').drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => blob && (setShot({ blob, url: URL.createObjectURL(blob) }), setState('preview')), 'image/jpeg', 0.86);
    };
    img.src = url;
  }

  const sideLabel = docType === 'passport' ? 'la page photo de ton passeport' : side === 'front' ? 'le recto de ta pièce' : 'le verso de ta pièce';

  return (
    <div className="idcap">
      <div className="idcap-stage">
        <video ref={videoRef} className="idcap-video" playsInline muted aria-hidden={state !== 'live'} />
        {state === 'preview' && shot && <img className="idcap-preview" src={shot.url} alt="Photo prise" />}

        <div className="idcap-mask" aria-hidden="true">
          <div ref={frameRef} className={`idcap-frame ${state}`} style={{ aspectRatio: String(ratio) }}>
            <i className="c tl" /><i className="c tr" /><i className="c bl" /><i className="c br" />
            {state === 'live' && <span className="idcap-scan" />}
            {state === 'live' && docType !== 'passport' && side === 'front' && <span className="idcap-hint-photo" />}
          </div>
        </div>
        {flash && <div className="idcap-flash" />}

        <div className="idcap-top">
          <button type="button" className="idcap-round" onClick={() => { stop(); onCancel?.(); }} aria-label="Fermer"><Icon name="x" /></button>
          <span className="idcap-chip">{side === 'front' ? (docType === 'passport' ? 'Page photo' : 'Recto') : 'Verso'}</span>
          <span style={{ width: 44 }} />
        </div>

        <div className="idcap-bottom">
          {state === 'starting' && <p className="idcap-text">Ouverture de la caméra…</p>}
          {state === 'live' && (
            <>
              <p className="idcap-text">Place {sideLabel} dans le cadre</p>
              <p className="idcap-sub">Bien à plat, sans reflet, les 4 coins visibles</p>
              <button type="button" className="idcap-shutter" onClick={capture} aria-label="Prendre la photo"><span /></button>
            </>
          )}
          {state === 'preview' && (
            <>
              <p className="idcap-text">Le texte est-il bien lisible ?</p>
              <div className="idcap-actions">
                <button type="button" className="btn glass" onClick={() => { setShot(null); start(); }}>Reprendre</button>
                <button type="button" className="btn primary" onClick={() => onDone?.(shot.blob)}>C’est lisible</button>
              </div>
            </>
          )}
          {state === 'unavailable' && (
            <>
              <p className="idcap-text">Caméra indisponible ici</p>
              <p className="idcap-sub">Autorise l’accès à la caméra, ou ouvre l’appareil photo de ton téléphone.</p>
              <div className="idcap-actions">
                <button type="button" className="btn glass" onClick={start}>Réessayer</button>
                <button type="button" className="btn primary" onClick={() => fallbackRef.current?.click()}><Icon name="camera" size={18} /> Appareil photo</button>
              </div>
              <input ref={fallbackRef} type="file" accept="image/*" capture="environment" hidden onChange={fromNativeCamera} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
