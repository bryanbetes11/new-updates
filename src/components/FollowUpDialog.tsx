import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useToast } from '../contexts/ToastContext';
import { followUpChanges, POST_EVENT_CATEGORIES, type FollowUpForm, type OwnerOption } from '../lib/observationLog';
import { OBSERVATION_FIELDS } from '../lib/saveObservations';
import { supabase } from '../lib/supabase';
import type { PostEventObservation } from '../types';
import { Modal } from './Modal';
import { ObservationOwner } from './ObservationLog';

interface Props {
  note: PostEventObservation;
  service?: string;
  owners: OwnerOption[];
  today: string;
  unassigned: number;
  onClose: () => void;
  onSaved: (updated: PostEventObservation, next: boolean) => void;
}

// Mount with the observation ID as key, so the next item starts with its own choices.
export function FollowUpDialog({ note, service, owners, today, unassigned, onClose, onSaved }: Props) {
  const { toast } = useToast();
  const [form, setForm] = useState<FollowUpForm>({
    category: note.category, assigned_to: note.assigned_to || '', due_date: note.due_date || '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const patch = followUpChanges(note, form);
  const disabled = saving || !Object.keys(patch).length || Boolean(form.assigned_to) !== Boolean(form.due_date);
  const more = !note.assigned_to && note.status !== 'resolved' && unassigned > 1;
  const canContinue = more && !!form.assigned_to;
  const action = canContinue ? 'Save & next'
    : patch.assigned_to === null ? 'Clear assignment'
    : patch.category && patch.assigned_to === undefined ? 'Save area'
    : 'Save follow-up';

  async function save(next: boolean) {
    if (pending.current || disabled) return;
    if (patch.due_date && patch.due_date < today) return setError('Choose a due date of today or later.');
    if (patch.assigned_to && !owners.some(owner => owner.id === patch.assigned_to)) return setError('Choose a current team member.');
    setError('');
    pending.current = true;
    setSaving(true);
    try {
      // Another leader may already have handled this item in a different view.
      const { data, error } = await supabase.from('post_event_observations')
        .update(patch).eq('id', note.id).eq('org_id', note.org_id).eq('event_id', note.event_id)
        .eq('updated_at', note.updated_at).select(OBSERVATION_FIELDS).maybeSingle();
      if (!active.current) return;
      if (error) throw error;
      if (!data) return setError('This observation changed or is unavailable. Close and refresh before editing it.');
      if (!next) toast('success', patch.assigned_to === undefined ? 'Area updated' : patch.assigned_to ? 'Follow-up assigned' : 'Follow-up assignment cleared');
      onSaved(data, next);
    } catch {
      if (active.current) setError('Could not save the follow-up. Check your connection and try again.');
    } finally {
      pending.current = false;
      if (active.current) setSaving(false);
    }
  }

  return (
    <Modal open onClose={() => { if (!pending.current) onClose(); }}
      title={note.assigned_to ? 'Edit follow-up' : 'Assign follow-up'}
      closeOnBackdrop={!saving} closeOnEscape={!saving}
      footer={(
        <>
          {error && <p role="alert" className="mb-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {canContinue ? (
              <button type="button" onClick={() => void save(false)} disabled={disabled} className="btn-secondary flex-1 !px-3 disabled:opacity-60">Save</button>
            ) : (
              <button type="button" onClick={onClose} disabled={saving} className="btn-secondary !px-3 disabled:opacity-60">Cancel</button>
            )}
            <button type="button" onClick={() => void save(canContinue)} disabled={disabled} className="btn-primary flex-1 !px-3 disabled:opacity-60">
              {saving ? 'Saving…' : action}
            </button>
          </div>
        </>
      )}>
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        <div className="rounded-xl bg-gray-100 p-3 dark:bg-white/5">
          {service && <p className="mb-2 text-sm font-bold">{service}</p>}
          <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
            <label className="flex items-center gap-1.5 text-xs font-medium text-gray-600 dark:text-white/70">
              Area
              <span className="relative">
                <select
                  className="min-h-10 appearance-none rounded-xl border border-gray-200 bg-white pl-2 pr-7 text-sm font-semibold text-brand-700 dark:border-white/10 dark:bg-gray-900 dark:text-brand-300"
                  value={form.category}
                  onChange={event => setForm({ ...form, category: event.target.value as FollowUpForm['category'] })}
                >
                  {POST_EVENT_CATEGORIES.map(area => <option key={area.value} value={area.value}>{area.label}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2" />
              </span>
            </label>
            {more && <span className="text-xs font-medium text-gray-500 dark:text-white/60">{unassigned} unassigned</span>}
          </div>
          <p className="max-h-28 overflow-y-auto whitespace-pre-wrap break-words text-sm">{note.observation}</p>
        </div>
        <ObservationOwner category={form.category} owners={owners} today={today} value={form}
          onChange={value => { setError(''); setForm(current => ({ ...current, ...value })); }} />
      </fieldset>
    </Modal>
  );
}
