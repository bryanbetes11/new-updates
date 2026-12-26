import { useCallback, useLayoutEffect, useRef, type ReactNode, type PointerEvent } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import { Archive, CircleEllipsis } from './ServeIcons';

const width = 142;
const actionClass = 'flex w-[60px] shrink-0 flex-col items-center gap-1 text-[12px] font-normal leading-[14px] text-[#68686d] dark:text-[#aeaeb2] active:opacity-70';
const pillClass = 'flex h-[50px] w-full items-center justify-center rounded-full text-white';
type Gesture = { id: number; x: number; y: number; origin: number; start: number; dragging: boolean };

export interface ConversationSwipeProps {
  open: boolean;
  busy: boolean;
  setOpen: (open: boolean) => void;
  archive: () => void;
}

export function ConversationSwipe({ children, name, open, busy, setOpen, archive, options }: ConversationSwipeProps & {
  children: ReactNode; name: string; options: () => void;
}) {
  const x = useMotionValue(0);
  const reduced = useReducedMotion();
  // Both buttons unfold from the trailing edge. Their centers travel at
  // different speeds so a partial swipe reveals both actions together.
  const moreX = useTransform(x, [-width - 16, -width, 0], [-12, 0, 102]);
  const archiveX = useTransform(x, [-width - 16, -width, 0], [-4, 0, 32]);
  const scaleX = useTransform(x, [-width - 16, -width, 0], [1.09, 1, 0]);
  const scaleY = useTransform(x, [-width - 16, -width, -85, 0], [0.96, 1, 0.88, 0.54]);
  const opacity = useTransform(x, [-104, -28], [1, 0]);
  const labelOpacity = useTransform(x, [-width, -96], [1, 0]);
  const shape = reduced ? {} : { scaleX, scaleY };
  const gesture = useRef<Gesture | null>(null);
  const ignoreTap = useRef(false);
  const settle = useCallback((expanded: boolean) => {
    const target = expanded ? -width : 0;
    if (reduced) x.jump(target);
    else if (x.get() !== target) animate(x, target, { type: 'spring', stiffness: 420, damping: 30, mass: 0.85 });
  }, [reduced, x]);

  useLayoutEffect(() => {
    if (!gesture.current?.dragging) settle(open);
    return () => x.stop();
  }, [open, settle, x]);

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const swipe = gesture.current;
    if (!swipe || swipe.id !== event.pointerId) return;
    const dx = event.clientX - swipe.x;
    if (!swipe.dragging) {
      const dy = event.clientY - swipe.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
      ignoreTap.current = true;
      if (Math.abs(dx) < Math.abs(dy) * 1.25) {
        gesture.current = null;
        return;
      }
      swipe.dragging = true;
      if (event.pointerType === 'mouse' && event.type === 'pointermove') event.currentTarget.setPointerCapture(event.pointerId);
      x.stop();
    }
    const next = swipe.origin + dx;
    const stretch = !reduced && next < -width ? 16 * Math.tanh((-width - next) / 80) : 0;
    x.set(Math.max(-width, Math.min(0, next)) - stretch);
  };

  const finish = (event: PointerEvent<HTMLDivElement>) => {
    const swipe = gesture.current;
    if (!swipe || swipe.id !== event.pointerId) return;
    if (event.type === 'pointerup') move(event);
    gesture.current = null;
    if (!swipe.dragging) {
      if (event.timeStamp - swipe.start >= 520) ignoreTap.current = true;
      return;
    }
    const dx = event.clientX - swipe.x;
    const speed = dx / Math.max(1, event.timeStamp - swipe.start);
    const expanded = event.type === 'pointercancel' ? open
      : Math.abs(speed) > 0.4 && Math.abs(dx) > 20 ? dx < 0 : x.get() < -width * 0.4;
    if (expanded === open) settle(open);
    else setOpen(expanded);
  };

  return (
    <div
      className="relative overflow-clip touch-pan-y"
      data-conversation-swipe={open ? 'open' : 'closed'}
      onKeyDown={event => {
        ignoreTap.current = false;
        if (event.key === 'Escape') setOpen(false);
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault();
          options();
        }
      }}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        ignoreTap.current = false;
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, origin: x.get(), start: event.timeStamp, dragging: false };
      }}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={finish}
      onClickCapture={event => {
        if (ignoreTap.current) {
          event.stopPropagation();
          ignoreTap.current = false;
        }
      }}
    >
      <motion.div className="relative" style={{ x }} onClickCapture={event => {
        if (open) {
          event.stopPropagation();
          setOpen(false);
        }
      }}>{children}</motion.div>
      <div className="absolute inset-y-0 right-0 flex items-center justify-end gap-2.5 pr-0.5" style={{ width, pointerEvents: open ? 'auto' : 'none' }} aria-hidden={!open}>
        <motion.button type="button" style={{ opacity, x: reduced ? 0 : moreX }} tabIndex={open ? 0 : -1} disabled={!open || busy} aria-label={`More options for ${name}`}
          onClick={options} className={actionClass}>
          <motion.span className={`${pillClass} bg-[#67696d]`} style={shape}><CircleEllipsis /></motion.span>
          <motion.span style={{ opacity: labelOpacity }}>More</motion.span>
        </motion.button>
        <motion.button type="button" style={{ opacity, x: reduced ? 0 : archiveX }} tabIndex={open ? 0 : -1} disabled={!open || busy} aria-label={`Archive ${name} for me`}
          onClick={archive} className={actionClass}>
          <motion.span className={`${pillClass} bg-[#9b32ff]`} style={shape}><Archive /></motion.span>
          <motion.span style={{ opacity: labelOpacity }}>Archive</motion.span>
        </motion.button>
      </div>
      {!open && <button type="button" className="sr-only focus-visible:not-sr-only" onClick={options}>Chat options for {name}</button>}
    </div>
  );
}
