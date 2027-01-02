import { useEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { motion, type MotionValue } from 'framer-motion';
import { X } from 'lucide-react';
import { liveSongSwipe, swipeIntent } from '../lib/liveSongSwipe';

interface Props {
  children: ReactNode;
  navigation: ReactNode;
  stageRef: RefObject<HTMLDivElement>;
  x: MotionValue<number>;
  disabled: boolean;
  first: boolean;
  last: boolean;
  busy: () => boolean;
  onStart: () => void;
  onReset: () => void;
  onTurn: (direction: -1 | 1) => void;
}

interface Drag {
  id: number;
  x: number;
  y: number;
  width: number;
  locked: boolean;
  sampleX: number;
  sampleTime: number;
  velocity: number;
  lastMove: number;
}

export function LiveSongTrack({ children, navigation, stageRef, x, disabled, first, last, busy, onStart, onReset, onTurn }: Props) {
  const [showHint, setShowHint] = useState(true);
  const drag = useRef<Drag | null>(null);
  useEffect(() => {
    // Never interrupt a committed page turn. Only the pointer that owns
    // an unfinished drag can leave the track between songs.
    const cancel = () => {
      if (drag.current?.locked) x.set(0);
      drag.current = null;
    };
    const checkSecondPointer = (event: globalThis.PointerEvent) => {
      if (!event.isPrimary) cancel();
    };
    if (disabled) cancel();
    window.addEventListener('pointerdown', checkSecondPointer, true);
    window.addEventListener('blur', cancel);
    return () => {
      cancel();
      window.removeEventListener('pointerdown', checkSecondPointer, true);
      window.removeEventListener('blur', cancel);
    };
  }, [disabled, x]);

  function start(event: PointerEvent<HTMLDivElement>) {
    if (disabled || busy() || !event.isPrimary || event.button !== 0 || event.defaultPrevented) return;
    const target = event.target as Element;
    if (target.closest('button, a, input, select, textarea, [contenteditable], [role="slider"]')) return;
    // Keep the original line as the target for long-press notes.
    target.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY, locked: false,
      width: event.currentTarget.clientWidth, sampleX: event.clientX,
      sampleTime: event.timeStamp, lastMove: event.timeStamp, velocity: 0,
    };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    if (disabled || busy()) {
      drag.current = null;
      return;
    }
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    if (!d.locked) {
      const intent = swipeIntent(dx, dy);
      if (intent === 'pending') return;
      if (intent === 'scroll') {
        drag.current = null;
        return;
      }
      d.locked = true;
      onStart();
    }
    const elapsed = event.timeStamp - d.sampleTime;
    if (elapsed > 0) d.velocity = (event.clientX - d.sampleX) * 1000 / elapsed;
    if (elapsed >= 80) {
      d.sampleX = event.clientX;
      d.sampleTime = event.timeStamp;
    }
    d.lastMove = event.timeStamp;
    const atEdge = dx > 0 ? first : last;
    x.set(atEdge ? dx * 0.08 : Math.max(-d.width, Math.min(d.width, dx)));
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    if (!d.locked || busy()) return;
    const velocity = event.timeStamp - d.lastMove < 90 ? d.velocity : 0;
    const direction = liveSongSwipe(event.clientX - d.x, event.clientY - d.y, velocity, d.width);
    if (event.type === 'pointerup' && !disabled && direction && !(direction < 0 ? first : last)) {
      setShowHint(false);
      onTurn(direction);
    } else {
      onReset();
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col"
      onPointerDown={start} onPointerMove={move} onPointerUp={finish}
      onPointerCancel={finish} onLostPointerCapture={finish}>
      <div ref={stageRef} className="service-mode-song-stage !relative flex-1">
        <motion.div className="service-mode-song-track" style={{ x }}>
          {children}
        </motion.div>
      </div>
      {showHint && navigation && !(first && last) && (
        <div className="flex shrink-0 touch-pan-y select-none items-center gap-1 border-t border-emerald-200 bg-emerald-50 pl-3 text-xs font-semibold text-emerald-900 dark:border-emerald-300/15 dark:bg-emerald-400/10 dark:text-emerald-200">
          <p className="flex-1 text-center">Swipe left for next, right for previous.</p>
          <button type="button" aria-label="Dismiss swipe tip" onClick={() => setShowHint(false)}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-emerald-500/10">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {navigation}
    </div>
  );
}
