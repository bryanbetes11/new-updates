import { glassExitDuration, useGlassOrigin } from '../hooks/useGlassOrigin';
import { memo, useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, X } from 'lucide-react';
import './GlassModal.css';
import { GlassRefraction } from './GlassRefraction';
import { nativeBackHandlers } from '../lib/nativeBack';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  mobileView?: 'sheet' | 'page' | 'dialog';
  hideCloseButton?: boolean;
  hideHeader?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  titleAlign?: 'left' | 'center';
  headerIcon?: ReactNode;
  bodyClassName?: string;
  dialogClassName?: string;
  frameless?: boolean;
  footer?: ReactNode;
  footerClassName?: string;
  onBack?: () => void;
  backLabel?: string;
  instantOpen?: boolean;
}

const desktopSizes = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-xl',
  xl: 'sm:max-w-3xl lg:max-w-4xl',
};

const MODAL_LOCK_ATTR = 'data-modal-lock-count';
const MODAL_LOCK_PREVIOUS_STYLES_ATTR = 'data-modal-lock-previous-styles';
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  'audio[controls]',
  'video[controls]',
  'summary',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');
const modalStack: HTMLElement[] = [];

interface ScrollLockSnapshot {
  htmlOverflow: string;
  htmlOverscrollBehavior: string;
  bodyOverflow: string;
  bodyOverscrollBehavior: string;
}

function readVisualViewport() {
  const viewport = window.visualViewport;
  return viewport
    ? { height: viewport.height, offsetTop: viewport.offsetTop }
    : { height: window.innerHeight, offsetTop: 0 };
}

function readScrollLockSnapshot(): ScrollLockSnapshot | null {
  const rawSnapshot = document.body.getAttribute(MODAL_LOCK_PREVIOUS_STYLES_ATTR);
  if (!rawSnapshot) return null;

  try {
    return JSON.parse(rawSnapshot) as ScrollLockSnapshot;
  } catch {
    return null;
  }
}

function writeScrollLockSnapshot(snapshot: ScrollLockSnapshot) {
  document.body.setAttribute(MODAL_LOCK_PREVIOUS_STYLES_ATTR, JSON.stringify(snapshot));
}

function hasNonModalScrollLock() {
  const root = document.documentElement;
  const body = document.body;
  return root.classList.contains('mobile-menu-active')
    || body.classList.contains('mobile-menu-active')
    || root.classList.contains('service-mode-active')
    || body.classList.contains('service-mode-active');
}

function lockBodyScroll() {
  const root = document.documentElement;
  const body = document.body;
  const nextCount = Number(body.getAttribute(MODAL_LOCK_ATTR) || '0') + 1;

  if (nextCount === 1) {
    writeScrollLockSnapshot({
      htmlOverflow: root.style.overflow,
      htmlOverscrollBehavior: root.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyOverscrollBehavior: body.style.overscrollBehavior,
    });
  }

  body.setAttribute(MODAL_LOCK_ATTR, String(nextCount));
  root.style.overflow = 'hidden';
  root.style.overscrollBehavior = 'none';
  body.style.overflow = 'hidden';
  body.style.overscrollBehavior = 'none';

  return () => {
    const currentCount = Number(body.getAttribute(MODAL_LOCK_ATTR) || '1');
    const nextCount = Math.max(0, currentCount - 1);

    if (nextCount === 0) {
      const snapshot = readScrollLockSnapshot();

      body.removeAttribute(MODAL_LOCK_ATTR);
      body.removeAttribute(MODAL_LOCK_PREVIOUS_STYLES_ATTR);

      // A dialog can open while another surface (for example Live Mode) owns
      // the body lock. If that surface closes first, restoring the captured
      // `overflow: hidden` snapshot would strand every subsequent page in a
      // non-scrollable state. Only restore a hidden snapshot while its owner is
      // still visibly active.
      const preserveCapturedLock = hasNonModalScrollLock();
      root.style.overflow = preserveCapturedLock ? snapshot?.htmlOverflow || '' : '';
      root.style.overscrollBehavior = preserveCapturedLock ? snapshot?.htmlOverscrollBehavior || '' : '';
      body.style.overflow = preserveCapturedLock ? snapshot?.bodyOverflow || '' : '';
      body.style.overscrollBehavior = preserveCapturedLock ? snapshot?.bodyOverscrollBehavior || '' : '';
    } else {
      body.setAttribute(MODAL_LOCK_ATTR, String(nextCount));
    }
  };
}

function isAvailableForFocus(element: HTMLElement) {
  if (element.matches(':disabled') || element.closest('[hidden], [inert], [aria-hidden="true"]')) {
    return false;
  }

  const style = window.getComputedStyle(element);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

function getFocusableElements(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    element => element.tabIndex >= 0 && isAvailableForFocus(element),
  );
}

function focusElement(element: HTMLElement) {
  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
}

function focusInitialElement(dialog: HTMLElement) {
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLElement && dialog.contains(activeElement)) return;

  const preferredElement = dialog.querySelector<HTMLElement>(
    '[data-modal-initial-focus], [data-autofocus], [autofocus]',
  );
  const target = preferredElement && isAvailableForFocus(preferredElement)
    ? preferredElement
    : dialog;

  focusElement(target);
}

function isTopmostModal(dialog: HTMLElement) {
  return modalStack[modalStack.length - 1] === dialog;
}

// Closing often clears the selected record in the parent. Keep its last
// rendered contents in place until the panel has finished leaving.
const ModalContents = memo(function ModalContents({ children }: { open: boolean; children: ReactNode }) {
  return <>{children}</>;
}, (_, next) => !next.open);

export function Modal({
  open,
  onClose,
  title,
  children,
  size = 'md',
  mobileView = 'sheet',
  hideCloseButton = false,
  hideHeader = false,
  closeOnBackdrop = true,
  closeOnEscape = true,
  titleAlign = 'left',
  headerIcon,
  bodyClassName = '',
  dialogClassName = '',
  frameless = false,
  footer,
  footerClassName = '',
  onBack,
  backLabel = 'Back',
  instantOpen = true,
}: ModalProps) {
  const [visible, setVisible] = useState(false);
  const closing = !open && visible;
  const [visualViewport, setVisualViewport] = useState<{ height: number; offsetTop: number } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const shouldRender = open || visible;
  useGlassOrigin(dialogRef, frameless || !shouldRender ? undefined : closing ? 'closing' : 'open');

  const requestClose = useCallback(() => {
    if (closing) return;
    onClose();
  }, [closing, onClose]);

  useEffect(() => {
    if (open) {
      if (!visible) {
        restoreFocusRef.current = document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
        // Capture the viewport before mounting so the dialog does not resize
        // during its entrance animation on mobile browsers.
        setVisualViewport(readVisualViewport());
      }
      setVisible(true);
    } else if (visible) {
      const t = setTimeout(() => setVisible(false), frameless ? 200 : glassExitDuration());
      return () => clearTimeout(t);
    }
  }, [open, visible, frameless]);

  useEffect(() => {
    if (!visible) return;
    return lockBodyScroll();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    return nativeBackHandlers.register(() => {
      if (!dialogRef.current || !isTopmostModal(dialogRef.current)) return false;
      if (closeOnEscape) {
        if (onBack) onBack(); else requestClose();
      }
      return true;
    }, 100);
  }, [visible, closeOnEscape, onBack, requestClose]);

  useEffect(() => {
    if (!visible) return;
    const viewport = window.visualViewport;
    const listenerOptions: AddEventListenerOptions = { passive: true };
    let animationFrame = 0;
    const updateViewport = () => {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(() => {
        const nextViewport = readVisualViewport();
        setVisualViewport(current => (
          current
          && Math.abs(current.height - nextViewport.height) < 0.5
          && Math.abs(current.offsetTop - nextViewport.offsetTop) < 0.5
            ? current
            : nextViewport
        ));
      });
    };
    window.addEventListener('resize', updateViewport, listenerOptions);
    viewport?.addEventListener('resize', updateViewport, listenerOptions);
    viewport?.addEventListener('scroll', updateViewport, listenerOptions);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const previouslyFocused = restoreFocusRef.current;
    modalStack.push(dialog);

    const animationFrame = window.requestAnimationFrame(() => {
      if (isTopmostModal(dialog)) focusInitialElement(dialog);
    });

    const handleFocusIn = (event: FocusEvent) => {
      if (!isTopmostModal(dialog)) return;
      // The song picker is a full-screen child flow portaled above this dialog.
      if (event.target instanceof Element && event.target.closest('.setlist-builder-page')) return;
      if (event.target instanceof Node && !dialog.contains(event.target)) {
        focusInitialElement(dialog);
      }
    };

    document.addEventListener('focusin', handleFocusIn);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      document.removeEventListener('focusin', handleFocusIn);

      const shouldRestoreFocus = isTopmostModal(dialog);
      const stackIndex = modalStack.lastIndexOf(dialog);
      if (stackIndex !== -1) modalStack.splice(stackIndex, 1);

      if (shouldRestoreFocus && previouslyFocused?.isConnected) {
        focusElement(previouslyFocused);
      }
      if (restoreFocusRef.current === previouslyFocused) restoreFocusRef.current = null;
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog || !isTopmostModal(dialog)) return;
      if (document.querySelector('.setlist-builder-page')) return;

      if (event.key === 'Escape') {
        if (closeOnEscape) requestClose();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusableElements = getFocusableElements(dialog);
      if (focusableElements.length === 0) {
        event.preventDefault();
        focusElement(dialog);
        return;
      }

      const firstFocusableElement = focusableElements[0];
      const lastFocusableElement = focusableElements[focusableElements.length - 1];
      const activeElement = document.activeElement;
      const focusIsOutsideDialog = !(activeElement instanceof Node) || !dialog.contains(activeElement);

      if (event.shiftKey && (activeElement === firstFocusableElement || activeElement === dialog || focusIsOutsideDialog)) {
        event.preventDefault();
        focusElement(lastFocusableElement);
      } else if (!event.shiftKey && (activeElement === lastFocusableElement || activeElement === dialog || focusIsOutsideDialog)) {
        event.preventDefault();
        focusElement(firstFocusableElement);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [visible, closeOnEscape, requestClose]);

  // Render on the same commit that opens the modal. Waiting for the effect to
  // copy `open` into `visible` adds an avoidable paint before anything appears,
  // which is especially noticeable on mobile event pages.
  if (!shouldRender) return null;

  const backdropClass = closing ? 'animate-fade-out' : instantOpen ? '' : 'animate-fade-in';
  const isMobilePage = mobileView === 'page';
  const isMobileDialog = mobileView === 'dialog';

  return createPortal(
    <div
      data-glass-host={frameless ? undefined : mobileView}
      data-ss-modal={frameless ? mobileView : undefined}
      className={`fixed inset-x-0 top-0 z-[2147483647] flex justify-center ${isMobilePage ? 'items-stretch sm:items-center' : isMobileDialog ? 'items-center' : 'items-end sm:items-center'}`}
      style={{
        height: visualViewport?.height ?? window.innerHeight,
        top: visualViewport?.offsetTop ?? 0,
        ['--modal-visual-height' as string]: `${visualViewport?.height ?? window.innerHeight}px`,
      }}
      onClick={() => { if (closeOnBackdrop) requestClose(); }}
      role="presentation"
    >
      <div className={`modal-backdrop fixed inset-0 bg-black/50 sm:backdrop-blur-sm ${backdropClass}`} />
      <div
        ref={dialogRef}
        className={`modal-dialog-viewport relative min-h-0 w-full focus-visible:outline-none ${desktopSizes[size]} ${isMobilePage ? 'h-[100dvh] rounded-none sm:h-auto sm:rounded-2xl' : isMobileDialog ? 'mx-4 rounded-[28px]' : 'rounded-t-[28px] sm:rounded-2xl'} bg-white dark:bg-[#1c1b1e] ring-1 ring-black/[0.06] dark:ring-white/[0.08] ${isMobilePage ? 'max-h-[100dvh] sm:max-h-[85vh]' : 'max-h-[92dvh] sm:max-h-[85vh]'} flex flex-col overflow-hidden ${isMobilePage || isMobileDialog ? '' : 'sm:mx-4'} ${dialogClassName}`}
        data-glass-panel={frameless ? undefined : ''}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={!hideHeader && title ? titleId : undefined}
        aria-label={hideHeader || !title ? title || 'Dialog' : undefined}
        tabIndex={-1}
        data-frameless={frameless || undefined}
        data-modal-sheet
      >
        {!frameless && <GlassRefraction cornerRadius={28} settleMs={410} />}
        {!hideHeader && (
          <div
            data-modal-header
            className={`relative flex items-center justify-between px-5 border-b border-black/[0.05] dark:border-white/[0.06] shrink-0 ${titleAlign === 'center' ? 'pt-8 pb-5' : isMobileDialog ? 'pt-5 pb-4 sm:pt-7' : 'pt-7 pb-4'} ${isMobilePage ? 'sm:pt-7 sm:pb-4' : ''}`}
            style={isMobilePage ? { paddingTop: 'calc(env(safe-area-inset-top) + 1.25rem)' } : undefined}
          >
            {!isMobilePage && !isMobileDialog && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 w-8 h-1 rounded-full bg-gray-200 dark:bg-gray-700 sm:hidden" />
            )}
            <div className={`flex min-w-0 items-center gap-2 ${titleAlign === 'center' ? 'contents' : ''}`}>
              {headerIcon && titleAlign !== 'center' && (
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/[0.12] text-emerald-600 dark:text-emerald-300">
                  {headerIcon}
                </span>
              )}
              {onBack && titleAlign !== 'center' && (
                <button
                  type="button"
                  onClick={onBack}
                  className="-ml-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-white/[0.07] dark:hover:text-white"
                  aria-label={backLabel}
                  title={backLabel}
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
              )}
              <h2
                id={titleId}
                className={`truncate text-[15px] font-bold text-gray-900 dark:text-white ${titleAlign === 'center' ? 'absolute left-1/2 -translate-x-1/2 text-center' : ''}`}
                style={{ letterSpacing: '-0.02em' }}
              >
                {title}
              </h2>
            </div>
            {!hideCloseButton && (
              <button
                type="button"
                onClick={requestClose}
                className="p-1.5 -mr-1 rounded-xl text-gray-400 hover:bg-gray-100 dark:hover:bg-white/[0.07] hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        )}
        {hideHeader && !frameless && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 w-8 h-1 rounded-full bg-gray-200 dark:bg-gray-700 sm:hidden z-10" />
        )}
        <div
          className={`min-h-0 overflow-y-auto overflow-x-hidden flex-1 px-5 py-5 scrollbar-thin overscroll-contain touch-action-pan-y ${bodyClassName}`}
          style={isMobilePage ? { paddingBottom: 'calc(env(safe-area-inset-bottom) + 1.25rem)' } : undefined}
          data-modal-body
        >
          <ModalContents open={open || frameless}>{children}</ModalContents>
        </div>
        {footer && (
          <div
            className={`shrink-0 border-t border-black/[0.06] bg-white/95 px-5 pt-3 backdrop-blur-xl dark:border-white/[0.07] dark:bg-[#1c1b1e]/95 ${footerClassName}`}
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}
            data-modal-footer
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
