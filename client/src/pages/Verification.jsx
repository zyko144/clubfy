import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api } from '../lib/api.js';
import { VERIF_DOCS, VERIF_GROUPS, VERIF_STATUS, sizeFr } from '../lib/docs.js';
import { Icon } from '../components/Icon.jsx';
import { Field, PageHead, Spinner } from '../components/ui.jsx';
import FilePicker from '../components/FilePicker.jsx';

export default function Verification() {
  const { clubId, reload: reloadClub } = useOutletContext();
  const [d, setD] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState('');

  const apply = (r) => {
    setD(r);
    setForm({ legal_name: r.club.legal_name ?? '', rna: r.club.rna ?? '', siret: r.club.siret ?? '', president_name: r.club.president_name ?? '' });
  };
  const load = useCallback(() => api.get(`/clubs/${clubId}/verification`).then(apply), [clubId]);
  useEffect(() => { load(); }, [load]);

  async function run(key, fn) {
    setError('');
    setBusy(key);
    try {
      apply(await fn());
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy('');
    }
  }

  if (!d) return <Spinner />;
  const status = d.club.verification_status;
  const editable = status === 'draft' || status === 'rejected';
  const infosDone = d.club.legal_name && d.club.rna && d.club.president_name;
  const groupDone = (g) => g.types.some((t) => d.docs.some((x) => x.type === t));
  const requiredGroups = VERIF_GROUPS.filter((g) => g.key !== 'other');
  const steps = [infosDone, ...requiredGroups.map(groupDone)];
  const progress = steps.filter(Boolean).length;

  return (
    <>
      <PageHead
        back={<Link to={`/c/${clubId}`} className="icon-btn" aria-label="Retour"><Icon name="back" /></Link>}
        title="Vérification du club"
        subtitle="Pour protéger les familles, chaque club est contrôlé par notre équipe"
      />

      <section className={`card verif-status ${VERIF_STATUS[status].cls}`}>
        <span className="verif-icon"><Icon name={status === 'approved' ? 'shield-check' : status === 'rejected' ? 'alert' : status === 'submitted' ? 'clock' : 'shield'} size={24} /></span>
        <div className="grow">
          <strong>{VERIF_STATUS[status].label}</strong>
          <p className="muted small">
            {status === 'draft' && 'Complète ton dossier puis envoie-le. Tant que le club n’est pas vérifié, tu peux tout préparer, mais tu ne peux pas inviter les familles.'}
            {status === 'submitted' && 'Ton dossier est entre nos mains. Vérification sous 48 h ouvrées en général. Tu peux continuer à préparer ton club en attendant.'}
            {status === 'approved' && 'Ton club est vérifié : tu peux inviter les familles et utiliser toutes les fonctionnalités.'}
            {status === 'rejected' && 'Corrige les éléments ci-dessous puis renvoie ton dossier.'}
          </p>
          {status === 'rejected' && d.club.rejection_reason && <div className="reject-box"><strong>Motif :</strong> {d.club.rejection_reason}</div>}
        </div>
      </section>

      {editable && (
        <div className="verif-progress">
          <div className="progress"><div style={{ width: `${(progress / steps.length) * 100}%` }} /></div>
          <span className="muted small">{progress}/{steps.length} étapes</span>
        </div>
      )}

      <section className="card">
        <div className="card-head">
          <h2><span className={`step-dot ${infosDone ? 'done' : ''}`}>{infosDone ? <Icon name="check" size={13} stroke={3} /> : 1}</span>Informations officielles</h2>
        </div>
        {editable ? (
          <form className="stack" onSubmit={async (e) => {
            e.preventDefault();
            setSaved(false);
            if (await run('infos', () => api.put(`/clubs/${clubId}/verification`, form))) { setSaved(true); setTimeout(() => setSaved(false), 2000); }
          }}>
            <Field label="Nom officiel de l’association" hint="Tel qu’indiqué au Journal officiel">
              <input className="input" value={form.legal_name} onChange={(e) => setForm({ ...form, legal_name: e.target.value })} placeholder="ex : Association Sportive de Saint-Ouen" />
            </Field>
            <div className="row2">
              <Field label="Numéro RNA" hint="Commence par W, sur le récépissé">
                <input className="input mono" value={form.rna} onChange={(e) => setForm({ ...form, rna: e.target.value.toUpperCase() })} placeholder="W123456789" maxLength={10} />
              </Field>
              <Field label="SIRET (optionnel)" hint="Si l’association en a un">
                <input className="input mono" value={form.siret} onChange={(e) => setForm({ ...form, siret: e.target.value })} placeholder="14 chiffres" inputMode="numeric" />
              </Field>
            </div>
            <Field label="Nom et prénom du président" hint="Doit correspondre aux statuts / PV et à la pièce d’identité">
              <input className="input" value={form.president_name} onChange={(e) => setForm({ ...form, president_name: e.target.value })} />
            </Field>
            <button className="btn soft" disabled={busy === 'infos'}>{saved ? <><Icon name="check" size={16} /> Enregistré</> : 'Enregistrer'}</button>
          </form>
        ) : (
          <dl className="kv">
            <div><dt>Nom officiel</dt><dd>{d.club.legal_name}</dd></div>
            <div><dt>RNA</dt><dd className="mono">{d.club.rna}</dd></div>
            {d.club.siret && <div><dt>SIRET</dt><dd className="mono">{d.club.siret}</dd></div>}
            <div><dt>Président</dt><dd>{d.club.president_name}</dd></div>
          </dl>
        )}
      </section>

      {VERIF_GROUPS.map((g, i) => {
        const docs = d.docs.filter((x) => g.types.includes(x.type));
        const done = groupDone(g);
        return (
          <section key={g.key} className="card">
            <div className="card-head">
              <h2>
                {g.key !== 'other' && <span className={`step-dot ${done ? 'done' : ''}`}>{done ? <Icon name="check" size={13} stroke={3} /> : i + 2}</span>}
                {g.title}
              </h2>
              <span className="muted tiny">{g.need}</span>
            </div>
            <ul className="verif-docs">
              {g.types.map((t) => (
                <li key={t}>
                  <div className="grow">
                    <strong>{VERIF_DOCS[t].label}</strong>
                    <span className="muted small">{VERIF_DOCS[t].hint}</span>
                    {docs.filter((x) => x.type === t).map((x) => (
                      <div key={x.id} className="file-chip">
                        <Icon name="file" size={15} />
                        <a href={`/api/clubs/${clubId}/verification/docs/${x.id}/file`} target="_blank" rel="noreferrer">{x.original_name}</a>
                        <span className="muted tiny">{sizeFr(x.size_bytes)}</span>
                        {editable && (
                          <button className="icon-btn ghost sm" aria-label="Retirer" disabled={!!busy}
                            onClick={() => run(`del${x.id}`, () => api.del(`/clubs/${clubId}/verification/docs/${x.id}`))}><Icon name="x" size={14} /></button>
                        )}
                      </div>
                    ))}
                  </div>
                  {editable && <FilePicker compact busy={busy === t} label="Ajouter" onFile={(file) => run(t, () => api.upload(`/clubs/${clubId}/verification/docs`, { type: t }, file))} />}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {error && <div className="alert">{error}</div>}

      {editable && (
        <section className="card submit-card">
          {d.missing.length > 0 ? (
            <>
              <strong>Il manque encore :</strong>
              <ul className="missing-list">{d.missing.map((m) => <li key={m}>{m}</li>)}</ul>
            </>
          ) : <p><strong>Tout est prêt.</strong> En envoyant, tu certifies sur l’honneur être le représentant légal de l’association et que les documents sont authentiques.</p>}
          <button className="btn primary lg" disabled={d.missing.length > 0 || busy === 'submit'}
            onClick={async () => { if (await run('submit', () => api.post(`/clubs/${clubId}/verification/submit`))) reloadClub(); }}>
            {status === 'rejected' ? 'Renvoyer mon dossier' : 'Envoyer mon dossier'}
          </button>
          <p className="muted tiny center">Tes documents sont stockés de façon privée et ne sont visibles que par toi et l’équipe de vérification.</p>
        </section>
      )}
    </>
  );
}
