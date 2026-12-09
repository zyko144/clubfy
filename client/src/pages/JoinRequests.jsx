import { REASONS } from './JoinClub.jsx';
import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api, age } from '../lib/api.js';
import { Icon } from '../components/Icon.jsx';
import { Avatar, Empty, Field, PageHead, Sheet, Spinner } from '../components/ui.jsx';

const ago = (d) => {
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 3600) return `il y a ${Math.max(1, Math.floor(s / 60))} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};

// Demandes d'adhésion (bureau)
export default function JoinRequests() {
  const { data, clubId, reload: reloadClub } = useOutletContext();
  const [tab, setTab] = useState('pending');
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(null);
  const [toast, setToast] = useState('');

  const load = useCallback(() => api.get(`/clubs/${clubId}/join-requests?status=${tab}`).then(setD), [clubId, tab]);
  useEffect(() => { setD(null); load(); }, [load]);

  const done = (msg) => {
    setOpen(null);
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
    load();
    reloadClub();
  };

  return (
    <>
      <PageHead title="Demandes" subtitle="Les personnes qui veulent rejoindre le club" />
      <JoinCodeCard code={data.club.join_code} clubName={data.club.name} />

      <div className="segmented tabs">
        {[['pending', 'En attente'], ['approved', 'Acceptées'], ['rejected', 'Refusées']].map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {l}{k === 'pending' && d?.counts?.pending ? <span className="count warn">{d.counts.pending}</span> : null}
          </button>
        ))}
      </div>

      {!d ? <Spinner /> : d.requests.length === 0 ? (
        <Empty icon="inbox" title={tab === 'pending' ? 'Aucune demande en attente' : 'Rien ici'}
          text={tab === 'pending' ? 'Partage le code du club aux familles : elles le trouveront dans l’appli et enverront leur demande.' : undefined} />
      ) : (
        <ul className="card member-list">
          {d.requests.map((r) => (
            <li key={r.id}>
              <button className="row-btn" onClick={() => tab === 'pending' && setOpen(r)}>
                <Avatar first={r.relation === 'parent' ? r.child_first_name : r.first_name} last={r.relation === 'parent' ? r.child_last_name : r.last_name} />
                <div className="grow">
                  <strong>{r.relation === 'parent' ? `${r.child_first_name} ${r.child_last_name}` : `${r.first_name} ${r.last_name}`}</strong>
                  <span className="muted small">
                    {r.requested_role === 'coach' ? 'Entraîneur' : r.relation === 'parent' ? `Enfant de ${r.first_name} ${r.last_name}` : 'Joueur'}
                    {r.child_birth_date ? ` · ${age(r.child_birth_date)} ans` : ''}
                  </span>
                  <span className="muted tiny">{ago(r.created_at)}{r.rejection_reason ? ` · ${r.rejection_reason}` : ''}</span>
                </div>
                {tab === 'pending' ? <span className="btn soft sm">Examiner</span> : <span className={`pill ${tab === 'approved' ? 'ok' : 'bad'}`}>{tab === 'approved' ? 'Acceptée' : 'Refusée'}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && <ReviewSheet req={open} clubId={clubId} teams={data.teams} idLabels={d.id_labels} onClose={() => setOpen(null)} onDone={done} />}
      {toast && <div className="toast"><Icon name="check" size={16} stroke={2.6} />{toast}</div>}
    </>
  );
}

export function JoinCodeCard({ code, clubName }) {
  const [copied, setCopied] = useState(false);
  if (!code) return null;
  const text = `Rejoins ${clubName} sur Clubly : télécharge l’appli, crée ton compte puis entre le code ${code}. ${window.location.origin}`;
  return (
    <section className="card code-card">
      <div className="grow">
        <span className="muted tiny">Code du club</span>
        <strong className="code">{code.split('').map((c, i) => <span key={i}>{c}</span>)}</strong>
        <span className="muted small">Les familles l’entrent pour trouver le club et envoyer leur demande.</span>
      </div>
      <div className="code-actions">
        <button className="btn soft sm" onClick={async () => { try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} }}>
          <Icon name={copied ? 'check' : 'copy'} size={16} /> {copied ? 'Copié' : 'Copier'}
        </button>
        <button className="btn primary sm" onClick={() => (navigator.share ? navigator.share({ title: clubName, text }).catch(() => {}) : window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener'))}>Partager</button>
      </div>
    </section>
  );
}

function ReviewSheet({ req, clubId, teams, idLabels, onClose, onDone }) {
  const [link, setLink] = useState(req.matches?.find((m) => m.first_name.toLowerCase() === (req.relation === 'parent' ? req.child_first_name : req.first_name)?.toLowerCase())?.id ?? null);
  const [teamIds, setTeamIds] = useState([]);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState(null);
  const who = req.relation === 'parent' ? `${req.child_first_name} ${req.child_last_name}` : `${req.first_name} ${req.last_name}`;
  const file = (side) => `/api/clubs/${clubId}/join-requests/${req.id}/files/${side}`;

  async function act(path, body, msg) {
    setBusy(true);
    setError('');
    try { await api.post(`/clubs/${clubId}/join-requests/${req.id}/${path}`, body); onDone(msg); } catch (e) { setError(e.message); setBusy(false); }
  }

  return (
    <Sheet open onClose={onClose} title={who}>
      <div className="stack">
        <div className="req-who">
          <span className="pill">{req.requested_role === 'coach' ? 'Entraîneur' : req.relation === 'parent' ? 'Inscription d’un enfant' : 'Joueur'}</span>
          <p className="small">
            Demande de <strong>{req.first_name} {req.last_name}</strong> · {req.email}
            {req.child_birth_date && <> · né(e) le {new Date(`${req.child_birth_date}T12:00`).toLocaleDateString('fr-FR')}</>}
          </p>
          {req.reason && <span className="reason-chip"><Icon name={REASONS.find((r) => r.key === req.reason)?.icon || 'sparkle'} size={14} /> {REASONS.find((r) => r.key === req.reason)?.title}</span>}
          {req.message && <p className="req-message">« {req.message} »</p>}
        </div>

        <div>
          <h3 className="sub">Pièce d’identité de {req.first_name} · {idLabels?.[req.id_type]}</h3>
          <div className="recap-ids">
            {req.has_front && <figure onClick={() => setZoom('front')}><img src={file('front')} alt="Recto de la pièce d'identité" /><figcaption>{req.id_type === 'passport' ? 'Page photo' : 'Recto'}</figcaption></figure>}
            {req.has_back && <figure onClick={() => setZoom('back')}><img src={file('back')} alt="Verso de la pièce d'identité" /><figcaption>Verso</figcaption></figure>}
          </div>
          <p className="muted tiny">Vérifie que le nom correspond. La pièce sera supprimée dès ta décision.</p>
        </div>

        {!rejecting && (
          <>
            <div>
              <h3 className="sub">Fiche membre</h3>
              <div className="choices compact">
                {(req.matches ?? []).map((m) => (
                  <button key={m.id} type="button" className={`choice ${link === m.id ? 'on' : ''}`} onClick={() => setLink(m.id)}>
                    <span className="choice-text"><strong>Lier à {m.first_name} {m.last_name}</strong><span>Fiche existante{m.birth_date ? ` · ${age(m.birth_date)} ans` : ''}</span></span>
                    <span className="choice-radio">{link === m.id && <Icon name="check" size={14} stroke={3} />}</span>
                  </button>
                ))}
                <button type="button" className={`choice ${link === null ? 'on' : ''}`} onClick={() => setLink(null)}>
                  <span className="choice-text"><strong>Créer une nouvelle fiche</strong><span>{who}</span></span>
                  <span className="choice-radio">{link === null && <Icon name="check" size={14} stroke={3} />}</span>
                </button>
              </div>
            </div>
            {teams.length > 0 && (
              <Field label={req.requested_role === 'coach' ? 'Équipes encadrées' : 'Équipe'}>
                <div className="chips">
                  {teams.map((t) => (
                    <button key={t.id} type="button" className={`chip-toggle ${teamIds.includes(t.id) ? 'on' : ''}`}
                      onClick={() => setTeamIds((x) => (x.includes(t.id) ? x.filter((y) => y !== t.id) : [...x, t.id]))}>
                      {teamIds.includes(t.id) && <Icon name="check" size={14} stroke={2.6} />}{t.name}
                    </button>
                  ))}
                </div>
              </Field>
            )}
            {error && <div className="alert">{error}</div>}
            <div className="row-actions">
              <button className="btn ghost" onClick={() => setRejecting(true)} disabled={busy}>Refuser</button>
              <button className="btn primary grow" disabled={busy} onClick={() => act('approve', { member_id: link, team_ids: teamIds }, `${who} a rejoint le club`)}>Accepter</button>
            </div>
          </>
        )}

        {rejecting && (
          <>
            <div className="chips">
              {['Pièce illisible, merci de refaire la photo', 'Le nom ne correspond pas', 'Inconnu du club', 'Équipe complète cette saison'].map((t) => (
                <button key={t} type="button" className={`chip-toggle ${reason === t ? 'on' : ''}`} onClick={() => setReason(t)}>{t}</button>
              ))}
            </div>
            <Field label="Motif (visible par la personne)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            {error && <div className="alert">{error}</div>}
            <div className="row-actions">
              <button className="btn ghost" onClick={() => setRejecting(false)} disabled={busy}>Annuler</button>
              <button className="btn primary grow danger-bg" disabled={busy || reason.trim().length < 3} onClick={() => act('reject', { reason }, 'Demande refusée')}>Refuser la demande</button>
            </div>
          </>
        )}
      </div>
      {zoom && (
        <div className="zoom-view" onClick={() => setZoom(null)} role="dialog" aria-label="Agrandissement">
          <img src={file(zoom)} alt="Pièce d'identité agrandie" />
        </div>
      )}
    </Sheet>
  );
}

export function RequestsBanner({ count, clubId }) {
  if (!count) return null;
  return (
    <Link to={`/c/${clubId}/requests`} className="card banner-req">
      <span className="banner-icon"><Icon name="inbox" size={20} /><em>{count}</em></span>
      <div className="grow"><strong>{count} demande{count > 1 ? 's' : ''} d’adhésion</strong><span className="muted small">À examiner</span></div>
      <Icon name="chevron" size={18} />
    </Link>
  );
}
