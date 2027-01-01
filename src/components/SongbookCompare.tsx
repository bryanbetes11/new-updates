import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2 } from 'lucide-react';
import { compareCharts, validGroupSong, type SongbookList } from '../lib/songbookMatch';
import { prepareGroupCharts } from '../lib/chartLibrary';
import type { ChartSong } from '../lib/chartImport';

type Props = {
  songs: ChartSong[];
  onReview: (review: Awaited<ReturnType<typeof prepareGroupCharts>>) => void;
  onUpload: () => void;
  busy?: boolean;
  onSync?: (review: Awaited<ReturnType<typeof prepareGroupCharts>>) => Promise<void>;
};

export function SongbookCompare({ songs, onReview, onUpload, onSync, busy }: Props) {
  const pending = useRef<SongbookList['songs']>([]);
  const [summary, setSummary] = useState('');
  const [token] = useState(() => crypto.randomUUID());
  const [list, setList] = useState<SongbookList>();
  const [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState('');
  const installed = document.documentElement.dataset.sbpBridge === '1';
  const comparison = useMemo(() => compareCharts(songs, list?.songs || []), [list, songs]);
  const candidates = useMemo(() => (list?.songs || []).flatMap((song, i) => {
    const row = comparison.rows[i];
    return row.targets.length ? [{ song, ...row }] : [];
  }), [list, comparison]);
  const ready = candidates.filter(row => row.suggested);
  const selection = useMemo(() => candidates.filter(({ song }) => selected.includes(song.id)).map(row => row.song), [candidates, selected]);
  const filter = (song: { title: string; artist?: string | null }) =>
    (song.title + ' ' + (song.artist || '')).toLowerCase().includes(query.trim().toLowerCase());

  useLayoutEffect(() => {
    let active = true;
    const receive = async (event: Event) => {
      if (!(event.target instanceof HTMLButtonElement) || event.target.dataset.sbpToken !== token) return;
      try {
        const message = JSON.parse((event as CustomEvent<string>).detail);
        setError('');
        if (message.type === 'busy') {
          setStatus(message.label || 'Reading SongbookPro Groups…');
          return;
        }
        if (message.type === 'list' || message.type === 'sync-list') {
          if (typeof message.group !== 'string' || !Array.isArray(message.songs) ||
              !message.songs.every(validGroupSong)) throw new Error('Check the SongbookPro library and try again.');
          setList(message);
          setSelected([]);
          setQuery('');
          setShowAll(false);
          setSummary('');
          pending.current = [];
          if (message.type === 'sync-list') {
            if (!onSync || message.group !== 'MCJC Worship' || event.target.dataset.sbpAction !== 'sync') {
              throw new Error('Check the team and refresh Songs before syncing.');
            }
            const sources: SongbookList['songs'] = message.songs;
            const { rows } = compareCharts(songs, sources);
            const exact = sources.filter((_, i) => rows[i].suggested).slice(0, 20);
            pending.current = exact;
            event.target.dataset.sbpIds = JSON.stringify(exact.map(song => song.id));
            if (exact.length) return;
            setSummary('No new exact matches. Existing charts are unchanged. Review possible versions below.');
          }
        } else if (message.type === 'sync-charts') {
          if (!onSync || !pending.current.length || event.target.dataset.sbpAction !== 'sync') return;
          const matches = pending.current;
          pending.current = [];
          setStatus('Checking charts…');
          const result = await prepareGroupCharts(matches, message.charts, message.failed);
          if (!result.items.length) throw new Error(result.rejected[0] || 'No readable charts found.');
          if (active) {
            setStatus('');
            void onSync(result);
          }
        } else if (message.type === 'charts') {
          setStatus('Checking charts…');
          const review = await prepareGroupCharts(selection, message.charts, message.failed);
          if (active) onReview(review);
        } else if (message.type === 'error') throw new Error(message.message);
        if (active) setStatus('');
      } catch (e) {
        if (active) {
          setError(e instanceof Error ? e.message : 'Could not compare charts.');
          setStatus('');
        }
      }
    };
    document.addEventListener('ss-songbook', receive);
    return () => { active = false; document.removeEventListener('ss-songbook', receive); };
  }, [token, selection, onReview, songs, onSync]);

  useEffect(() => {
    if (!status) return;
    const id = window.setTimeout(() => {
      setError('SongbookPro stopped responding. Reopen Chart Library or upload an export.');
      setStatus('');
    }, 90000);
    return () => window.clearTimeout(id);
  }, [status]);

  return <fieldset disabled={busy} className="min-w-0 space-y-4">
    <div className="rounded-2xl bg-emerald-50 p-4 dark:bg-emerald-500/10">
      <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200">
        <BookOpen className="size-5" /><h3 className="font-bold">{comparison.missing.length} songs need charts</h3>
      </div>
      <p className="my-2 text-sm leading-6">{list
        ? list.group + ' · ' + list.songs.length + ' songs compared. Check the artist and version before importing.'
        : installed ? 'Compare with your signed-in SongbookPro Groups library. Only selected charts will open for review.'
          : 'Use the ServeSync extension in Chrome or Brave with SongbookPro Groups signed in. For the desktop app, upload a shared .sbp file. Exact matches are selected for review.'}</p>
      <div className="flex flex-wrap gap-2">
        {installed && onSync && document.documentElement.dataset.sbpSync === '1' &&
          <button type="button" className="btn-primary" disabled={!!status || busy} data-sbp-token={token}
            data-sbp-action="sync">Sync Missing Charts</button>}
        {installed && <button type="button" className="btn-primary" disabled={!!status} data-sbp-token={token}
          data-sbp-action="list">{list ? 'Compare Again' : 'Scan Saved Songs'}</button>}
        <button type="button" className="btn-secondary" disabled={!!status} onClick={onUpload}>Upload SongbookPro File</button>
      </div>
    </div>
    {onSync && document.documentElement.dataset.sbpSync === '1' &&
      <p className="text-xs text-gray-500 dark:text-gray-400">Sync fills up to 20 missing charts from MCJC Worship immediately. Choose Scan Saved Songs to review first.</p>}
    {summary && !status && <p role="status" className="text-sm font-semibold">{summary}</p>}
    {status && <p role="status" className="text-sm font-semibold">{status}</p>}
    {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
    {list && <div className="flex flex-wrap gap-4 text-sm font-semibold">
      <button type="button" disabled={!!status} aria-pressed={!showAll} className={!showAll ? 'border-b-2 border-emerald-600 pb-1' : ''} onClick={() => setShowAll(false)}>
        Possible Versions · {candidates.length}</button>
      <button type="button" disabled={!!status} aria-pressed={showAll} className={showAll ? 'border-b-2 border-emerald-600 pb-1' : ''} onClick={() => setShowAll(true)}>
        No Title Match · {comparison.unmatched.length}</button>
    </div>}
    <input type="search" value={query} onChange={e => setQuery(e.target.value)} aria-label="Filter missing charts"
      placeholder="Filter by title or artist" className="input-field" />
    {!list || showAll ? <div className="max-h-[38dvh] divide-y overflow-y-auto dark:divide-white/10">
      {comparison.unmatched.filter(filter).map(song => <div key={song.id} className="flex items-center gap-3 px-1 py-2.5 text-sm">
        <div className="min-w-0 flex-1"><strong className="block truncate">{song.title}</strong>
          <span className="text-xs text-gray-500 dark:text-gray-400">{song.artist || 'Artist not listed'}</span></div>
        <span className="text-xs">{song.song_key}</span>
      </div>)}
      {!comparison.unmatched.some(filter) && <p className="py-3 text-sm">No songs to show.</p>}
    </div> : <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
        <button type="button" className="text-emerald-700 dark:text-emerald-300" disabled={!!status || !ready.length}
          onClick={() => setSelected(ready.filter(row => filter(row.song)).slice(0, 20).map(row => row.song.id))}>
          Select Exact Matches ({ready.filter(row => filter(row.song)).length})</button>
        <button type="button" disabled={!!status} onClick={() => setSelected([])}>Clear Selection</button>
      </div>
      <div className="max-h-[34dvh] divide-y overflow-y-auto dark:divide-white/10">
        {candidates.filter(row => filter(row.song)).map(({ song, targets, suggested }) => {
          const checked = selected.includes(song.id);
          return <label key={song.id} className="flex cursor-pointer items-center gap-3 px-1 py-3">
            <input type="checkbox" className="size-5 shrink-0 accent-emerald-600" checked={checked}
              disabled={!!status || (!checked && selected.length >= 20)}
              onChange={() => setSelected(checked ? selected.filter(id => id !== song.id) : [...selected, song.id])} />
            <span className="min-w-0 flex-1">
              <strong className="block text-sm">{song.title} {song.key && ' · ' + song.key}</strong>
              <span className="block text-xs text-gray-500 dark:text-gray-400">{song.artist || 'Artist not listed'}</span>
              {!suggested && <span className="block text-xs text-amber-800 dark:text-amber-300">Check version · ServeSync has {targets.map(t => t.artist || 'no artist').join(', ')}</span>}
            </span>
            {suggested && <CheckCircle2 className="size-5 text-emerald-600" aria-label="Title and artist match" />}
          </label>;
        })}
        {!candidates.some(row => filter(row.song)) && <p className="py-3 text-sm">No matches here. Try a shorter search or check No Title Match.</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-gray-500 dark:text-gray-400">Up to 20 versions at a time</p>
        <button type="button" className="btn-primary disabled:opacity-50" disabled={!!status || !selection.length}
          data-sbp-token={token} data-sbp-action="read" data-sbp-ids={JSON.stringify(selection.map(song => song.id))}>
          Review Selected ({selection.length}) <ArrowRight className="size-4" /></button>
      </div>
    </>}
  </fieldset>;
}
