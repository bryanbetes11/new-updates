import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode, type CSSProperties } from 'react';
import { animate, motion, type MotionStyle, useMotionValue, useReducedMotion, useSpring, useTransform } from 'framer-motion';
import { preloadRoute } from '../lib/routePreload';
import { GlassRefraction } from './GlassRefraction';
import { FluidBarBackdrop, type BarGeometry } from './FluidBarBackdrop';
import type { NavigationIcon } from './NavigationIcons';

interface Tab {
  path: string;
  label: string;
  icon: NavigationIcon;
  badge: number;
}

export interface SearchOrigin {
  width: number;
  height: number;
  right: number;
  iconShift: number;
}

interface Props {
  tabs: Tab[];
  selected: number;
  docked: boolean;
  onSelect: (index: number) => void;
  searchIcon: ReactNode;
  searching: boolean;
  onSearch: (origin?: SearchOrigin) => void;
}

interface Gesture {
  id: number;
  x: number;
  y: number;
  start: number;
  rect: DOMRect;
  box: BarGeometry;
  dragging: boolean;
}

const spring = { type: 'spring', stiffness: 470, damping: 24, mass: 0.85 } as const;
// A velocity impulse stretches the lens, then compresses it as it lands.
// Both axes and the icon reveal share the same damped oscillation.
const recoil = { type: 'spring', stiffness: 620, damping: 15, mass: 1, velocity: 36 } as const;

export function GlassTabBar({ tabs, selected, docked, onSelect, searchIcon, searching, onSearch }: Props) {
  const bar = useRef<HTMLElement>(null);
  const lens = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLButtonElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<number | null>(null);
  const [box, setBox] = useState<BarGeometry | null>(null);
  const reduced = useReducedMotion();
  const fluid = !docked && !reduced;
  const last = tabs.length - 1;
  const position = useMotionValue(Math.max(0, selected));
  const lift = useMotionValue(0);
  const bounce = useMotionValue(0);
  const previous = useRef(selected);
  const join = useSpring(0, { stiffness: 660, damping: 42, mass: 0.65 });
  const pull = useTransform(join, value => -5 * value);
  const contourId = 'nav-contour-' + useId().replace(/[^a-z0-9]/gi, '');
  const clipPath = useTransform(join, value => value > 0.01 ? 'url(#' + contourId + ')' : 'none');
  // Express the capsule and the clipped icon ink in the same tab-width units.
  // Search sits outside the grid, so its centre moves with the glass bridge.
  const searchSlot = useTransform(pull, shift =>
    box ? (box.searchX + shift - box.firstX) / box.step : tabs.length,
  );
  const centre = useTransform(() => {
    const value = position.get();
    // Keep long jumps inside the end caps. Only drags travel onto the menu.
    if (!box) return Math.max(-0.085, Math.min(last + 0.085, value));
    const distance = searchSlot.get() - last;
    return value <= last ? value : last + distance * (value - last);
  });
  // Transfer the lift from the bar to the separate round button as Search
  // catches the lens. The icon mask uses the same dimensions as the lens.
  const landing = useTransform(() => box ? Math.max(0, Math.min(1, (position.get() - last) * 2 - 1)) : 0);
  const barLift = useTransform(() => lift.get() * (1 - landing.get()));
  const scaleX = useTransform(() => {
    const value = position.get();
    const raised = barLift.get();
    const t = landing.get();
    if (reduced) return 1;
    const stretch = 0.16 * bounce.get() + 0.13 * raised * Math.abs(Math.sin(Math.PI * value));
    const width = (1 + stretch) * (1 + 0.09 * raised);
    return box ? width + ((box.height - 10) / box.step - width) * t : width;
  });
  const scaleY = useTransform(() =>
    reduced ? 1 : 1 + 0.22 * barLift.get() - 0.12 * bounce.get() * (1 - landing.get()),
  );

  useEffect(() => {
    const target = Math.max(0, selected);
    const changed = previous.current !== selected;
    previous.current = selected;
    if (reduced) {
      position.jump(target);
      bounce.jump(0);
    } else {
      animate(position, target, spring);
      if (changed && selected >= 0) animate(bounce, 0, recoil);
    }
    return () => { position.stop(); bounce.stop(); };
  }, [selected, reduced, position, bounce]);

  function begin(event: PointerEvent<HTMLButtonElement>, index: number) {
    if (!event.isPrimary || event.button !== 0 || gesture.current || !bar.current || !search.current) return;
    suppressClick.current = false;
    if (index !== tabs.length) void preloadRoute(tabs[index].path);
    // Measure once, before any of the glass moves. The real buttons stay still.
    const rect = bar.current.getBoundingClientRect();
    const first = bar.current.querySelector('button')!.getBoundingClientRect();
    const button = search.current.getBoundingClientRect();
    const geometry = {
      width: rect.width, height: rect.height, step: first.width,
      firstX: first.left - rect.left + first.width / 2,
      searchX: button.left - rect.left + button.width / 2,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      start: index, rect, box: geometry, dragging: false,
    };
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    const dx = event.clientX - g.x;
    const dy = event.clientY - g.y;
    if (!g.dragging) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      suppressClick.current = true;
      if (Math.abs(dy) > Math.abs(dx)) {
        gesture.current = null;
        return;
      }
      g.dragging = true;
      position.stop();
      bounce.jump(0);
      setBox(g.box);
      if (fluid) animate(lift, 1, { ...spring, damping: 22 });
    }

    const { firstX, step, searchX } = g.box;
    const centre = g.start === tabs.length ? searchX : firstX + g.start * step;
    const offset = (g.x - g.rect.left - centre) * Math.max(0, 1 - Math.abs(dx) / (step / 2));
    const px = event.clientX - g.rect.left - offset;
    const edge = firstX + last * step;
    const raw = px <= edge ? (px - firstX) / step : last + (px - edge) / (searchX - edge);
    const bounded = Math.max(0, Math.min(tabs.length, raw));
    const target = Math.round(bounded);
    if (fluid && raw > last) {
      // The bridge peaks over the gap and pinches off before the finger
      // reaches the centre of Search, even if the user keeps holding there.
      const crossing = Math.min(1, (raw - last) / 0.84);
      // Keep the waist full through the crossing, with a short taper at either end.
      join.set((4 * crossing * (1 - crossing)) ** 0.8);
      const snap = Math.max(0, (crossing - 0.6) / 0.4);
      position.set(bounded + (tabs.length - bounded) * snap * snap * (3 - 2 * snap));
    } else {
      join.set(0);
      position.set(reduced ? target : bounded + 0.08 * Math.tanh(raw - bounded));
    }
    if (target !== preview) {
      setPreview(target);
      if (target < tabs.length) void preloadRoute(tabs[target].path);
    }
  }

  function finish(event: PointerEvent<HTMLButtonElement>) {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    gesture.current = null;
    if (!g.dragging) return;
    const released = event.type === 'pointerup' &&
      event.clientY >= g.rect.top - 40 && event.clientY <= g.rect.bottom + 40;
    const target = released ? Math.round(position.get()) : selected;
    const opensSearch = target === tabs.length;
    // Capture the last painted frame before returning the hidden lens home.
    const bounds = opensSearch && fluid ? lens.current?.getBoundingClientRect() : null;
    const snap = Math.max(0, opensSearch ? selected : target);
    setPreview(null);
    join.set(0);
    if (fluid) {
      animate(lift, 0, { ...spring, onComplete: () => setBox(null) });
    } else {
      setBox(null);
    }
    if (reduced) position.jump(snap);
    else {
      animate(position, snap, { ...spring, velocity: 0, delay: opensSearch ? 0.14 : 0 });
      if (released && target === selected) animate(bounce, 0, { ...recoil, velocity: 24 });
    }
    if (opensSearch) {
      onSearch(bounds ? {
        width: bounds.width,
        height: bounds.height,
        right: g.rect.left + g.box.searchX + g.rect.height / 2 - bounds.right,
        iconShift: pull.get(),
      } : undefined);
    } else if (target !== selected) onSelect(target);
  }

  function controls(index: number) {
    return {
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => begin(event, index),
      onPointerMove: move,
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture: finish,
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        // Only swallow the original button's trailing pointer click.
        if (suppressClick.current && event.detail !== 0) {
          event.stopPropagation();
          return;
        }
        if (index === tabs.length) onSearch();
        else {
          if (!reduced && index === selected) animate(bounce, 0, { ...recoil, velocity: 24 });
          onSelect(index);
        }
      },
    };
  }

  const highlighted = preview ?? selected;
  return (
    <motion.div data-mobile-nav="true" data-docked={docked} data-searching={searching}
      data-dragging={preview !== null || undefined} className="glass-holder lg:hidden"
      style={{
        '--lens-center': centre, '--lens-width': scaleX,
        '--lens-height': scaleY, '--lens-landing': landing, '--search-slot': searchSlot,
      } as MotionStyle}>
      {fluid && box && <FluidBarBackdrop contourId={contourId} box={box} position={position} lift={barLift} join={join} />}
      <nav ref={bar} className="glass-bar glass-surface" aria-label="Main navigation">
        {!docked && <GlassRefraction />}
        <motion.div className="glass-track" style={{ clipPath }} aria-hidden="true">
          <div className="glass-position" hidden={highlighted < 0 || (highlighted > last && !fluid)}>
            <div ref={lens} className="glass-lens">{!docked && <GlassRefraction />}</div>
          </div>
        </motion.div>
        {tabs.map(({ path, label, badge, icon: Icon }, index) => (
          <button key={path} type="button" aria-label={label}
            aria-current={selected === index ? 'page' : undefined}
            aria-description={badge > 0 ? badge + (badge === 1 ? ' alert' : ' alerts') : undefined}
            style={{ "--slot": index } as CSSProperties}
            data-highlighted={highlighted === index || undefined} {...controls(index)}>
            <span aria-hidden="true">
              <Icon active className="glass-icon" />
              {badge > 0 && <b>{badge > 99 ? '99+' : badge}</b>}
            </span>
            {highlighted >= 0 && (
              <span className="glass-ink" aria-hidden="true"><Icon active className="glass-icon" /></span>
            )}
          </button>
        ))}
      </nav>
      <button ref={search} type="button" className="glass-search glass-surface"
        aria-haspopup="dialog" aria-expanded={searching} aria-label="Search and more"
        data-highlighted={highlighted === tabs.length || undefined} {...controls(tabs.length)}>
        {!docked && <GlassRefraction />}
        <motion.span className="glass-search-mark" style={{ x: pull, width: box?.step }}>
          {searchIcon}
          {fluid && box && <span className="glass-ink" aria-hidden="true">{searchIcon}</span>}
        </motion.span>
      </button>
    </motion.div>
  );
}
