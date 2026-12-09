import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { api } from '../lib/api.js';
import { VERIF_DOCS, VERIF_STATUS, sizeFr } from '../lib/docs.js';
import { Icon } from '../components/Icon.jsx';
import { Field, Spinner } from '../components/ui.jsx';
import { ChoiceCard, StepScreen, SuccessScreen } from '../components/flow.jsx';
import FilePicker from '../components/FilePicker.jsx';
import IdCapture from '../components/IdCapture.jsx';

const STEPS = ['intro', 'infos', 'president', 'exist', 'mandate', 'idtype', 'front', 'back', 'review'];

function validSiret(s) {
  if (!/^\d{14}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) { let n = Number(s[13 - i]); if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; }
  return sum % 10 === 0;
}

export default function Verification() {
  const { clubId, reload: reloadClub } = useOutletContext();
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [step, setStep] = useState('intro');
  const [form, setForm] = useState({ legal_name: '', rna: '', siret: '', president_name: '' });
  const [existType, setExistType] = useState('rna_receipt');
  const [mandateType, setMandateType] = useState('statutes');
  const [idType, setIdType] = useState('id_card');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const apply = (r) => {
    setD(r);
    setForm((f) => ({
      legal_name: f.legal_name || r.club.legal_name || '', rna: f.rna || r.club.rna || '',
      siret: f.siret || r.club.siret || '', president_name: f.president_name || r.club.president_name || ''
    }));
  };
  const load = useCallback(() => api.get(`/clubs/${clubId}/verification`).then(apply), [clubId]);
  useEffect(() => { load(); }, [load]);

  async function run(fn) {
    setError('');
    setBusy(true);
    try { apply(await fn()); return true; } catch (e) { setError(e.message); return false; } finally { setBusy(false); }
  }

  if (!d) return <div className="center-screen"><Spinner /></div>;
  const status = d.club.verification_status;
  const docsOf = (...types) => d.docs.filter((x) => types.includes(x.type));
  const idDocs = docsOf('president_id');

  // Dossier envoyé / validé : écran de statut
  if (status === 'submitted' || status === 'approved') {
    return (
      <div className="step-screen">
        <header className="step-top"><button className="icon-btn ghost" onClick={() => nav(`/c/${clubId}`)} aria-label="Retour"><Icon name="back" /></button></header>
        <div className="step-body">
          <div className={`verif-hero ${status}`}>
            <span className="verif-hero-icon"><Icon name={status === 'approved' ? 'shield-check' : 'clock'} size={34} /></span>
            <h1 className="step-title center">{VERIF_STATUS[status].label}</h1>
            <p className="step-subtitle center">{status === 'approved' ? 'Ton club est vérifié : les familles peuvent le trouver et demander à le rejoindre.' : 'Notre équipe vérifie ton dossier, en général sous 48 h. Tu peux continuer à préparer ton club.'}</p>
          </div>
          <div className="card">
            <dl className="kv">
              <div><dt>Nom officiel</dt><dd>{d.club.legal_name}</dd></div>
              <div><dt>RNA</dt><dd className="mono">{d.club.rna}</dd></div>
              {d.club.siret && <div><dt>SIRET</dt><dd className="mono">{d.club.siret}</dd></div>}
              <div><dt>Président</dt><dd>{d.club.president_name}</dd></div>
            </dl>
            <p className="muted small" style={{ marginTop: 12 }}>{d.docs.length} pièce{d.docs.length > 1 ? 's' : ''} envoyée{d.docs.length > 1 ? 's' : ''}</p>
          </div>
        </div>
        <footer className="step-footer"><Link to={`/c/${clubId}`} className="btn primary xl">Retour au club</Link></footer>
      </div>
    );
  }

  const order = STEPS.filter((s) => !(s === 'back' && idType === 'passport'));
  const idx = order.indexOf(step);
  const go = (s) => { setError(''); setStep(s); };
  const next = () => go(order[idx + 1]);
  const prev = () => (idx > 0 ? go(order[idx - 1]) : nav(`/c/${clubId}`));
  const common = { step: idx, total: order.length, onBack: prev };

  const uploadDoc = (type, file, name) => run(() => api.upload(`/clubs/${clubId}/verification/docs`, { type }, name ? new File([file], name, { type: file.type }) : file));
  const removeDoc = (id) => run(() => api.del(`/clubs/${clubId}/verification/docs/${id}`));

  const DocList = ({ types }) => {
    const docs = docsOf(...types);
    if (!docs.length) return null;
    return (
      <div className="file-list">
        {docs.map((x) => (
          <div key={x.id} className="file-chip">
            <Icon name="file" size={16} />
            <a href={`/api/clubs/${clubId}/verification/docs/${x.id}/file`} target="_blank" rel="noreferrer">{x.original_name}</a>
            <span className="muted tiny">{sizeFr(x.size_bytes)}</span>
            <button className="icon-btn ghost sm" aria-label="Retirer" disabled={busy} onClick={() => removeDoc(x.id)}><Icon name="x" size={14} /></button>
          </div>
        ))}
      </div>
    );
  };

  if (step === 'front' || step === 'back') {
    return (
      <IdCapture key={step} docType={idType} side={step} onCancel={() => go('idtype')}
        onDone={async (blob) => {
          const ok = await uploadDoc('president_id', blob, `piece-identite-${step === 'front' ? 'recto' : 'verso'}.jpg`);
          if (ok) next(); else go('idtype');
        }} />
    );
  }

  if (step === 'intro') {
    return (
      <StepScreen {...common} title="Faisons vérifier ton club" subtitle="Pour protéger les familles, chaque club est contrôlé avant d’être ouvert. Prépare :" cta={next} ctaLabel="C’est parti">
        {status === 'rejected' && d.club.rejection_reason && <div className="reject-box"><strong>Dossier refusé :</strong> {d.club.rejection_reason}</div>}
        <ul className="checklist-big">
          <li><span><Icon name="hash" size={18} /></span><div><strong>Le numéro RNA</strong><p>Il commence par W, sur le récépissé de la préfecture.</p></div></li>
          <li><span><Icon name="file" size={18} /></span><div><strong>Récépissé ou parution au JO</strong><p>Un PDF ou une photo.</p></div></li>
          <li><span><Icon name="file" size={18} /></span><div><strong>Statuts ou dernier PV d’AG</strong><p>Où apparaît le nom du président.</p></div></li>
          <li><span><Icon name="idcard" size={18} /></span><div><strong>La pièce d’identité du président</strong><p>On la prend en photo ensemble.</p></div></li>
        </ul>
        <p className="muted tiny">Environ 3 minutes. Tes documents restent privés.</p>
      </StepScreen>
    );
  }

  if (step === 'infos') {
    const rnaOk = /^W\d{9}$/.test(form.rna);
    const siret = form.siret.replace(/\s/g, '');
    const siretOk = !siret || validSiret(siret);
    return (
      <StepScreen {...common} title="L’association" subtitle="Tel qu’indiqué au Journal officiel." cta={next} ctaDisabled={form.legal_name.trim().length < 2 || !rnaOk || !siretOk}>
        <div className="stack">
          <Field label="Nom officiel"><input className="input lg" value={form.legal_name} onChange={(e) => setForm({ ...form, legal_name: e.target.value })} placeholder="ex : Association Sportive de Saint-Ouen" autoFocus /></Field>
          <Field label="Numéro RNA" error={form.rna && !rnaOk ? 'Format attendu : W suivi de 9 chiffres' : null}>
            <input className="input lg mono" value={form.rna} onChange={(e) => setForm({ ...form, rna: e.target.value.toUpperCase().replace(/\s/g, '') })} placeholder="W123456789" maxLength={10} />
          </Field>
          <Field label="SIRET (optionnel)" error={!siretOk ? 'Numéro SIRET invalide' : null}>
            <input className="input lg mono" value={form.siret} onChange={(e) => setForm({ ...form, siret: e.target.value })} placeholder="14 chiffres" inputMode="numeric" />
          </Field>
        </div>
      </StepScreen>
    );
  }

  if (step === 'president') {
    return (
      <StepScreen {...common} title="Le président" subtitle="Son nom doit correspondre aux statuts (ou au PV) et à sa pièce d’identité." busy={busy}
        cta={async () => { if (await run(() => api.put(`/clubs/${clubId}/verification`, form))) next(); }} ctaDisabled={form.president_name.trim().length < 3}>
        <Field label="Prénom et nom du président"><input className="input lg" value={form.president_name} onChange={(e) => setForm({ ...form, president_name: e.target.value })} autoFocus /></Field>
        {error && <div className="alert">{error}</div>}
      </StepScreen>
    );
  }

  if (step === 'exist' || step === 'mandate') {
    const isExist = step === 'exist';
    const types = isExist ? ['rna_receipt', 'jo_publication'] : ['statutes', 'board_minutes'];
    const type = isExist ? existType : mandateType;
    const setType = isExist ? setExistType : setMandateType;
    const has = docsOf(...types).length > 0;
    return (
      <StepScreen {...common} title={isExist ? 'L’association existe' : 'Tu en es le responsable'}
        subtitle={isExist ? 'Un de ces deux documents suffit.' : 'Le document où apparaît le nom du président.'} cta={next} ctaDisabled={!has}>
        <div className="choices">
          {types.map((t) => <ChoiceCard key={t} icon="file" title={VERIF_DOCS[t].label} text={VERIF_DOCS[t].hint} selected={type === t} onClick={() => setType(t)} />)}
        </div>
        <div className="upload-zone">
          <span className="upload-icon"><Icon name="upload" size={22} /></span>
          <strong>{VERIF_DOCS[type].label}</strong>
          <span className="muted small">PDF ou photo, 4 Mo max</span>
          <FilePicker label={has ? 'Ajouter une page' : 'Choisir le document'} busy={busy} onFile={(file) => uploadDoc(type, file)} />
        </div>
        <DocList types={types} />
        {error && <div className="alert">{error}</div>}
      </StepScreen>
    );
  }

  if (step === 'idtype') {
    return (
      <StepScreen {...common} title="Pièce d’identité du président" subtitle="On la prend en photo dans un cadre, comme dans une appli bancaire."
        cta={() => (idDocs.length >= (idType === 'passport' ? 1 : 2) ? go('review') : next())}
        ctaLabel={idDocs.length ? 'Continuer' : 'Prendre la photo'}>
        <div className="choices">
          <ChoiceCard icon="idcard" title="Carte d’identité" text="Recto et verso" selected={idType === 'id_card'} onClick={() => setIdType('id_card')} />
          <ChoiceCard icon="passport" title="Passeport" text="Page avec la photo" selected={idType === 'passport'} onClick={() => setIdType('passport')} />
          <ChoiceCard icon="idcard" title="Titre de séjour" text="Recto et verso" selected={idType === 'residence_permit'} onClick={() => setIdType('residence_permit')} />
        </div>
        {idDocs.length > 0 && (
          <>
            <DocList types={['president_id']} />
            <button className="btn ghost sm" onClick={async () => { for (const x of idDocs) await removeDoc(x.id); go('front'); }}>Refaire les photos</button>
          </>
        )}
        {error && <div className="alert">{error}</div>}
      </StepScreen>
    );
  }

  // Récap + envoi
  return (
    <StepScreen {...common} title="Prêt à envoyer" subtitle="Vérifie ton dossier." busy={busy}
      cta={async () => { if (await run(() => api.post(`/clubs/${clubId}/verification/submit`))) { reloadClub(); } }}
      ctaLabel={status === 'rejected' ? 'Renvoyer mon dossier' : 'Envoyer mon dossier'} ctaDisabled={d.missing.length > 0}>
      <div className="card recap">
        <div className="recap-row"><span className="recap-icon"><Icon name="building" size={18} /></span><div><span className="muted tiny">Association</span><strong>{d.club.legal_name}</strong><span className="muted small mono">{d.club.rna}</span></div><button className="btn ghost sm" onClick={() => go('infos')}>Modifier</button></div>
        <div className="recap-row"><span className="recap-icon"><Icon name="user" size={18} /></span><div><span className="muted tiny">Président</span><strong>{d.club.president_name}</strong></div><button className="btn ghost sm" onClick={() => go('president')}>Modifier</button></div>
        {[['exist', ['rna_receipt', 'jo_publication'], 'Existence'], ['mandate', ['statutes', 'board_minutes'], 'Mandat'], ['idtype', ['president_id'], 'Identité']].map(([s, types, label]) => {
          const n = docsOf(...types).length;
          return (
            <div key={s} className="recap-row">
              <span className={`recap-icon ${n ? 'ok' : 'bad'}`}><Icon name={n ? 'check' : 'alert'} size={18} /></span>
              <div><span className="muted tiny">{label}</span><strong>{n ? `${n} pièce${n > 1 ? 's' : ''}` : 'Manquant'}</strong></div>
              <button className="btn ghost sm" onClick={() => go(s)}>{n ? 'Voir' : 'Ajouter'}</button>
            </div>
          );
        })}
      </div>
      {d.missing.length > 0 && <div className="alert">Il manque : {d.missing.join(', ')}</div>}
      <p className="muted small">En envoyant, tu certifies sur l’honneur être le représentant légal de l’association et que les documents sont authentiques.</p>
      {error && <div className="alert">{error}</div>}
    </StepScreen>
  );
}

export { SuccessScreen };
