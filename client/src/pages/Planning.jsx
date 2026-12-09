import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { api } from '../lib/api.js';
import { dayKey, relativeDay } from '../lib/dates.js';
import { Icon } from '../components/Icon.jsx';
import { Empty, PageHead, Sheet, Spinner } from '../components/ui.jsx';
import { EventCard, EventForm } from '../components/events.jsx';

export default function Planning() {
  const { data, clubId, role, reload: reloadClub } = useOutletContext();
  const staff = role !== 'member';
  const [events, setEvents] = useState(null);
  const [team, setTeam] = useState('');
  const [open, setOpen] = useState(() => new URLSearchParams(window.location.search).get('new') === '1');
  const [toast, setToast] = useState('');

  const load = useCallback(async () => {
    const p = new URLSearchParams({ to: new Date(Date.now() + 90 * 86400_000).toISOString() });
    if (team) p.set('team', team);
    const d = await api.get(`/clubs/${clubId}/events?${p}`);
    setEvents(d.events);
  }, [clubId, team]);

  useEffect(() => { load(); }, [load]);

  const groups = useMemo(() => {
    const g = [];
    for (const e of events ?? []) {
      const k = dayKey(e.starts_at);
      if (!g.length || g[g.length - 1].key !== k) g.push({ key: k, label: relativeDay(e.starts_at), items: [] });
      g[g.length - 1].items.push(e);
    }
    return g;
  }, [events]);

  function onAnswered(eventId, memberId, status) {
    setEvents((list) => list.map((e) => (e.id !== eventId ? e : { ...e, my: e.my.map((m) => (m.member_id === memberId ? { ...m, status } : m)) })));
  }

  async function created(r) {
    setOpen(false);
    setToast(r.count > 1 ? `${r.count} séances créées` : 'Événement créé');
    setTimeout(() => setToast(''), 2500);
    await Promise.all([load(), reloadClub()]);
  }

  return (
    <>
      <PageHead
        title="Planning"
        subtitle="Les 3 prochains mois"
        action={staff && <button className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" size={18} /> Événement</button>}
      />

      {staff && data.teams.length > 1 && (
        <div className="filter-chips">
          <button className={!team ? 'on' : ''} onClick={() => setTeam('')}>Toutes</button>
          {data.teams.map((t) => (
            <button key={t.id} className={team === String(t.id) ? 'on' : ''} onClick={() => setTeam(String(t.id))}>{t.name}</button>
          ))}
        </div>
      )}

      {!events ? <Spinner /> : events.length === 0 ? (
        <Empty icon="calendar" title="Rien de prévu"
          text={staff ? 'Crée les entraînements de la saison en une fois avec la répétition hebdomadaire.' : 'Les prochains entraînements et matchs apparaîtront ici.'}
          action={staff && <button className="btn primary" onClick={() => setOpen(true)}>Planifier un entraînement</button>} />
      ) : (
        <div className="agenda">
          {groups.map((g) => (
            <section key={g.key}>
              <h3 className="agenda-day">{g.label}</h3>
              <div className="agenda-items">
                {g.items.map((e) => <EventCard key={e.id} e={e} clubId={clubId} staff={staff} onAnswered={onAnswered} />)}
              </div>
            </section>
          ))}
        </div>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title="Nouvel événement">
        <EventForm clubId={clubId} teams={data.teams} initialTeam={team ? Number(team) : undefined} onDone={created} />
      </Sheet>

      {toast && <div className="toast"><Icon name="check" size={16} stroke={2.6} />{toast}</div>}
    </>
  );
}
