import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { api, sportEmoji } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { VERIF_DOCS, VERIF_STATUS, sizeFr } from '../lib/docs.js';
import { Icon } from '../components/Icon.jsx';
import { Empty, Field, Sheet, Spinner } from '../components/ui.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';

const TABS = [['submitted', 'À traiter'], ['approved', 'Validés'], ['rejected', 'Refusés'], ['draft', 'Brouillons']];
const when = (d) => (d ? new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

function Shell({ children }) {
  const { user, clubs, logout } = useAuth();
  const nav = useNavigate();
  if (!user?.is_platform_admin) return <Navigate to="/" replace />;
  return (
    <div className="admin-shell">
      <header className="admin-top">
        <Link to="/admin" className="logo"><span className="logo-mark">C</span>Clubly <span className="admin-badge">Admin</span></Link>
        <div className="admin-top-actions">
          <ThemeToggle />
          {clubs[0] && <Link to={`/c/${clubs[0].id}`} className="btn ghost sm">Mon club</Link>}
          <button className="btn ghost sm" onClick={async () => { await logout(); nav('/login'); }}>Déconnexion</button>
        </div>
      </header>
      <main className="admin-main">{children}</main>
    </div>
  );
}

export function PlatformQueue() {
  const [tab, setTab] = useState('submitted');
  const [d, setD] = useState(null);
  useEffect(() => { setD(null); api.get(`/platform/verifications?status=${tab}`).then(setD); }, [tab]);

  return (
    <Shell>
      <div className="page-head"><div><h1>Vérification des clubs</h1><p className="muted">Contrôle des justificatifs avant ouverture aux familles</p></div></div>
      <div className="filter-chips">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{d?.counts?.[k] ? ` · ${d.counts[k]}` : ''}</button>
        ))}
      </div>
      {!d ? <Spinner /> : d.clubs.length === 0 ? (
        <Empty icon="shield" title={tab === 'submitted' ? 'Aucun dossier en attente' : 'Rien ici'} text={tab === 'submitted' ? 'Les nouveaux dossiers apparaîtront ici.' : undefined} />
      ) : (
        <ul className="card member-list">
          {d.clubs.map((c) => (
            <li key={c.id}>
              <Link to={`/admin/clubs/${c.id}`}>
                <span className="club-badge" style={{ background: c.color }}>{sportEmoji(c.sport)}</span>
                <div className="grow">
                  <strong>{c.name}</strong>
                  <span className="muted small">{[c.legal_name, c.rna, c.city].filter(Boolean).join(' · ') || 'Infos non renseignées'}</span>
                  <span className="muted tiny">Par {c.creator_name} · {c.docs} pièce{c.docs > 1 ? 's' : ''} · {tab === 'submitted' ? `envoyé ${when(c.submitted_at)}` : `créé ${when(c.created_at)}`}</span>
                </div>
                <Icon name="chevron" size={18} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}

export function PlatformClub() {
  const { id } = useParams();
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [checks, setChecks] = useState({});

  const load = useCallback(() => api.get(`/platform/clubs/${id}`).then(setD).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  async function act(fn) {
    setBusy(true);
    setError('');
    try { await fn(); nav('/admin'); } catch (e) { setError(e.message); setBusy(false); }
  }

  if (!d) return <Shell>{error ? <div className="alert">{error}</div> : <Spinner />}</Shell>;
  const c = d.club;
  const CHECKS = [
    ['exists', 'Le RNA et le nom correspondent au récépissé / JO'],
    ['mandate', 'Les statuts ou le PV désignent bien ce président'],
    ['identity', 'La pièce d’identité est lisible, valide et au même nom'],
    ['creator', 'Le compte créateur correspond au président (ou est mandaté)']
  ];
  const allChecked = CHECKS.every(([k]) => checks[k]);

  return (
    <Shell>
      <div className="page-head">
        <div className="page-head-main">
          <Link to="/admin" className="icon-btn" aria-label="Retour"><Icon name="back" /></Link>
          <div><h1>{c.name}</h1><p className="muted">{c.city || ''} · créé le {when(c.created_at)}</p></div>
        </div>
        <span className={`pill ${VERIF_STATUS[c.verification_status].cls}`}>{VERIF_STATUS[c.verification_status].label}</span>
      </div>

      <div className="admin-grid">
        <div className="stack">
          <section className="card">
            <h2 className="card-title">Informations déclarées</h2>
            <dl className="kv">
              <div><dt>Nom officiel</dt><dd>{c.legal_name || '—'}</dd></div>
              <div><dt>RNA</dt><dd className="mono">{c.rna || '—'}</dd></div>
              <div><dt>SIRET</dt><dd className="mono">{c.siret || '—'}</dd></div>
              <div><dt>Président déclaré</dt><dd>{c.president_name || '—'}</dd></div>
              <div><dt>Compte créateur</dt><dd>{c.creator_name}<br /><span className="muted small">{c.creator_email}</span></dd></div>
              <div><dt>Membres saisis</dt><dd>{c.members}</dd></div>
            </dl>
            {c.rna && (
              <a className="btn ghost sm ext" href={`https://annuaire-entreprises.data.gouv.fr/rechercher?terme=${encodeURIComponent(c.rna)}`} target="_blank" rel="noreferrer">
                Vérifier ce RNA sur l’Annuaire des entreprises ↗
              </a>
            )}
            {d.same_rna.length > 0 && (
              <div className="alert">Attention : ce RNA est aussi utilisé par {d.same_rna.map((o) => `${o.name} (${VERIF_STATUS[o.verification_status].label})`).join(', ')}.</div>
            )}
            {d.missing.length > 0 && <div className="alert">Incomplet : {d.missing.join(', ')}</div>}
          </section>

          <section className="card">
            <h2 className="card-title">Pièces justificatives</h2>
            {d.docs.length === 0 ? <p className="muted small">Aucune pièce.</p> : (
              <ul className="verif-docs">
                {d.docs.map((x) => (
                  <li key={x.id}>
                    <span className="pay-icon"><Icon name="file" size={16} /></span>
                    <div className="grow">
                      <strong>{VERIF_DOCS[x.type]?.label}</strong>
                      <span className="muted small">{x.original_name} · {sizeFr(x.size_bytes)} · {when(x.created_at)}</span>
                    </div>
                    <a className="btn soft sm" href={`/api/platform/clubs/${c.id}/docs/${x.id}/file`} target="_blank" rel="noreferrer">Ouvrir</a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {c.verification_status === 'submitted' ? (
          <section className="card decision">
            <h2 className="card-title">Contrôle</h2>
            <ul className="checks">
              {CHECKS.map(([k, l]) => (
                <li key={k}>
                  <label className="check-line">
                    <input type="checkbox" checked={!!checks[k]} onChange={(e) => setChecks({ ...checks, [k]: e.target.checked })} />
                    <span className="box"><Icon name="check" size={13} stroke={3} /></span>{l}
                  </label>
                </li>
              ))}
            </ul>
            {error && <div className="alert">{error}</div>}
            <button className="btn primary lg" disabled={!allChecked || busy || d.missing.length > 0}
              onClick={() => act(() => api.post(`/platform/clubs/${c.id}/approve`))}>Valider le club</button>
            <button className="btn ghost danger-text" disabled={busy} onClick={() => setRejectOpen(true)}>Refuser le dossier</button>
          </section>
        ) : (
          <section className="card decision">
            <h2 className="card-title">Décision</h2>
            <p className="small">{VERIF_STATUS[c.verification_status].label}{c.verified_by_name ? ` par ${c.verified_by_name}` : ''}{c.verified_at ? ` le ${when(c.verified_at)}` : ''}</p>
            {c.rejection_reason && <div className="reject-box"><strong>Motif :</strong> {c.rejection_reason}</div>}
          </section>
        )}
      </div>

      <Sheet open={rejectOpen} onClose={() => setRejectOpen(false)} title="Refuser le dossier">
        <div className="stack">
          <p className="muted small">Le motif sera affiché au club pour qu’il corrige et renvoie son dossier.</p>
          <div className="chips">
            {['Pièce d’identité illisible ou expirée', 'Le président déclaré ne correspond pas aux statuts / PV', 'Le RNA ne correspond pas au récépissé', 'Document manquant ou incomplet'].map((t) => (
              <button key={t} type="button" className="chip-toggle" onClick={() => setReason(t + '. Merci de renvoyer le bon document.')}>{t}</button>
            ))}
          </div>
          <Field label="Motif"><textarea className="input textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          {error && <div className="alert">{error}</div>}
          <button className="btn primary lg danger-bg" disabled={reason.trim().length < 5 || busy}
            onClick={() => act(() => api.post(`/platform/clubs/${c.id}/reject`, { reason }))}>Refuser</button>
        </div>
      </Sheet>
    </Shell>
  );
}
