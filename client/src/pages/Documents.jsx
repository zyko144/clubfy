import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api } from '../lib/api.js';
import { DOC_TYPES, DOC_STATUS } from '../lib/docs.js';
import { dateFr } from '../lib/money.js';
import { Icon } from '../components/Icon.jsx';
import { Avatar, Empty, PageHead, Spinner } from '../components/ui.jsx';
import DocReviewSheet from '../components/DocReviewSheet.jsx';

const TABS = [['pending', 'À valider'], ['missing', 'Manquants'], ['expiring', 'Expirent']];

export default function Documents() {
  const { clubId, role, reload: reloadClub } = useOutletContext();
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('pending');
  const [review, setReview] = useState(null);

  const load = useCallback(() => api.get(`/clubs/${clubId}/documents`).then((r) => {
    setD(r);
    return r;
  }), [clubId]);
  useEffect(() => {
    load().then((r) => { if (!r.pending.length) setTab(r.missing.length ? 'missing' : 'expiring'); });
  }, [load]);

  if (!d) return <Spinner />;
  const s = d.summary;
  const today = new Date().toISOString().slice(0, 10);
  const count = { pending: s.pending, missing: d.missing.length, expiring: s.expiring + s.expired };

  return (
    <>
      <PageHead title="Documents" subtitle="Certificats, questionnaires de santé, autorisations" />

      <section className="card doc-summary">
        <div className="doc-summary-main">
          <strong>{s.complete}<span>/{s.members}</span></strong>
          <span className="muted small">dossiers complets</span>
        </div>
        <div className="progress grow"><div style={{ width: `${s.members ? (s.complete / s.members) * 100 : 0}%` }} /></div>
      </section>

      <div className="segmented tabs">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {l}{count[k] ? <span className={`count ${k === 'pending' ? 'warn' : k === 'missing' ? 'bad' : ''}`}>{count[k]}</span> : null}
          </button>
        ))}
      </div>

      {tab === 'pending' && (d.pending.length === 0 ? <Empty icon="check" title="Rien à valider" text="Les documents envoyés par les familles apparaîtront ici." /> : (
        <ul className="card member-list">
          {d.pending.map((x) => (
            <li key={x.id}>
              <button onClick={() => setReview(x)} className="row-btn">
                <Avatar first={x.first_name} last={x.last_name} />
                <div className="grow">
                  <strong>{x.first_name} {x.last_name}</strong>
                  <span className="muted small">{DOC_TYPES[x.type]}{x.expires_on ? ` · jusqu’au ${dateFr(x.expires_on)}` : ''}</span>
                  <span className="muted tiny">Envoyé par {x.uploaded_by_name} · {new Date(x.created_at).toLocaleDateString('fr-FR')}</span>
                </div>
                {role === 'admin' ? <span className="btn soft sm">Vérifier</span> : <span className={`pill ${DOC_STATUS.pending.cls}`}>À valider</span>}
              </button>
            </li>
          ))}
        </ul>
      ))}

      {tab === 'missing' && (d.missing.length === 0 ? <Empty icon="check" title="Tous les dossiers sont complets" /> : (
        <ul className="card member-list">
          {d.missing.map((m) => (
            <li key={m.member_id}>
              <Link to={`/c/${clubId}/members/${m.member_id}`}>
                <Avatar first={m.first_name} last={m.last_name} color={m.teams[0]?.color} />
                <div className="grow">
                  <strong>{m.first_name} {m.last_name}</strong>
                  <span className="muted small">{m.teams.map((t) => t.name).join(', ') || 'Sans équipe'}{m.minor ? ' · mineur' : ''}</span>
                  <div className="missing-tags">{m.missing.map((t) => <span key={t} className="pill bad">{DOC_TYPES[t]}</span>)}</div>
                </div>
                <Icon name="chevron" size={18} />
              </Link>
            </li>
          ))}
        </ul>
      ))}

      {tab === 'expiring' && (d.expiring.length === 0 ? <Empty icon="calendar" title="Aucun document n’expire bientôt" text="Les documents qui expirent dans les 45 jours apparaîtront ici." /> : (
        <ul className="card member-list">
          {d.expiring.map((x) => {
            const expired = x.expires_on < today;
            return (
              <li key={x.id}>
                <Link to={`/c/${clubId}/members/${x.member_id}`}>
                  <Avatar first={x.first_name} last={x.last_name} />
                  <div className="grow">
                    <strong>{x.first_name} {x.last_name}</strong>
                    <span className="muted small">{DOC_TYPES[x.type]}</span>
                  </div>
                  <span className={`pill ${expired ? 'bad' : 'warn'}`}>{expired ? 'Expiré' : `Expire le ${dateFr(x.expires_on)}`}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ))}

      <DocReviewSheet clubId={clubId} doc={review} canReview={role === 'admin'} onClose={() => setReview(null)}
        onDone={() => { setReview(null); load(); reloadClub(); }} />
    </>
  );
}
