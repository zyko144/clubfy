import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { api, age } from '../lib/api.js';
import { Icon } from '../components/Icon.jsx';
import { Avatar, PageHead, Spinner } from '../components/ui.jsx';
import MembershipSheet from '../components/MembershipSheet.jsx';
import MemberDocs from '../components/MemberDocs.jsx';
import { eur, remaining, PAY_STATUS, isLate, dateFr } from '../lib/money.js';

const inviteUrl = (token) => `${window.location.origin}/invite/${token}`;

export default function MemberDetail() {
  const { memberId } = useParams();
  const { data: club, clubId, role, reload: reloadClub } = useOutletContext();
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [link, setLink] = useState(null);
  const [copied, setCopied] = useState(false);
  const [msOpen, setMsOpen] = useState(false);
  const isAdmin = role === 'admin';

  const load = useCallback(() => api.get(`/clubs/${clubId}/members/${memberId}`).then(setD).catch((e) => setError(e.message)), [clubId, memberId]);
  useEffect(() => { load(); }, [load]);

  const [inviteError, setInviteError] = useState('');
  async function createInvite(relation) {
    setInviteError('');
    let invitation;
    try {
      ({ invitation } = await api.post(`/clubs/${clubId}/invitations`, { member_id: Number(memberId), relation }));
    } catch (e) {
      return setInviteError(e.message);
    }
    setLink({ url: inviteUrl(invitation.token), relation });
    setCopied(false);
    load();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      window.prompt('Copie ce lien :', link.url);
    }
  }

  async function share() {
    const m = d.member;
    const text = link.relation === 'parent'
      ? `Rejoins ${club.club.name} sur Clubly pour suivre ${m.first_name} (planning, convocations, cotisation) :`
      : `Rejoins ${club.club.name} sur Clubly :`;
    if (navigator.share) {
      navigator.share({ title: 'Invitation Clubly', text, url: link.url }).catch(() => {});
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${link.url}`)}`, '_blank', 'noopener');
    }
  }

  async function toggleTeam(teamId) {
    const current = d.teams.filter((t) => t.role === 'player').map((t) => t.id);
    const team_ids = current.includes(teamId) ? current.filter((x) => x !== teamId) : [...current, teamId];
    await api.patch(`/clubs/${clubId}/members/${memberId}`, { team_ids });
    await Promise.all([load(), reloadClub()]);
  }

  async function archive() {
    if (!window.confirm(`Retirer ${d.member.first_name} ${d.member.last_name} du club ? (l'historique est conservé)`)) return;
    await api.del(`/clubs/${clubId}/members/${memberId}`);
    await reloadClub();
    nav('..', { relative: 'path' });
  }

  if (error) return <div className="alert">{error}</div>;
  if (!d) return <Spinner />;
  const m = d.member;
  const teamIds = d.teams.map((t) => t.id);
  const isMinor = m.birth_date && age(m.birth_date) < 18;

  return (
    <>
      <PageHead
        back={<Link to=".." relative="path" className="icon-btn" aria-label="Retour"><Icon name="back" /></Link>}
        title={`${m.first_name} ${m.last_name}`}
        action={isAdmin && <button className="icon-btn danger" onClick={archive} aria-label="Retirer du club"><Icon name="trash" size={18} /></button>}
      />

      <section className="card profile">
        <Avatar first={m.first_name} last={m.last_name} color={d.teams[0]?.color} size={64} />
        <div className="profile-info">
          <div className="profile-tags">
            {m.birth_date && <span className="pill">{age(m.birth_date)} ans</span>}
            {m.license_no && <span className="pill">Licence {m.license_no}</span>}
            {d.teams.map((t) => <span key={t.id} className="pill" style={{ color: t.color, background: `color-mix(in srgb, ${t.color} 12%, transparent)` }}>{t.name}</span>)}
          </div>
          <div className="contact">
            {m.email && <a href={`mailto:${m.email}`}><Icon name="mail" size={16} /> {m.email}</a>}
            {m.phone && <a href={`tel:${m.phone}`}><Icon name="phone" size={16} /> {m.phone}</a>}
          </div>
        </div>
      </section>

      {isAdmin && club.teams.length > 0 && (
        <section className="card">
          <h2 className="card-title">Équipes</h2>
          <div className="chips">
            {club.teams.map((t) => (
              <button key={t.id} className={`chip-toggle ${teamIds.includes(t.id) ? 'on' : ''}`} onClick={() => toggleTeam(t.id)}>
                {teamIds.includes(t.id) && <Icon name="check" size={14} stroke={2.6} />}{t.name}
              </button>
            ))}
          </div>
        </section>
      )}

      {d.membership && (
        <section className="card ms-card">
          <div className="card-head">
            <h2>Cotisation {club.season?.label}</h2>
            <span className={`pill ${isLate(d.membership) ? 'bad' : PAY_STATUS[d.membership.status].cls}`}>{isLate(d.membership) ? 'En retard' : PAY_STATUS[d.membership.status].label}</span>
          </div>
          {d.membership.status !== 'waived' && (
            <>
              <div className="progress"><div style={{ width: `${Math.min(100, (d.membership.paid_cents / (d.membership.amount_cents || 1)) * 100)}%` }} /></div>
              <div className="ms-progress-legend">
                <span><strong>{eur(d.membership.paid_cents)}</strong> / {eur(d.membership.amount_cents)}</span>
                <span>{remaining(d.membership) ? <>Reste <strong>{eur(remaining(d.membership))}</strong></> : 'Soldé ✓'}</span>
              </div>
              {d.membership.due_on && remaining(d.membership) > 0 && <p className="muted tiny">À régler avant le {dateFr(d.membership.due_on)}</p>}
            </>
          )}
          {isAdmin && <button className="btn soft sm ms-open" onClick={() => setMsOpen(true)}>Gérer la cotisation</button>}
        </section>
      )}

      <MemberDocs clubId={clubId} member={m} role={role} onChanged={reloadClub} />

      <section className="card">
        <h2 className="card-title">Accès à l'appli</h2>
        <ul className="people">
          {m.user_id && <li><span className="pill ok">Compte perso</span><span className="muted small">Le membre est connecté</span></li>}
          {d.guardians.map((g) => (
            <li key={g.id}><Avatar first={g.first_name} last={g.last_name} size={36} /><div className="grow"><strong>{g.first_name} {g.last_name}</strong><span className="muted small">Parent · {g.email}</span></div></li>
          ))}
          {!m.user_id && d.guardians.length === 0 && <li className="muted small">Personne n'est encore connecté pour ce membre.</li>}
        </ul>

        {isAdmin && club.club.verification_status !== 'approved' && (
          <Link to={`/c/${clubId}/verification`} className="invite-locked">
            <Icon name="shield" size={18} />
            <span>Les invitations s’ouvrent une fois ton club vérifié. <strong>Voir la vérification</strong></span>
          </Link>
        )}
        {isAdmin && club.club.verification_status === 'approved' && (
          <>
            <div className="invite-actions">
              <button className="btn soft" onClick={() => createInvite('parent')}><Icon name="link" size={18} /> Inviter un parent</button>
              {!m.user_id && !isMinor && <button className="btn soft" onClick={() => createInvite('self')}><Icon name="link" size={18} /> Inviter {m.first_name}</button>}
            </div>
            {link && (
              <div className="invite-box">
                <p className="small"><strong>Lien {link.relation === 'parent' ? 'parent' : 'personnel'}</strong> · valable 14 jours, utilisable une fois</p>
                <div className="invite-link">
                  <input readOnly value={link.url} onFocus={(e) => e.target.select()} aria-label="Lien d'invitation" />
                  <button className="btn primary sm" onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={16} /> {copied ? 'Copié' : 'Copier'}</button>
                </div>
                <button className="btn ghost sm" onClick={share}>Partager (WhatsApp, SMS…)</button>
              </div>
            )}
            {inviteError && <div className="alert">{inviteError}</div>}
            {!link && d.invitations.length > 0 && (
              <p className="muted tiny">{d.invitations.length} invitation{d.invitations.length > 1 ? 's' : ''} en attente.</p>
            )}
          </>
        )}
      </section>

      {isAdmin && d.membership && (
        <MembershipSheet clubId={clubId} membershipId={msOpen ? d.membership.id : null} clubName={club.club.name} seasonLabel={club.season?.label}
          onClose={() => setMsOpen(false)} onChanged={() => { load(); reloadClub(); }} />
      )}
    </>
  );
}
