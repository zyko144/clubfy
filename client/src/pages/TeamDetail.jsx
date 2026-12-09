import { useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { api, age } from '../lib/api.js';
import { Icon } from '../components/Icon.jsx';
import { Avatar, Empty, PageHead, Spinner } from '../components/ui.jsx';

export default function TeamDetail() {
  const { teamId } = useParams();
  const { clubId, role, reload } = useOutletContext();
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/clubs/${clubId}/teams/${teamId}`).then(setD).catch((e) => setError(e.message));
  }, [clubId, teamId]);

  async function remove() {
    if (!window.confirm(`Supprimer l'équipe ${d.team.name} ? Les membres restent dans le club.`)) return;
    await api.del(`/clubs/${clubId}/teams/${teamId}`);
    await reload();
    nav('..', { relative: 'path' });
  }

  if (error) return <div className="alert">{error}</div>;
  if (!d) return <Spinner />;
  const coaches = d.members.filter((m) => m.role === 'coach');
  const players = d.members.filter((m) => m.role === 'player');

  return (
    <>
      <PageHead
        back={<Link to=".." relative="path" className="icon-btn" aria-label="Retour"><Icon name="back" /></Link>}
        title={d.team.name}
        subtitle={`${players.length} joueur${players.length > 1 ? 's' : ''}${d.team.category && d.team.category !== d.team.name ? ` · ${d.team.category}` : ''}`}
        action={role === 'admin' && <button className="icon-btn danger" onClick={remove} aria-label="Supprimer l'équipe"><Icon name="trash" size={18} /></button>}
      />

      {coaches.length > 0 && (
        <section className="card">
          <h2 className="card-title">Encadrement</h2>
          <ul className="people">
            {coaches.map((m) => (
              <li key={m.id}><Avatar first={m.first_name} last={m.last_name} color={d.team.color} /><strong>{m.first_name} {m.last_name}</strong></li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2 className="card-title">Joueurs</h2>
        {players.length === 0 ? (
          <Empty icon="users" title="Aucun joueur" text="Ajoute des membres depuis l'onglet Membres et rattache-les à cette équipe."
            action={role !== 'member' && <Link to="../../members" relative="path" className="btn soft">Aller aux membres</Link>} />
        ) : (
          <ul className="people">
            {players.map((m) => (
              <li key={m.id}>
                <Link to={`../../members/${m.id}`} relative="path" className="people-link">
                  <Avatar first={m.first_name} last={m.last_name} color={d.team.color} />
                  <div className="grow"><strong>{m.first_name} {m.last_name}</strong>{m.birth_date && <span className="muted small">{age(m.birth_date)} ans</span>}</div>
                  <Icon name="chevron" size={18} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
