import { useEffect, useLayoutEffect, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Icon } from './Icon.jsx';

// Carte de déplacement pour l'effet « verre liquide » : les bords de la bulle courbent ce qu'il y a derrière
let mapUrl = null;
function displacementMap() {
  if (mapUrl) return mapUrl;
  const w = 256, h = 128, r = 60;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // distance au bord d'une pilule (rectangle arrondi)
      const cx = Math.min(Math.max(x, r), w - r), cy = h / 2;
      const dx = x - cx, dy = y - cy;
      const d = Math.hypot(dx, dy);
      const edge = Math.max(0, Math.min(1, (d - (h / 2 - 26)) / 26)); // 0 au centre, 1 sur le bord
      const k = edge * edge;
      const nx = d ? dx / d : 0, ny = d ? dy / d : 0;
      const i = (y * w + x) * 4;
      img.data[i] = 128 - nx * k * 127;
      img.data[i + 1] = 128 - ny * k * 127;
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  mapUrl = c.toDataURL();
  return mapUrl;
}

export function LiquidFilters() {
  const ref = useRef(null);
  useEffect(() => { ref.current?.setAttribute('href', displacementMap()); }, []);
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <filter id="liquid-lens" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage ref={ref} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="38" xChannelSelector="R" yChannelSelector="G" result="bent" />
          <feGaussianBlur in="bent" stdDeviation="0.6" />
        </filter>
      </defs>
    </svg>
  );
}

const SPRING = { k: 0.16, damp: 0.72 };

export default function LiquidNav({ items, onMore, moreActive, moreBadge }) {
  const navRef = useRef(null);
  const bubbleRef = useRef(null);
  const st = useRef({ x: 0, v: 0, target: 0, w: 60, tw: 60, drag: false, moved: false, startX: 0, raf: 0, ready: false });
  const loc = useLocation();
  const nav = useNavigate();

  const slots = () => [...(navRef.current?.querySelectorAll('[data-slot]') ?? [])];
  const activeSlot = () => slots().find((el) => el.classList.contains('active'));

  const tick = () => {
    const s = st.current;
    const el = bubbleRef.current;
    if (!el) return;
    const f = (s.target - s.x) * SPRING.k;
    s.v = (s.v + f) * SPRING.damp;
    s.x += s.v;
    s.w += (s.tw - s.w) * 0.25;
    const speed = Math.abs(s.v);
    const stretch = Math.min(speed / 26, 0.45);
    const lift = s.drag ? 1.22 : 1;
    el.style.transform = `translateX(${s.x - s.w / 2}px) scale(${lift * (1 + stretch)}, ${lift * (1 - stretch * 0.38)})`;
    el.style.width = `${s.w}px`;
    // effet loupe sur les icônes sous la bulle
    for (const it of slots()) {
      const c = it.offsetLeft + it.offsetWidth / 2;
      const d = Math.min(1, Math.abs(c - s.x) / (s.w * 0.9));
      it.style.setProperty('--mag', (1 + (1 - d) * (s.drag ? 0.22 : 0.08)).toFixed(3));
      it.style.setProperty('--near', (1 - d).toFixed(3));
    }
    if (s.drag || speed > 0.05 || Math.abs(s.target - s.x) > 0.3 || Math.abs(s.tw - s.w) > 0.3) s.raf = requestAnimationFrame(tick);
    else s.raf = 0;
  };
  const kick = () => { if (!st.current.raf) st.current.raf = requestAnimationFrame(tick); };

  const snapTo = (el, instant = false) => {
    if (!el) return;
    const s = st.current;
    s.target = el.offsetLeft + el.offsetWidth / 2;
    s.tw = el.offsetWidth;
    if (instant || !s.ready) { s.x = s.target; s.w = s.tw; s.v = 0; s.ready = true; }
    kick();
  };

  useLayoutEffect(() => {
    if (st.current.drag) return;
    snapTo(activeSlot() ?? null, !st.current.ready);
    const onResize = () => snapTo(activeSlot(), true);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [loc.pathname, moreActive, items.length]);

  useEffect(() => () => cancelAnimationFrame(st.current.raf), []);

  useEffect(() => {
    let last = window.scrollY;
    const el = navRef.current;
    const onScroll = () => {
      const y = window.scrollY;
      if (y > last + 10 && y > 120) el?.classList.add('tucked');
      else if (y < last - 6 || y < 60) el?.classList.remove('tucked');
      last = y;
    };
    const onFocus = (e) => { if (e.target.matches?.('input, textarea, select, [contenteditable]')) el?.classList.add('typing'); };
    const onBlur = () => el?.classList.remove('typing');
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onBlur);
    return () => { window.removeEventListener('scroll', onScroll); document.removeEventListener('focusin', onFocus); document.removeEventListener('focusout', onBlur); };
  }, []);

  const localX = (e) => e.clientX - navRef.current.getBoundingClientRect().left;
  const onDown = (e) => {
    const s = st.current;
    s.drag = true; s.moved = false; s.startX = localX(e);
    s.target = Math.max(30, Math.min(navRef.current.clientWidth - 30, s.startX));
    navRef.current.setPointerCapture?.(e.pointerId);
    navRef.current.classList.add('dragging');
    kick();
  };
  const onMove = (e) => {
    const s = st.current;
    if (!s.drag) return;
    const x = localX(e);
    if (Math.abs(x - s.startX) > 6) s.moved = true;
    s.target = Math.max(s.w / 2, Math.min(navRef.current.clientWidth - s.w / 2, x));
    const near = nearest(x);
    if (near) s.tw = near.offsetWidth;
  };
  const nearest = (x) => slots().reduce((best, el) => {
    const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - x);
    return !best || d < best.d ? { el, d } : best;
  }, null)?.el;
  const onUp = (e) => {
    const s = st.current;
    if (!s.drag) return;
    s.drag = false;
    navRef.current.classList.remove('dragging');
    const el = nearest(localX(e));
    if (!el) return;
    snapTo(el);
    if (el.dataset.to !== undefined) nav(el.dataset.href);
    else if (el.dataset.more !== undefined) onMore?.();
  };

  return (
    <nav className="bottom-nav liquid" ref={navRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      onClickCapture={(e) => { if (e.detail > 0) e.preventDefault(); }}>
      <span className="liquid-bubble" ref={bubbleRef} aria-hidden="true"><span className="lb-refract" /><span className="lb-rim" /><span className="lb-shine" /></span>
      {items.map((i) => (
        <NavLink key={i.to} to={i.to} end={i.end} data-slot="" data-to={i.to} data-href={i.href} data-tour={`nav-${i.to || 'home'}`}
          className={({ isActive }) => (isActive && !moreActive ? 'active' : '')} draggable={false}>
          <span className="nav-icon-wrap"><Icon name={i.icon} size={23} />{i.badge > 0 && <em className="nav-count">{i.badge > 9 ? '9+' : i.badge}</em>}</span>
          <span>{i.label}</span>
        </NavLink>
      ))}
      {onMore && (
        <button type="button" data-slot="" data-more="" data-tour="nav-more" className={moreActive ? 'active' : ''} onClick={(e) => { if (e.detail === 0) onMore(); }}>
          <span className="nav-icon-wrap"><Icon name="grid" size={23} />{moreBadge && <em className="nav-dot" />}</span><span>Plus</span>
        </button>
      )}
    </nav>
  );
}
