import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { api } from '../lib/api.js';
import { PageHead, Empty, Spinner } from '../components/ui.jsx';
import PushCard from '../components/PushCard.jsx';

const ago = (d) => {
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 60) return 'à l’instant';
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  if (s < 7 * 86400) return `il y a ${Math.floor(s / 86400)} j`;
  return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};

export default function Notifications() {
  const { refreshUnread } = useOutletContext();
  const nav = useNavigate();
  const [d, setD] = useState(null);

  useEffect(() => {
    api.get('/notifications').then((r) => {
      setD(r);
      if (r.unread) api.post('/notifications/read', {}).then(() => refreshUnread?.());
    });
  }, [refreshUnread]);

  return (
    <>
      <PageHead title="Notifications" />
      <PushCard />
      {!d ? <Spinner /> : d.notifications.length === 0 ? (
        <Empty icon="bell" title="Rien de neuf" text="Les convocations, annonces et rappels du club arriveront ici." />
      ) : (
        <ul className="card notif-list">
          {d.notifications.map((n) => (
            <li key={n.id} className={n.read_at ? '' : 'unread'}>
              <button className="row-btn" onClick={() => n.url && nav(n.url)}>
                <div className="grow">
                  <strong>{n.title}</strong>
                  {n.body && <span className="muted small">{n.body}</span>}
                  <span className="muted tiny">{n.club_name ? `${n.club_name} · ` : ''}{ago(n.created_at)}</span>
                </div>
                {!n.read_at && <span className="unread-dot" aria-label="Non lue" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
