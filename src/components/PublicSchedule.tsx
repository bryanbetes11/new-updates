import { useEffect, useState } from 'react';
import { Check, ExternalLink, Globe2 } from 'lucide-react';
import { Modal } from './Modal';
import { useToast } from '../contexts/ToastContext';
import { manageWorshipSchedule } from '../lib/worshipApi';
import { scheduleChanges, serviceDetails, type WorshipChoice } from '../lib/worshipServices';
import type { Event } from '../types';

export function PublicSchedule({ onClose, events }: { onClose: () => void; events: Event[] }) {
  const { toast } = useToast();
  const [options, setOptions] = useState<WorshipChoice[]>([]);
  const [selected, setSelected] = useState(new Set<string>());
  const [kind, setKind] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void manageWorshipSchedule().then(rows => {
      if (!current) return;
      setOptions(rows);
      setSelected(new Set(rows.filter(row => row.public_id).map(row => row.event_id)));
      setKind('');
    }).catch(err => {
      if (current) setError(err.message);
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [reload]);

  const changes = scheduleChanges(options, selected);
  const shown = options.filter(row => !kind || row.label === kind);
  const all = shown.length > 0 && shown.every(row => selected.has(row.event_id));

  function choose(rows: WorshipChoice[], visible: boolean) {
    setSelected(prev => {
      const next = new Set(prev);
      for (const row of rows) {
        if (visible) next.add(row.event_id);
        else next.delete(row.event_id);
      }
      return next;
    });
  }

  async function save() {
    if (saving || !changes.length) return;
    setSaving(true);
    try {
      await manageWorshipSchedule(changes);
      toast('success', 'Welcome page schedule updated.');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open title="Public schedule" size="lg" mobileView="page" headerIcon={<Globe2 size={17} />}
      onClose={() => { if (!saving) onClose(); }} closeOnBackdrop={!changes.length}
      footer={<>
        {error && <div role="alert" className="mb-3 text-sm text-amber-900 dark:text-amber-200">
          {error} <button type="button" className="font-bold underline" onClick={() => setReload(n => n + 1)}>Reload dates</button>
        </div>}
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="text-xs font-medium text-slate-600 dark:text-white/70" aria-live="polite">
            {loading ? 'Loading…' : changes.length ? changes.length + (changes.length === 1 ? ' change' : ' changes') : selected.size + ' public'}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" className="min-h-10 px-2 font-semibold" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="button" className="min-h-10 rounded-xl bg-emerald-700 px-4 font-semibold text-white disabled:opacity-50 dark:bg-emerald-400 dark:text-black"
              disabled={!changes.length || loading || saving || Boolean(error)} onClick={() => void save()}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      </>}>
      <div className="text-sm text-slate-900 dark:text-white">
        <div className="mb-4 flex items-center gap-3 rounded-xl bg-emerald-50 p-3 dark:bg-emerald-400/10">
          <img className="size-12 rounded-lg object-cover" src="/worship/congregation-small.webp" alt="" />
          <div className="min-w-0 flex-1">
            <p className="font-bold">MCJC Worship</p>
            <p className="text-xs text-slate-600 dark:text-white/65">{selected.size} of {options.length} selected</p>
          </div>
          <a className="inline-flex min-h-10 items-center gap-1.5 px-1 font-bold text-emerald-800 dark:text-emerald-300"
            href="/landing#services" target="_blank" rel="noopener noreferrer">View page <ExternalLink size={14} /></a>
        </div>
        <p className="text-[13px] leading-5 text-slate-600 dark:text-white/75">
          Choose what visitors see. Only the labels below, dates and times are public. Changes to event times carry over automatically.
        </p>
        {loading ? <p className="py-6" role="status">Loading events…</p> : options.length ? (
          <fieldset disabled={saving || Boolean(error)} className="min-w-0">
            <legend className="sr-only">Events on the welcome page</legend>
            <div className="my-3 flex items-center justify-between gap-2">
              <select aria-label="Filter by gathering" value={kind} onChange={event => setKind(event.target.value)}
                className="min-h-10 min-w-0 max-w-[65%] rounded-lg border border-slate-300 bg-white px-2 text-[13px] font-semibold dark:border-white/20 dark:bg-[#202223]">
                <option value="">All gatherings</option>
                {[...new Set(options.map(row => row.label))].map(label => <option key={label}>{label}</option>)}
              </select>
              <button type="button" className="min-h-10 text-xs font-bold text-emerald-800 dark:text-emerald-300" onClick={() => choose(shown, !all)}>
                {all ? 'Deselect all' : 'Select all'} ({shown.length})
              </button>
            </div>
            <div className="divide-y divide-slate-200 border-y border-slate-200 dark:divide-white/10 dark:border-white/10">
              {shown.map(row => {
                const { date, time } = serviceDetails(row);
                const checked = selected.has(row.event_id);
                const year = row.day.slice(0, 4);
                const privateTitle = row.label === 'Special gathering' && events.find(event => event.id === row.event_id)?.title;
                return (
                  <label key={row.event_id} className="flex cursor-pointer items-center gap-3 py-3">
                    <input className="peer sr-only" type="checkbox" checked={checked} onChange={() => choose([row], !checked)}
                      aria-label={row.label + ', ' + date + ', ' + year + ', ' + time} />
                    <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-md border border-slate-400 peer-checked:border-emerald-700 peer-checked:bg-emerald-700 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500 peer-focus-visible:ring-offset-2 dark:peer-checked:bg-emerald-600">
                      {checked && <Check size={14} className="text-white" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{row.label}</span>
                      <span className="block text-[12px] text-slate-600 dark:text-white/65">{date}, {year} · {time}</span>
                      {privateTitle && <span className="block break-words text-xs text-slate-500 dark:text-white/55">Team only · {privateTitle}</span>}
                    </span>
                    <span className={'text-[11px] font-bold ' + (checked ? 'text-emerald-800 dark:text-emerald-300' : 'text-slate-500 dark:text-white/55')}>
                      {checked === Boolean(row.public_id) ? checked ? 'Public' : 'Private' : checked ? 'Will show' : 'Will hide'}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : !error && <p className="py-5 font-semibold">No upcoming gatherings to share.</p>}
        <p className="mt-4 text-xs leading-5 text-slate-500 dark:text-white/60">New events start private. Rehearsals, revamp sessions and internal meetings stay off the welcome page.</p>
      </div>
    </Modal>
  );
}
