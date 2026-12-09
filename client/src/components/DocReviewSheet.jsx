import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { DOC_TYPES, DOC_STATUS, sizeFr } from '../lib/docs.js';
import { Field, Sheet } from './ui.jsx';

// Aperçu + validation / refus d'un document
export default function DocReviewSheet({ clubId, doc, canReview, onClose, onDone }) {
  const [expires, setExpires] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setExpires(doc?.expires_on ?? '');
    setRejecting(false);
    setReason('');
    setError('');
  }, [doc]);

  if (!doc) return null;
  const url = `/api/clubs/${clubId}/documents/${doc.id}/file`;
  const isImage = doc.mime?.startsWith('image/') && doc.mime !== 'image/heic';

  async function decide(status) {
    setBusy(true);
    setError('');
    try {
      await api.patch(`/clubs/${clubId}/documents/${doc.id}`, status === 'valid'
        ? { status, expires_on: expires || null }
        : { status, rejection_reason: reason });
      onDone?.();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title={DOC_TYPES[doc.type]}>
      <div className="stack">
        <div className="doc-meta">
          <strong>{doc.first_name} {doc.last_name}</strong>
          <span className={`pill ${DOC_STATUS[doc.status].cls}`}>{DOC_STATUS[doc.status].label}</span>
        </div>
        <a href={url} target="_blank" rel="noreferrer" className="doc-preview">
          {isImage ? <img src={url} alt={`Aperçu : ${DOC_TYPES[doc.type]}`} /> : (
            <div className="doc-preview-file"><span>📄</span><strong>{doc.original_name}</strong><span className="muted small">{sizeFr(doc.size_bytes)} · ouvrir</span></div>
          )}
        </a>
        {doc.rejection_reason && <div className="reject-box"><strong>Motif du refus :</strong> {doc.rejection_reason}</div>}

        {canReview && doc.status !== 'valid' && !rejecting && (
          <>
            <Field label="Valable jusqu’au" hint="Laisse vide si pas de date d’expiration">
              <input className="input" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
            </Field>
            {error && <div className="alert">{error}</div>}
            <div className="row-actions">
              <button className="btn ghost" onClick={() => setRejecting(true)} disabled={busy}>Refuser</button>
              <button className="btn primary grow" onClick={() => decide('valid')} disabled={busy}>Valider le document</button>
            </div>
          </>
        )}
        {canReview && rejecting && (
          <>
            <div className="chips">
              {['Document illisible', 'Mauvais document', 'Document expiré', 'Signature manquante'].map((t) => (
                <button key={t} type="button" className={`chip-toggle ${reason === t ? 'on' : ''}`} onClick={() => setReason(t)}>{t}</button>
              ))}
            </div>
            <Field label="Motif (visible par la famille)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            {error && <div className="alert">{error}</div>}
            <div className="row-actions">
              <button className="btn ghost" onClick={() => setRejecting(false)} disabled={busy}>Annuler</button>
              <button className="btn primary grow danger-bg" onClick={() => decide('rejected')} disabled={busy || reason.trim().length < 3}>Refuser le document</button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
