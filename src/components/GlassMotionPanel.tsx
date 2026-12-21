import { forwardRef, useImperativeHandle, useRef, type HTMLAttributes } from 'react';
import { useGlassPresence } from '../hooks/useGlassOrigin';
import './GlassModal.css';

type Props = HTMLAttributes<HTMLDivElement> & { positioned?: boolean };

// Anchored dialogs keep their own placement, backdrop and dismissal policy.
export const GlassMotionPanel = forwardRef<HTMLDivElement, Props>(
  function GlassMotionPanel({ positioned, ...props }, forwardedRef) {
    const ref = useRef<HTMLDivElement>(null);
    useImperativeHandle(forwardedRef, () => ref.current!, []);
    useGlassPresence(ref, positioned);
    return <div {...props} ref={ref} data-glass-panel="" />;
  },
);
