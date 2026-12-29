import { useEffect, useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Check, ChevronRight, ClipboardCheck, Guitar, Lightbulb, ListOrdered, Plus, Search, Trash2, Users, Volume2, X } from 'lucide-react';
import { useRecoverableDraft } from '../hooks/useRecoverableDraft';
import {
  assignRemaining, dueOptions, isObservationDraftList, newObservation, observationIssue, observationLines,
  POST_EVENT_CATEGORIES, splitObservation, suggestedOwners, type FollowUp, type ObservationDraft, type OwnerOption,
} from '../lib/observationLog';
import type { PostEventObservationCategory } from '../types';
import { Modal } from './Modal';

const icons = { sound: Volume2, instruments: Guitar, lighting: Lightbulb, service_flow: ListOrdered, team: Users, other: ClipboardCheck };
const fieldLabel = 'text-sm font-bold text-gray-900 dark:text-white/90';
const muted = 'text-xs text-gray-500 dark:text-white/60';
const link = 'text-xs font-bold text-brand-700 hover:underline dark:text-brand-300';
const chip = 'flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl border px-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';
const choice = (selected: boolean) => selected
  ? 'border-brand-500 bg-brand-50 text-brand-800 dark:border-brand-400/60 dark:bg-brand-400/15 dark:text-brand-200'
  : 'border-gray-200 text-gray-700 hover:border-brand-400 dark:border-white/10 dark:bg-white/[0.025] dark:text-white/80 dark:hover:border-brand-400/60';
const areaName = (category: PostEventObservationCategory) => POST_EVENT_CATEGORIES.find(area => area.value === category)?.label;

type OwnerProps = {
  owners: OwnerOption[];
  category: PostEventObservationCategory;
  today: string;
  value: FollowUp;
  onChange: (value: FollowUp) => void;
};

export function ObservationOwner({ owners, category, today, value, onChange }: OwnerProps) {
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const selected = owners.find(owner => owner.id === value.assigned_to);
  const suggestions = suggestedOwners(owners, category);
  const dates = dueOptions(today);
  const matches = owners.filter(owner => [owner.name, ...owner.roles].join(' ').toLowerCase().includes(query.trim().toLowerCase()));

  const choose = (id: string) => {
    onChange({ assigned_to: id, due_date: id ? value.due_date || dates[1].value : '' });
    setQuery('');
    setSearching(false);
  };
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className={fieldLabel}>Owner{!value.assigned_to && <span className={muted + ' font-normal'}> · Optional</span>}</span>
        {value.assigned_to && !searching && (
          <div className="order-last flex w-full min-w-0 items-center justify-between gap-1 rounded-xl bg-brand-500/10 pl-3 text-sm font-semibold text-brand-800 dark:text-brand-200 sm:order-none sm:ml-1 sm:w-auto sm:flex-1">
            <span className="min-w-0 break-words">{selected?.name || 'Unavailable member'} {selected?.roles.length ? <span className={muted}> · {selected.roles.join(' · ')}</span> : null}</span>
            <button type="button" onClick={() => choose('')} aria-label="Remove owner and due date" className="grid size-10 shrink-0 place-items-center"><X className="size-4" /></button>
          </div>
        )}
        {owners.length > 0 && (
          <button type="button" aria-expanded={searching} onClick={() => { setSearching(!searching); setQuery(''); }} className={link + ' inline-flex min-h-9 items-center gap-1'}>
            {searching ? <><X className="size-3.5" /> Close search</> : <><Search className="size-3.5" /> {value.assigned_to ? 'Change owner' : 'All members'}</>}
          </button>
        )}
      </div>
      {searching ? (
        <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-white/15">
          <input type="search" autoFocus aria-label="Search members by name or role" className="input-field w-full !rounded-none !border-0 text-base sm:text-sm" value={query} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && matches.length === 1 && !event.nativeEvent.isComposing) { event.preventDefault(); choose(matches[0].id); }
            }}
            placeholder="Search by name or role" />
          <div className="max-h-44 divide-y divide-gray-200 overflow-y-auto overscroll-contain dark:divide-white/10">
            {matches.map(owner => (
              <button type="button" key={owner.id} onClick={() => choose(owner.id)} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-brand-500/10">
                <span className="break-words font-semibold">{owner.name}</span>
                <span className={muted + ' text-right'}>{owner.roles.join(' · ')}</span>
                {selected?.id === owner.id && <Check className="size-4 shrink-0 text-brand-500" />}
              </button>
            ))}
            {!matches.length && <p className={muted + ' p-3'}>No matching members.</p>}
          </div>
        </div>
      ) : value.assigned_to ? null : suggestions.length ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Suggested owners from this service">
          {suggestions.map(owner => (
            <button type="button" key={owner.id} onClick={() => choose(owner.id)} className={chip + ' ' + choice(false) + ' max-w-full flex-wrap !justify-start !gap-x-2 !gap-y-0 !px-3 py-1.5 text-left'}>
              <span className="break-words">{owner.name}</span><span className={muted + ' font-normal'}>{owner.roles.join(' · ')}</span>
            </button>
          ))}
        </div>
      ) : <p className={muted}>{owners.length ? 'Choose a member now or assign this later.' : 'No eligible members available. You can assign this later.'}</p>}
      {value.assigned_to && !searching && (
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className={fieldLabel}>Due date</span>
            <input aria-label="Due date" type="date" min={today} value={value.due_date}
              onChange={event => onChange({ ...value, due_date: event.target.value })}
              className="input-field !min-h-10 !w-auto max-w-full !px-2 !py-1 text-sm" />
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {dates.map(date => (
              <button key={date.label} type="button" aria-pressed={value.due_date === date.value} className={chip + ' ' + choice(value.due_date === date.value)}
                onClick={() => onChange({ ...value, due_date: date.value })}>{date.label}</button>
            ))}
          </div>
          <p className={muted}>Owners get reminders until the issue is resolved.</p>
        </div>
      )}
    </div>
  );
}

const emptyDrafts: ObservationDraft[] = [];

type LogProps = {
  open: boolean;
  recoveryKey: string;
  canManage: boolean;
  today: string;
  owners: OwnerOption[];
  onClose: () => void;
  onSave: (notes: ObservationDraft[]) => Promise<void>;
  onCount: (count: number) => void;
};

export function ObservationLog({ open, recoveryKey, canManage, owners, today, onClose, onSave, onCount }: LogProps) {
  const [drafts, update, recovery] = useRecoverableDraft(recoveryKey, emptyDrafts, isObservationDraftList);
  const [blank, setBlank] = useState(() => newObservation());
  const [activeId, setActiveId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [undo, setUndo] = useState<{ items: ObservationDraft[]; id: string } | null>(null);
  const items = drafts.length ? drafts : [blank];
  const current = items.find(note => note.id === activeId) || items[0];
  const index = items.indexOf(current);
  const notes = items.filter(note => note.observation.trim());
  const lines = observationLines(current.observation);
  const issue = observationIssue(current, owners, today);
  const unassigned = notes.filter(note => !note.assigned_to).length;
  const hasNext = index < items.length - 1;
  const count = notes.length;
  useEffect(() => { onCount(count); }, [count, onCount]);

  const edit = (change: Partial<ObservationDraft>) => {
    setUndo(null);
    setError('');
    update(items.map(note => note.id === current.id ? { ...note, ...change } : note));
  };
  const focusNote = (id: string) => {
    setActiveId(id);
    setError('');
    requestAnimationFrame(() => {
      editor.current?.focus({ preventScroll: true });
      editor.current?.scrollIntoView({ block: 'nearest' });
    });
  };
  const next = () => {
    if (!current.observation.trim() || inFlight.current) return;
    if (hasNext) return focusNote(items[index + 1].id);
    const another = newObservation(current.category);
    setUndo(null);
    update([...notes, another]);
    focusNote(another.id);
  };
  const remove = (id: string) => {
    const rest = items.filter(note => note.id !== id);
    setUndo({ items, id });
    setError('');
    update(rest);
    if (!rest.length) setBlank(newObservation());
    if (current.id === id) setActiveId(rest[Math.min(index, rest.length - 1)]?.id || '');
  };
  const save = async () => {
    if (inFlight.current || !count) return;
    const invalid = notes.find(note => observationIssue(note, owners, today));
    if (invalid) { focusNote(invalid.id); return; }
    setError('');
    inFlight.current = true;
    setSaving(true);
    try {
      await onSave(notes);
      recovery.discard();
      setBlank(newObservation());
      setActiveId('');
      setUndo(null);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not confirm the save. Your notes are still here. Try again.');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };
  const footer = (
    <>
      {error && <p className="mb-2 text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
      {!recovery.available && <p className="mb-2 text-xs text-amber-700 dark:text-amber-300" role="alert">Device storage unavailable. Save before leaving this page.</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {undo ? <button type="button" disabled={saving} className={link + ' mr-auto min-h-10'} onClick={() => { update(undo.items); focusNote(undo.id); setUndo(null); }}>Undo</button>
          : <span className={muted + ' mr-auto hidden sm:block'}>{count ? (recovery.restored ? 'Draft restored on this device' : recovery.available ? 'Draft on this device' : '') : ''}</span>}
        {canManage && <button type="button" className="btn-secondary min-h-11 flex-1 !px-2 !text-sm disabled:opacity-50 sm:flex-none sm:!px-4" disabled={saving || !current.observation.trim()} onClick={next}>
          {hasNext ? <>Next note <ChevronRight className="size-4" /></> : <><Plus className="size-4" /> New note</>}
        </button>}
        <button type="button" className="btn-primary min-h-11 flex-1 !px-2 !text-sm disabled:opacity-50 sm:flex-none sm:!px-4" disabled={saving || count === 0} onClick={() => void save()}>
          {saving ? 'Saving…' : !canManage ? 'Save observation' : count > 1 ? 'Save ' + count + ' notes' : 'Save note'}
        </button>
      </div>
    </>
  );
  return (
    <Modal open={open} title={canManage ? 'Log observations' : 'Add observation'} size={canManage ? 'xl' : 'md'} mobileView="page"
      onClose={() => { if (!inFlight.current) onClose(); }} closeOnEscape={!saving} closeOnBackdrop={!saving}
      footer={footer} footerClassName="max-sm:!px-3" dialogClassName="md:[&_[data-modal-header]]:!py-3" bodyClassName="!px-4 !py-4 sm:!px-5 md:!py-3">
      <fieldset disabled={saving} className={canManage ? 'grid min-w-0 gap-5 md:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]' : 'min-w-0'}>
        <div className="min-w-0 space-y-3.5 md:space-y-2">
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <label htmlFor="service-note" className={fieldLabel}>{canManage ? 'Note ' + (index + 1) : 'Observation'}</label>
              {canManage && <span className={muted + ' hidden md:block'}>Ctrl / ⌘ + Enter for next note</span>}
              {canManage && count > 0 && <button type="button" className={link + ' md:hidden'} onClick={() => document.getElementById('observation-drafts')?.scrollIntoView({ block: 'start' })}>View drafts ({count})</button>}
            </div>
            <textarea ref={editor} id="service-note" rows={2} autoFocus value={current.observation}
              onChange={event => edit({ observation: event.target.value })}
              onKeyDown={event => {
                if (canManage && event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) { event.preventDefault(); next(); }
              }}
              placeholder={canManage ? 'What happened? Type a note or paste several lines.' : 'What went well or needs attention?'}
              className="input-field block min-h-24 w-full resize-y !text-base leading-relaxed sm:!text-sm md:min-h-[4.5rem]" />
            {canManage && lines.length > 1 && <button type="button" onClick={() => {
              setUndo({ items, id: current.id });
              update(items.flatMap(note => note.id === current.id ? splitObservation(note) : note));
              setError('');
            }} className={link + ' inline-flex min-h-10 items-center gap-1.5'}><ListOrdered className="size-4" /> Split into {lines.length} notes</button>}
            {issue && <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">{issue}</p>}
          </div>
          <div role="group" aria-label="Area">
            <p className={fieldLabel + ' mb-2'}>Area</p>
            <div className="grid grid-cols-3 gap-1.5">
              {POST_EVENT_CATEGORIES.map(({ value, label }) => {
                const Icon = icons[value];
                return <button key={value} type="button" aria-pressed={value === current.category} onClick={() => edit({ category: value })}
                  className={chip + ' ' + choice(current.category === value) + ' max-sm:flex-col max-sm:gap-1 max-sm:py-2 max-sm:!px-0.5 max-sm:text-[11px]'}>
                  <Icon className="size-4 shrink-0" />{label}
                </button>;
              })}
            </div>
          </div>
          {canManage && <div className="border-t border-gray-200 pt-1 dark:border-white/10">
            <ObservationOwner key={current.id} owners={owners} category={current.category} today={today} value={{ assigned_to: current.assigned_to, due_date: current.due_date }} onChange={edit} />
            {current.assigned_to && current.observation.trim() && !issue && unassigned > 0 && <button type="button" className={link + ' min-h-10 text-left'}
              onClick={() => { setUndo({ items, id: current.id }); update(assignRemaining(items, current)); }}>
              Apply owner and date to {unassigned} unassigned {unassigned === 1 ? 'note' : 'notes'}
            </button>}
          </div>}
        </div>
        {canManage && (
          <div id="observation-drafts" className="min-w-0 border-t border-gray-200 pt-3 dark:border-white/10 md:border-l md:border-t-0 md:pl-5 md:pt-0">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className={fieldLabel}>Drafts · {count}</h3>
              {unassigned > 0 && <span className={muted}>{unassigned} unassigned</span>}
            </div>
            <p className={muted + ' mb-3 leading-relaxed'}>{count ? 'Select a note to edit. Save to share with the team.' : 'Log one note at a time or paste a list. You can assign owners later.'}</p>
            {!count && <div className="rounded-xl bg-gray-50 p-3 text-sm dark:bg-white/[0.04]">
              <p className="font-semibold">Paste by area</p>
              <p className={muted + ' my-1.5 leading-relaxed'}>Start each line with its area, then split the list.</p>
              <p className="text-xs leading-6 text-gray-700 dark:text-white/80">Sound: Check the monitor cable<br />Lighting: Dim the stage lights</p>
            </div>}
            <div className="space-y-1.5 md:max-h-[43vh] md:overflow-y-auto md:overscroll-contain">
              {count > 0 && items.map((note, i) => {
                const owner = owners.find(o => o.id === note.assigned_to);
                const due = parseISO(note.due_date);
                return (
                  <div key={note.id} className={'flex items-center rounded-xl border ' + choice(current.id === note.id)}>
                    <button type="button" aria-current={current.id === note.id} className="min-w-0 flex-1 px-3 py-2 text-left" onClick={() => focusNote(note.id)}>
                      <span className="block text-xs font-bold">{i + 1} · {areaName(note.category)}</span>
                      <span className="my-0.5 line-clamp-2 break-words text-sm font-medium">{note.observation.trim() || 'New note'}</span>
                      <span className={muted + ' block truncate'}>{observationIssue(note, owners, today) ? 'Needs review' : owner && Number.isFinite(due.getTime()) ? owner.name + ' · ' + format(due, 'MMM d') : 'No owner'}</span>
                    </button>
                    {(items.length > 1 || note.observation || note.assigned_to) && <button type="button" className="grid size-10 shrink-0 place-items-center rounded-xl text-gray-500 hover:text-red-500 dark:text-white/60 dark:hover:text-red-300"
                      aria-label={'Remove note ' + (i + 1)} onClick={() => remove(note.id)}><Trash2 className="size-4" /></button>}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </fieldset>
    </Modal>
  );
}
