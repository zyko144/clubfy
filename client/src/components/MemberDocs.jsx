import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { DOC_TYPES, DOC_STATUS } from '../lib/docs.js';
import { dateFr } from '../lib/money.js';
import { Icon } from './Icon.jsx';
import { Field, Sheet } from './ui.jsx';
import FilePicker from './FilePicker.jsx';
import DocReviewSheet from './DocReviewSheet.jsx';

// Carte "Documents" sur la fiche d'un membre (bureau, coach ou parent)
export default function MemberDocs({ clubId, member, role, onChanged }) {
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ type: '', expires_on: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState(null);
  const isAdmin = role === 'admin';
  const canUpload = role !== 'coach';

  const load = useCallback(() => api.get(`/clubs/${clubId}/members/${member.id}/documents`).then(setD), [clubId, member.id]);
  useEffect(() => { load(); }, [load]);

  function startUpload(type) {
    setForm({ type: type ?? (d?.missing[0] || 'medical_certificate'), expires_on: '' });
    setError('');
    setOpen(true);
  }

  async function send(file) {
    setBusy(true);
    setError('');
    try {
      await api.upload(`/clubs/${clubId}/members/${member.id}/documents`, form, file);
      setOpen(false);
      await load();
      onChanged?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(doc) {
    if (!window.confirm(`Supprimer « ${DOC_TYPES[doc.type]} » ?`)) return;
    try {
      await api.del(`/clubs/${clubId}/documents/${doc.id}`);
      await load();
      onChanged?.();
    } catch (e) {
      window.alert(e.message);
    }
  }

  if (!d) return null;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <section className="card">
      <div className="card-head">
        <h2>Documents</h2>
        {canUpload && <button className="btn soft sm" onClick={() => startUpload()}><Icon name="upload" size={16} /> Ajouter</button>}
      </div>

      {d.missing.length > 0 && (
        <div className="doc-missing">
          <Icon name="alert" size={18} />
          <div className="grow">
            <strong>À fournir</strong>
            <div className="missing-tags">
              {d.missing.map((t) => (
                canUpload
                  ? <button key={t} className="pill bad as-btn" onClick={() => startUpload(t)}>{DOC_TYPES[t]} +</button>
                  : <span key={t} className="pill bad">{DOC_TYPES[t]}</span>
              ))}
            </div>
          </div>
        </div>
      )}

      {d.documents.length === 0 ? (
        d.missing.length === 0 && <p className="muted small">Aucun document.</p>
      ) : (
        <ul className="doc-list">
          {d.documents.map((x) => {
            const expired = x.expires_on && x.expires_on < today;
            return (
              <li key={x.id}>
                <button className="row-btn" onClick={() => setView(x)}>
                  <span className={`doc-icon ${expired ? 'bad' : DOC_STATUS[x.status].cls}`}><Icon name="file" size={16} /></span>
                  <div className="grow">
                    <strong>{DOC_TYPES[x.type]}</strong>
                    <span className="muted small">
                      {x.expires_on ? `${expired ? 'Expiré le' : 'Valable jusqu’au'} ${dateFr(x.expires_on)}` : 'Sans date d’expiration'}
                    </span>
                    {x.status === 'rejected' && x.rejection_reason && <span className="small c-bad">Refusé : {x.rejection_reason}</span>}
                  </div>
                  <span className={`pill ${expired ? 'bad' : DOC_STATUS[x.status].cls}`}>{expired ? 'Expiré' : DOC_STATUS[x.status].label}</span>
                </button>
                {(isAdmin || (role === 'member' && x.status !== 'valid')) && (
                  <button className="icon-btn ghost sm" aria-label="Supprimer" onClick={() => remove(x)}><Icon name="trash" size={15} /></button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title={`Document de ${member.first_name}`}>
        <div className="stack">
          <Field label="Type de document">
            <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {Object.entries(DOC_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Valable jusqu’au (optionnel)" hint={form.type === 'medical_certificate' ? 'Un certificat est en général valable 1 an' : form.type === 'health_questionnaire' ? 'Valable pour la saison en cours' : undefined}>
            <input className="input" type="date" value={form.expires_on} onChange={(e) => setForm({ ...form, expires_on: e.target.value })} />
          </Field>
          <div className="upload-zone">
            <span className="upload-icon"><Icon name="upload" size={24} /></span>
            <strong>Photo ou PDF</strong>
            <span className="muted small">Prends le document en photo à plat, bien éclairé. 4 Mo max.</span>
            <FilePicker label="Choisir un fichier" busy={busy} onFile={send} />
          </div>
          {!isAdmin && <p className="muted tiny">Le bureau du club vérifiera le document avant de le valider.</p>}
          {error && <div className="alert">{error}</div>}
        </div>
      </Sheet>

      <DocReviewSheet clubId={clubId} doc={view ? { ...view, first_name: member.first_name, last_name: member.last_name } : null}
        canReview={isAdmin} onClose={() => setView(null)} onDone={() => { setView(null); load(); onChanged?.(); }} />
    </section>
  );
}
