import { useEffect, useRef, type ReactNode } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import './PhoneToolbar.css';

interface ToolbarProps {
  placeholder: string;
  search: string;
  onSearch: (query: string) => void;
  action?: ReactNode;
  children?: ReactNode;
}

export function PhoneToolbar({ placeholder, search, onSearch, action, children }: ToolbarProps) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    // WebKit can pan the visual viewport independently of the document
    // during keyboard presentation. Follow that pan without scrolling the list.
    const root = document.documentElement;
    const pinHeader = () => {
      const top = Math.max(0, viewport.offsetTop);
      if (top && (input.current === document.activeElement || root.style.getPropertyValue('--phone-search-top'))) {
        root.style.setProperty('--phone-search-top', top + 'px');
      } else {
        root.style.removeProperty('--phone-search-top');
      }
    };
    viewport.addEventListener('resize', pinHeader);
    viewport.addEventListener('scroll', pinHeader);
    const field = input.current;
    field?.addEventListener('focus', pinHeader);
    return () => {
      viewport.removeEventListener('resize', pinHeader);
      viewport.removeEventListener('scroll', pinHeader);
      field?.removeEventListener('focus', pinHeader);
      root.style.removeProperty('--phone-search-top');
    };
  }, []);

  return (
    <div className="phone-toolbar">
      <div className="flex items-center gap-2.5">
        <div className="phone-search">
          <Search className="h-[18px] w-[18px] shrink-0" />
          <input
            ref={input}
            type="text"
            enterKeyHint="search"
            aria-label={placeholder}
            placeholder={placeholder}
            value={search}
            onChange={event => onSearch(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
            }}
          />
          {search && (
            <button type="button" aria-label="Clear search" className="grid size-11 shrink-0 place-items-center"
              onMouseDown={event => event.preventDefault()}
              onClick={() => { onSearch(''); input.current?.focus({ preventScroll: true }); }}>
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {action}
      </div>
      {children && <div className="phone-tools">{children}</div>}
    </div>
  );
}

type Choice<T extends string> = { value: T; label: string; count?: number };

export function PhonePicker<T extends string>({ label, value, options, onChange, count }: {
  label: string; value: T; options: Choice<T>[]; onChange: (value: T) => void; count: number;
}) {
  const current = options.find(option => option.value === value) ?? options[0];
  return (
    <label className="phone-picker">
      <span aria-hidden="true" className="truncate">{current.label}</span>
      <span className="phone-count" aria-live="polite">{count}</span>
      <ChevronDown className="h-3.5 w-3.5 shrink-0" />
      <select value={value} aria-label={label} onChange={event => onChange(event.target.value as T)}
        className="absolute inset-0 h-full w-full opacity-0">
        {options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}{option.count === undefined ? '' : ' (' + option.count + ')'}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PhoneSelection({ count, total, toggleAll, clear, confirmDelete }: {
  count: number; total: number; toggleAll: () => void; clear: () => void; confirmDelete: () => void;
}) {
  return (
    <>
      <button type="button" disabled={!total} onClick={count ? clear : toggleAll}>{count ? 'Clear' : 'Select all'}</button>
      <span className="phone-count" aria-live="polite">{count} selected</span>
      <button type="button" aria-haspopup="dialog" className="phone-delete" disabled={!count} onClick={confirmDelete}>Delete</button>
    </>
  );
}
