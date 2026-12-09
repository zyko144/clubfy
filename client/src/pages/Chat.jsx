import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { api, initials, shrinkImage } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Icon } from '../components/Icon.jsx';
import { Empty, Field, PageHead, Sheet, Spinner } from '../components/ui.jsx';

const PALETTE = ['#22c55e', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#ef4444', '#14b8a6', '#f97316', '#a3e635'];
export const userColor = (id) => PALETTE[Math.abs(Number(id) * 7919) % PALETTE.length];
const REACTIONS = ['👍', '❤️', '😂', '🔥', '👏', '😮', '🙏', '⚽'];
const ROLE_TAG = { admin: 'Bureau', coach: 'Coach' };

const timeFr = (d) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
function dayFr(d) {
  const x = new Date(d); const t = new Date();
  const diff = Math.round((new Date(t.toDateString()) - new Date(x.toDateString())) / 86400000);
  if (diff === 0) return 'Aujourd’hui';
  if (diff === 1) return 'Hier';
  return x.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}
function shortWhen(d) {
  const x = new Date(d); const t = new Date();
  if (x.toDateString() === t.toDateString()) return timeFr(d);
  const diff = (t - x) / 86400000;
  if (diff < 6) return x.toLocaleDateString('fr-FR', { weekday: 'short' });
  return x.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
const sizeFr = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} Mo` : `${Math.max(1, Math.round(b / 1024))} Ko`);
const preview = (m) => (!m ? '' : m.deleted ? 'Message supprimé' : m.kind === 'image' ? '📷 Photo' : m.kind === 'audio' ? '🎤 Message vocal' : m.kind === 'file' ? '📎 Fichier' : m.body || '');

export function RoomBadge({ room, size = 48 }) {
  if (room.kind === 'team') return <span className="room-badge team" style={{ '--c': room.team_color || 'var(--accent)', width: size, height: size }}>{room.name.slice(0, 3)}</span>;
  return <span className="room-badge" style={{ width: size, height: size, fontSize: size * 0.46 }}>{room.emoji || '💬'}</span>;
}

// ================= Liste des discussions =================
export function ChatList() {
  const { clubId, role } = useOutletContext();
  const [d, setD] = useState(null);
  const [create, setCreate] = useState(false);
  const load = useCallback(() => api.get(`/clubs/${clubId}/chat/rooms`).then(setD).catch(() => setD({ rooms: [] })), [clubId]);
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);
  if (!d) return <Spinner />;
  const groups = [
    ['Club', d.rooms.filter((r) => r.kind === 'club' || r.kind === 'staff')],
    ['Équipes', d.rooms.filter((r) => r.kind === 'team')],
    ['Groupes', d.rooms.filter((r) => r.kind === 'group')]
  ].filter(([, l]) => l.length);
  return (
    <div className="chat-list-page">
      <PageHead title="Messages" subtitle="Discute avec tout le club, ton équipe ou un groupe"
        action={d.can_create && <button className="btn primary" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Groupe</button>} />
      {groups.map(([title, list]) => (
        <section key={title} className="room-section">
          <h4 className="section-label">{title}</h4>
          <div className="card room-list">
            {list.map((r) => (
              <Link key={r.id} to={`${r.id}`} className={`room-row ${r.unread ? 'has-unread' : ''}`}>
                <RoomBadge room={r} />
                <div className="grow">
                  <div className="room-line"><strong>{r.name}</strong><span className="muted tiny">{r.last ? shortWhen(r.last.created_at) : ''}</span></div>
                  <div className="room-line">
                    <span className="muted small ellipsis">{r.last ? (r.last.kind === 'system' ? preview(r.last) : `${r.last.first_name ?? ''}${r.last.first_name ? ' : ' : ''}${preview(r.last)}`) : 'Aucun message, lance la discussion 👋'}</span>
                    {r.muted && <Icon name="bellOff" size={14} />}
                    {r.unread > 0 && <span className="unread-badge">{r.unread > 99 ? '99+' : r.unread}</span>}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ))}
      {role !== 'member' && <p className="muted tiny center">Les groupes d’équipe se créent tout seuls avec chaque section.</p>}
      <CreateGroup open={create} onClose={() => setCreate(false)} clubId={clubId} onCreated={(id) => { setCreate(false); load(); window.location.assign(`/c/${clubId}/chat/${id}`); }} />
    </div>
  );
}

function CreateGroup({ open, onClose, clubId, onCreated }) {
  const [people, setPeople] = useState([]);
  const [f, setF] = useState({ name: '', emoji: '💬', user_ids: [], staff_write_only: false });
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { if (open) api.get(`/clubs/${clubId}/chat/people`).then((d) => setPeople(d.people)).catch(() => {}); }, [open, clubId]);
  const toggle = (id) => setF((x) => ({ ...x, user_ids: x.user_ids.includes(id) ? x.user_ids.filter((i) => i !== id) : [...x.user_ids, id] }));
  const save = async () => {
    try { const r = await api.post(`/clubs/${clubId}/chat/rooms`, f); onCreated(r.room.id); } catch (e) { setErr(e.message); }
  };
  const shown = people.filter((p) => `${p.first_name} ${p.last_name} ${p.label}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Sheet open={open} onClose={onClose} title="Nouveau groupe">
      <div className="stack">
        <div className="emoji-row">{['💬', '🚗', '🎉', '🏆', '🍰', '📸', '🧤', '📋'].map((e) => <button key={e} className={f.emoji === e ? 'on' : ''} onClick={() => setF({ ...f, emoji: e })}>{e}</button>)}</div>
        <Field label="Nom du groupe"><input className="input lg" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="ex : Covoiturage U13, Bénévoles tournoi" /></Field>
        <label className="switch-row"><input type="checkbox" checked={f.staff_write_only} onChange={(e) => setF({ ...f, staff_write_only: e.target.checked })} /><span><strong>Mode annonces</strong><em className="muted small">Seuls le bureau et les coachs peuvent écrire</em></span></label>
        <div className="search"><Icon name="search" size={17} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ajouter des personnes" /></div>
        <div className="people-pick">
          {shown.map((p) => (
            <button key={p.id} className={f.user_ids.includes(p.id) ? 'on' : ''} onClick={() => toggle(p.id)}>
              <span className="chat-av" style={{ '--u': userColor(p.id) }}>{initials(p.first_name, p.last_name)}</span>
              <span className="grow"><strong>{p.first_name} {p.last_name}</strong><span className="muted tiny">{p.label}</span></span>
              <span className="choice-radio">{f.user_ids.includes(p.id) && <Icon name="check" size={14} stroke={3} />}</span>
            </button>
          ))}
        </div>
        {err && <div className="alert">{err}</div>}
        <button className="btn primary xl" disabled={f.name.trim().length < 2} onClick={save}>Créer le groupe{f.user_ids.length ? ` (${f.user_ids.length})` : ''}</button>
      </div>
    </Sheet>
  );
}

// ================= Une discussion =================
export function ChatRoom() {
  const { clubId, role, refreshUnread } = useOutletContext();
  const { roomId } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const [info, setInfo] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [ppl, setPpl] = useState({});
  const [pinned, setPinned] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [text, setText] = useState('');
  const [reply, setReply] = useState(null);
  const [menu, setMenu] = useState(null);
  const [zoom, setZoom] = useState(null);
  const [sheet, setSheet] = useState(false);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const [rec, setRec] = useState(null);
  const listRef = useRef(null);
  const msgsRef = useRef([]);
  msgsRef.current = msgs;
  const stick = useRef(true);
  const sync = useRef({ since: null });
  const fileRef = useRef(null);
  const photoRef = useRef(null);
  const base = `/clubs/${clubId}/chat/rooms/${roomId}`;
  const fileUrl = (m) => `/api${base}/messages/${m.id}/file`;

  const merge = (incoming) => setMsgs((cur) => {
    const map = new Map(cur.map((m) => [m.id, m]));
    for (const m of incoming) map.set(m.id, m);
    return [...map.values()].sort((a, b) => Number(a.id) - Number(b.id));
  });

  useEffect(() => {
    let alive = true;
    setMsgs([]); setInfo(null);
    Promise.all([api.get(base), api.get(`${base}/messages`)]).then(([i, m]) => {
      if (!alive) return;
      setInfo(i); setMsgs(m.messages); setPpl(m.people); setPinned(m.pinned); setHasMore(m.has_more);
      sync.current.since = m.server_time;
      refreshUnread?.();
    }).catch((e) => setErr(e.message));
    return () => { alive = false; };
  }, [base]); // eslint-disable-line react-hooks/exhaustive-deps

  // Nouveaux messages : interrogation légère toutes les 3 s (fonctionne partout, même sur Vercel)
  useEffect(() => {
    if (!info) return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      const cur = msgsRef.current;
      const last = cur.at(-1)?.id || 0;
      const first = cur[0]?.id || 0;
      try {
        const d = await api.get(`${base}/messages?after=${last || 1}&from=${first}&since=${encodeURIComponent(sync.current.since || '')}`);
        sync.current.since = d.server_time;
        if (d.messages.length) { setPpl((p) => ({ ...p, ...d.people })); merge(d.messages); }
      } catch { /* réseau : on réessaiera */ }
    }, 3000);
    return () => clearInterval(t);
  }, [info, base]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [msgs]);
  const onScroll = async (e) => {
    const el = e.currentTarget;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (el.scrollTop < 40 && hasMore && msgs.length) {
      setHasMore(false);
      const h = el.scrollHeight;
      const d = await api.get(`${base}/messages?before=${msgs[0].id}`);
      setPpl((p) => ({ ...p, ...d.people }));
      merge(d.messages);
      setHasMore(d.has_more);
      requestAnimationFrame(() => { el.scrollTop = el.scrollHeight - h; });
    }
  };

  async function send({ file, body } = {}) {
    const b = body ?? text.trim();
    if (!b && !file) return;
    setSending(true); setErr('');
    try {
      const fd = new FormData();
      if (b) fd.append('body', b);
      if (reply) fd.append('reply_to', reply.id);
      if (file) fd.append('file', file, file.name || 'fichier');
      const res = await fetch(`/api${base}/messages`, { method: 'POST', credentials: 'include', body: fd });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Envoi impossible');
      stick.current = true;
      setPpl((p) => ({ ...p, [user.id]: p[user.id] || { id: user.id, first_name: user.first_name, last_name: user.last_name, label: 'Moi' } }));
      merge([d.message]);
      if (!file) setText('');
      setReply(null);
    } catch (e) { setErr(e.message); } finally { setSending(false); }
  }
  const pickFile = async (e, photo) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    send({ file: photo ? await shrinkImage(f, 1800, 0.82) : f, body: text.trim() || undefined }).then(() => setText(''));
  };

  // Message vocal
  async function startRec() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => window.MediaRecorder?.isTypeSupported?.(t));
      const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks = [];
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (mr._cancel) return;
        const blob = new Blob(chunks, { type: mr.mimeType });
        send({ file: new File([blob], `vocal.${mr.mimeType.includes('mp4') ? 'm4a' : 'webm'}`, { type: mr.mimeType }) });
      };
      mr.start();
      const started = Date.now();
      const timer = setInterval(() => setRec((r) => r && { ...r, secs: Math.floor((Date.now() - started) / 1000) }), 250);
      setRec({ mr, secs: 0, timer });
    } catch { setErr('Micro indisponible : autorise-le dans ton navigateur.'); }
  }
  const stopRec = (cancel) => { if (!rec) return; clearInterval(rec.timer); rec.mr._cancel = cancel; rec.mr.stop(); setRec(null); };

  const act = async (path, body) => { setMenu(null); try { await api.post(`${base}/messages/${menu.id}/${path}`, body); refreshMsg(menu.id); } catch (e) { setErr(e.message); } };
  const refreshMsg = async () => {
    const d = await api.get(`${base}/messages`);
    setPpl((p) => ({ ...p, ...d.people })); merge(d.messages); setPinned(d.pinned);
  };
  const react = async (m, emoji) => {
    setMenu(null);
    setMsgs((cur) => cur.map((x) => {
      if (x.id !== m.id) return x;
      const has = x.reactions.find((r) => r.emoji === emoji);
      let reactions = has ? x.reactions.map((r) => (r.emoji === emoji ? { ...r, count: r.count + (r.mine ? -1 : 1), mine: !r.mine } : r)).filter((r) => r.count > 0) : [...x.reactions, { emoji, count: 1, mine: true }];
      return { ...x, reactions };
    }));
    await api.post(`${base}/messages/${m.id}/react`, { emoji }).catch(() => {});
  };
  const remove = async (m) => { setMenu(null); await api.del(`${base}/messages/${m.id}`).catch((e) => setErr(e.message)); refreshMsg(); };
  const toggleMute = async () => { await api.patch(base, { muted: !info.room.muted }); setInfo({ ...info, room: { ...info.room, muted: !info.room.muted } }); };

  const rendered = useMemo(() => {
    const out = [];
    let lastDay = '';
    msgs.forEach((m, k) => {
      const day = new Date(m.created_at).toDateString();
      if (day !== lastDay) { out.push({ sep: dayFr(m.created_at), key: `d${day}` }); lastDay = day; }
      const prev = msgs[k - 1];
      const nextM = msgs[k + 1];
      const sameAsPrev = prev && prev.user_id === m.user_id && prev.kind !== 'system' && new Date(prev.created_at).toDateString() === day && (new Date(m.created_at) - new Date(prev.created_at)) < 5 * 60000;
      const sameAsNext = nextM && nextM.user_id === m.user_id && nextM.kind !== 'system' && new Date(nextM.created_at).toDateString() === day && (new Date(nextM.created_at) - new Date(m.created_at)) < 5 * 60000;
      out.push({ m, first: !sameAsPrev, last: !sameAsNext, key: m.id });
    });
    return out;
  }, [msgs]);

  if (err && !info) return <div className="center-screen"><div className="alert">{err}</div></div>;
  if (!info) return <div className="center-screen"><Spinner /></div>;
  const room = info.room;

  return (
    <div className="chat">
      <header className="chat-top">
        <button className="rv-round" onClick={() => nav(`/c/${clubId}/chat`)} aria-label="Retour"><Icon name="back" size={20} /></button>
        <button className="chat-title" onClick={() => setSheet(true)}>
          <RoomBadge room={{ ...room, team_color: room.team_color }} size={40} />
          <span><strong>{room.name}</strong><em>{info.members.length} membre{info.members.length > 1 ? 's' : ''}{room.staff_write_only ? ' · mode annonces' : ''}</em></span>
        </button>
        <button className="rv-round" onClick={toggleMute} aria-label={room.muted ? 'Réactiver les notifications' : 'Mettre en sourdine'}><Icon name={room.muted ? 'bellOff' : 'bell'} size={19} /></button>
      </header>

      {pinned.length > 0 && (
        <button className="chat-pinned" onClick={() => document.getElementById(`m${pinned[0].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
          <Icon name="pin" size={16} /><span className="ellipsis"><strong>Épinglé</strong> {pinned[0].body || pinned[0].file_name || 'Pièce jointe'}</span>
        </button>
      )}

      <div className="chat-scroll" ref={listRef} onScroll={onScroll}>
        {hasMore && <div className="center muted tiny">Fais défiler pour voir plus…</div>}
        {!msgs.length && <Empty icon="chat" title="Aucun message" text="Écris le premier message de la discussion." />}
        {rendered.map((r) => r.sep ? <div key={r.key} className="chat-day"><span>{r.sep}</span></div> : (
          <Bubble key={r.key} {...r} mine={r.m.user_id === user.id} person={ppl[r.m.user_id]} replyPerson={r.m.reply && ppl[r.m.reply.user_id]}
            fileUrl={fileUrl} onMenu={() => !r.m.deleted && r.m.kind !== 'system' && setMenu(r.m)} onZoom={setZoom} onReact={react} />
        ))}
      </div>

      {info.can_write ? (
        <footer className="chat-compose">
          {reply && (
            <div className="compose-reply"><Icon name="reply" size={16} /><span className="grow ellipsis"><strong>{ppl[reply.user_id]?.first_name}</strong> {preview(reply)}</span><button onClick={() => setReply(null)} aria-label="Annuler la réponse"><Icon name="x" size={16} /></button></div>
          )}
          {err && <div className="compose-err">{err}</div>}
          {rec ? (
            <div className="compose-bar recording">
              <button className="rv-round" onClick={() => stopRec(true)} aria-label="Annuler"><Icon name="trash" size={19} /></button>
              <span className="rec-dot" /> <span className="grow">Enregistrement… {Math.floor(rec.secs / 60)}:{String(rec.secs % 60).padStart(2, '0')}</span>
              <button className="send-btn" onClick={() => stopRec(false)} aria-label="Envoyer le vocal"><Icon name="send" size={19} /></button>
            </div>
          ) : (
            <div className="compose-bar">
              <button className="rv-round" onClick={() => fileRef.current.click()} aria-label="Joindre un fichier"><Icon name="clip" size={19} /></button>
              <button className="rv-round" onClick={() => photoRef.current.click()} aria-label="Envoyer une photo"><Icon name="camera" size={19} /></button>
              <textarea rows={1} value={text} placeholder="Message" onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
              {text.trim()
                ? <button className="send-btn" onClick={() => send()} disabled={sending} aria-label="Envoyer"><Icon name="send" size={19} /></button>
                : <button className="send-btn mic" onClick={startRec} aria-label="Message vocal"><Icon name="mic" size={19} /></button>}
              <input ref={fileRef} type="file" hidden onChange={(e) => pickFile(e, false)} accept=".pdf,.docx,.xlsx,.pptx,.zip,image/*,audio/*,video/mp4" />
              <input ref={photoRef} type="file" hidden accept="image/*" onChange={(e) => pickFile(e, true)} />
            </div>
          )}
        </footer>
      ) : (
        <footer className="chat-compose readonly"><Icon name="lock" size={16} /> Seuls le bureau et les coachs écrivent ici.</footer>
      )}

      {menu && (
        <div className="msg-menu-back" onClick={() => setMenu(null)}>
          <div className="msg-menu" onClick={(e) => e.stopPropagation()}>
            <div className="msg-menu-reacts">{REACTIONS.map((e) => <button key={e} onClick={() => react(menu, e)}>{e}</button>)}</div>
            <div className="msg-menu-preview">{preview(menu)}</div>
            <button onClick={() => { setReply(menu); setMenu(null); }}><Icon name="reply" /> Répondre</button>
            {menu.body && <button onClick={() => { navigator.clipboard?.writeText(menu.body); setMenu(null); }}><Icon name="copy" /> Copier</button>}
            {role !== 'member' && <button onClick={() => act('pin')}><Icon name="pin" /> {menu.pinned ? 'Désépingler' : 'Épingler'}</button>}
            {menu.file_name && <a href={`${fileUrl(menu)}?dl=1`} onClick={() => setMenu(null)}><Icon name="download" /> Télécharger</a>}
            {(menu.user_id === user.id || role === 'admin') && <button className="danger" onClick={() => remove(menu)}><Icon name="trash" /> Supprimer</button>}
          </div>
        </div>
      )}

      {zoom && <div className="zoom-view" onClick={() => setZoom(null)}><img src={zoom} alt="" /></div>}

      <Sheet open={sheet} onClose={() => setSheet(false)} title={room.name}>
        <div className="stack">
          <p className="muted small">{{ club: 'Tout le club : bureau, coachs, joueurs et familles.', staff: 'Réservé au bureau et aux entraîneurs.', team: 'Les coachs, les joueurs et les familles de l’équipe.', group: 'Groupe créé par le club.' }[room.kind]}</p>
          {info.can_manage && room.kind !== 'team' && (
            <label className="switch-row"><input type="checkbox" checked={room.staff_write_only} onChange={async (e) => { await api.patch(base, { staff_write_only: e.target.checked }); setInfo({ ...info, room: { ...room, staff_write_only: e.target.checked } }); }} />
              <span><strong>Mode annonces</strong><em className="muted small">Seuls le bureau et les coachs écrivent</em></span></label>
          )}
          <h4 className="section-label">{info.members.length} membres</h4>
          <div className="people-pick readonly">
            {info.members.map((p) => (
              <div key={p.id} className="pp-row">
                <span className="chat-av" style={{ '--u': userColor(p.id) }}>{initials(p.first_name, p.last_name)}</span>
                <span className="grow"><strong>{p.first_name} {p.last_name}{p.id === user.id ? ' (toi)' : ''}</strong><span className="muted tiny">{p.label}</span></span>
                {ROLE_TAG[p.role] && <span className={`role-tag ${p.role}`}>{ROLE_TAG[p.role]}</span>}
              </div>
            ))}
          </div>
          {room.kind === 'group' && info.can_manage && (
            <button className="btn danger-soft" onClick={async () => { if (confirm('Supprimer ce groupe et tous ses messages ?')) { await api.del(base); nav(`/c/${clubId}/chat`); } }}><Icon name="trash" /> Supprimer le groupe</button>
          )}
        </div>
      </Sheet>
    </div>
  );
}

function Bubble({ m, first, last, mine, person, replyPerson, fileUrl, onMenu, onZoom, onReact }) {
  const press = useRef(null);
  if (m.kind === 'system') return <div className="chat-system"><span>{m.body}</span></div>;
  const color = userColor(m.user_id);
  const startPress = () => { press.current = setTimeout(onMenu, 420); };
  const endPress = () => clearTimeout(press.current);
  return (
    <div id={`m${m.id}`} className={`msg ${mine ? 'mine' : ''} ${first ? 'first' : ''} ${last ? 'last' : ''}`} style={{ '--u': color }}>
      {!mine && <span className="chat-av sm" style={{ visibility: last ? 'visible' : 'hidden' }}>{person ? initials(person.first_name, person.last_name) : '?'}</span>}
      <div className="msg-col">
        {!mine && first && (
          <div className="msg-author">
            <strong>{person ? `${person.first_name} ${person.last_name}` : 'Ancien membre'}</strong>
            {person?.role && ROLE_TAG[person.role] ? <span className={`role-tag ${person.role}`}>{person.label}</span> : person && <span className="msg-label">{person.label}</span>}
          </div>
        )}
        <div className={`bubble ${m.kind} ${m.deleted ? 'deleted' : ''}`} onContextMenu={(e) => { e.preventDefault(); onMenu(); }}
          onTouchStart={startPress} onTouchEnd={endPress} onTouchMove={endPress} onDoubleClick={() => !m.deleted && onReact(m, '❤️')}>
          {m.pinned && <span className="msg-pin"><Icon name="pin" size={12} /></span>}
          {m.reply && (
            <div className="msg-quote" style={{ '--q': userColor(m.reply.user_id) }}>
              <strong>{replyPerson?.first_name ?? '…'}</strong><span>{preview(m.reply)}</span>
            </div>
          )}
          {m.deleted ? <em>🚫 Message supprimé</em> : <>
            {m.kind === 'image' && <img src={fileUrl(m)} alt={m.file_name || 'Photo'} loading="lazy" onClick={() => onZoom(fileUrl(m))} />}
            {m.kind === 'audio' && <audio controls preload="none" src={fileUrl(m)} />}
            {m.kind === 'file' && (
              <a className="msg-file" href={fileUrl(m)} target="_blank" rel="noreferrer">
                <span className="mf-icon"><Icon name="file" size={20} /></span>
                <span className="grow"><strong className="ellipsis">{m.file_name}</strong><em>{m.file_mime?.includes('pdf') ? 'PDF' : (m.file_name?.split('.').pop() || '').toUpperCase()} · {sizeFr(m.file_size || 0)}</em></span>
                <Icon name="download" size={18} />
              </a>
            )}
            {m.body && <p>{m.body}</p>}
          </>}
          <span className="msg-time">{timeFr(m.created_at)}</span>
        </div>
        {m.reactions.length > 0 && (
          <div className="msg-reacts">{m.reactions.map((r) => <button key={r.emoji} className={r.mine ? 'mine' : ''} onClick={() => onReact(m, r.emoji)}>{r.emoji} {r.count > 1 && r.count}</button>)}</div>
        )}
      </div>
      {!m.deleted && <button className="msg-more" onClick={onMenu} aria-label="Actions"><Icon name="dots" size={18} /></button>}
    </div>
  );
}
