import { useCallback, useMemo, useRef, useState } from 'react';
import { BookOpen, CheckCircle2, ChevronRight, Plus, Music2, Search, Trash2, Upload } from 'lucide-react';
import { useChartLibrary } from '../hooks/useChartLibrary';
import { hasSongChart, withChartKey, type ChartSong } from '../lib/chartImport';
import { libraryInput, pageSize, prepareLibraryUpload, type LibraryInput, type LibraryRow } from '../lib/chartLibrary';
import { addLibraryCharts, getLibraryChart, localChartPreview, removeLibraryChart } from '../lib/chartLibraryApi';
import { matchesSongSearch } from '../lib/songPicker';
import { Modal } from './Modal';
import { SongChartViewer } from './SongChartViewer';
import { SongbookCompare } from './SongbookCompare';
import { compareCharts } from '../lib/songbookMatch';

type Review = Awaited<ReturnType<typeof prepareLibraryUpload>>;
type Preview = { chart: LibraryInput; uploadId?: string };
const muted = 'text-xs leading-5 text-gray-500 dark:text-gray-400';

function ChartLabel({ chart }: { chart: Pick<ChartSong, 'title' | 'artist' | 'song_key'> }) {
  return <>
    <span className="min-w-0 flex-1 text-left">
      <strong className="block truncate text-sm">{chart.title}</strong>
      <span className={'block truncate ' + muted}>{chart.artist || 'Artist not listed'}</span>
    </span>
    {chart.song_key && <span className="shrink-0 rounded-md bg-gray-100 px-2 py-1 text-xs font-bold dark:bg-white/10">{chart.song_key}</span>}
  </>;
}

export function ChartLibrary({ songs, canManage, onClose, startCompare = false, onAttach, fresh }: {
  fresh: boolean;
  songs: ChartSong[]; canManage: boolean; onClose: () => void; startCompare?: boolean;
  onAttach: (song: ChartSong, item: LibraryInput) => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [inSongs, setInSongs] = useState(false);
  const [review, setReview] = useState<Review>();
  const [comparing, setComparing] = useState(startCompare && canManage);
  const [attach, setAttach] = useState(false);
  const comparison = useMemo(() => compareCharts(songs, review?.items || []), [songs, review]);
  const startReview = useCallback((selection: Review) => {
    setAttach(false);
    setExcluded(new Set());
    setReview(selection);
  }, []);
  const [manual, setManual] = useState(false);
  const [draft, setDraft] = useState({ title: '', artist: '', text: '', key: '' });
  const [excluded, setExcluded] = useState(new Set<number>());
  const [preview, setPreview] = useState<Preview>();
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const library = useChartLibrary(query, true, inSongs ? 0 : page);
  const existing = songs.filter(song => hasSongChart(song) && song.chordpro_text && matchesSongSearch(song, query));
  const total = inSongs ? existing.length : library.total;
  const chosen = review?.items.filter((_, i) => !excluded.has(i)) || [];
  const fillable = comparison.rows.flatMap((row, i) => row.suggested && review && !excluded.has(i)
    ? [{ song: row.targets[0], item: review.items[i] }] : []);
  const canSave = canManage && !!library.scope && !busy;
  const run = async (label: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(label);
    setError('');
    setNotice('');
    try { await task(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Please try again.'); }
    finally { setBusy(''); }
  };
  const back = () => {
    if (busy) return;
    setError('');
    if (removing) setRemoving(false);
    else if (preview) setPreview(undefined);
    else if (review) setReview(undefined);
    else if (manual) setManual(false);
    else setComparing(false);
  };
  const done = (message: string) => {
    setNotice(message);
    setRemoving(false);
    setPreview(undefined);
    setManual(false);
    setComparing(false);
    setAttach(false);
    setDraft({ title: '', artist: '', text: '', key: '' });
    setReview(undefined);
    setQuery('');
    setPage(0);
    setInSongs(false);
    library.refresh();
  };
  const checkFiles = (files: File[]) => run('Reading charts…', async () => {
    const selection = await prepareLibraryUpload(files);
    if (!selection.items.length && !selection.rejected.length) throw new Error('No text charts found. Export songs as .sbp or ChordPro files.');
    startReview(selection);
    if (comparing) {
      const { rows } = compareCharts(songs, selection.items);
      setExcluded(new Set(rows.flatMap((row, i) => row.suggested ? [] : [i])));
    }
  });
  const save = (sync?: Review) => run('Saving charts…', async () => {
    if (!canSave || !library.scope) return;
    const selected = sync?.items ?? chosen;
    const targets = sync ? compareCharts(songs, selected).rows.flatMap((row, i) =>
      row.suggested ? [{ song: row.targets[0], item: selected[i] }] : []) : fillable;
    if (sync && (!fresh || localChartPreview || targets.length !== selected.length)) {
      throw new Error('The library changed. Compare again before syncing.');
    }
    const count = await addLibraryCharts(library.scope, selected);
    const skipped = selected.length - count + (review?.duplicates || 0);
    let report = count + (count === 1 ? ' chart added.' : ' charts added.') + (skipped ? ' ' + skipped + (skipped === 1 ? ' duplicate skipped.' : ' duplicates skipped.') : '');
    if ((sync || attach) && !localChartPreview) {
      const failed: string[] = [];
      for (const { song, item } of targets) {
        try { await onAttach(song, item); }
        catch { failed.push(song.title); }
      }
      report += ' Filled ' + (targets.length - failed.length) + ' missing charts.';
      if (sync?.rejected.length) report += ' ' + sync.rejected.length + ' unreadable charts skipped.';
      if (sync && targets.length === 20) report += ' Run sync again to check for more matches.';
      if (failed.length) report += ' Check these songs in Songs before retrying — ' + failed.join(', ');
    }
    done(report);
  });
  const open = (row: LibraryRow) => run('Opening chart…', async () => {
    if (library.scope) setPreview({ chart: await getLibraryChart(library.scope, row.id), uploadId: row.id });
  });
  const remove = () => run('Removing chart…', async () => {
    if (!canSave || !library.scope || !preview?.uploadId) return;
    await removeLibraryChart(library.scope, preview.uploadId);
    done('Upload removed. Saved songs and setlists are unchanged.');
  });
  const title = preview ? 'Chart Preview' : review ? 'Review Charts' : manual ? 'New Chart' : comparing ? 'Compare SongbookPro' : 'Chart Library';
  const nested = !!(preview || review || manual || comparing);
  const rowClass = 'flex w-full items-center gap-3 px-3 py-2.5 hover:bg-emerald-50 dark:hover:bg-emerald-500/10';
  return <Modal open title={title} onClose={() => { if (!busy) onClose(); }} onBack={nested ? back : undefined}
    headerIcon={!nested && <BookOpen className="size-5 text-emerald-600" />} size="xl" mobileView="page"
    closeOnBackdrop={!busy && !nested}
    footer={(preview || review || manual) && <div className="flex flex-wrap items-center justify-end gap-2">
      {preview?.uploadId && canManage && !removing && <button type="button" disabled={!!busy} className="mr-auto inline-flex min-h-11 items-center gap-1 text-sm text-red-600 dark:text-red-300"
        onClick={() => setRemoving(true)}><Trash2 className="size-4" /> Remove Upload</button>}
      <button type="button" className="btn-secondary" onClick={back} disabled={!!busy}>{removing || !preview ? 'Cancel' : 'Back'}</button>
      {removing ? <button type="button" className="rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white" onClick={remove} disabled={!canSave}>Remove</button>
        : !preview && review ? <button type="button" className="btn-primary disabled:opacity-50" disabled={!canSave || !chosen.length} onClick={() => save()}>
          {busy || (attach && fillable.length ? 'Add & Fill ' + fillable.length + ' Missing' : 'Add ' + chosen.length + (chosen.length === 1 ? ' Chart' : ' Charts'))}</button>
        : !preview && manual && <button type="button" className="btn-primary" disabled={!canSave || !draft.title.trim() || !draft.text.trim()}
          onClick={() => run('Checking chart…', async () => {
            const item = await libraryInput(draft.text, '', { title: draft.title, artist: draft.artist });
            if (draft.key.trim()) {
              const keyed = withChartKey({ text: item.chordpro_text, key: draft.key });
              item.song_key = keyed.key;
              item.chordpro_text = keyed.text;
            }
            startReview({ items: [item], skipped: 0, rejected: [], duplicates: 0 });
          })}>Review Chart</button>}
    </div>}>
    <div className="space-y-4">
      {canManage && <input ref={file} type="file" className="hidden" multiple accept=".sbp,.cho,.chopro,.chordpro,.crd,.txt" onChange={e => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (files.length) void checkFiles(files);
      }} />}
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-300">{error}</p>}
      {busy && <p role="status" className={muted}>{busy}</p>}
      {preview ? <>
        <div className="flex items-center gap-3"><ChartLabel chart={preview.chart} /></div>
        {removing && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          Remove this version from the Chart Library? Songs and setlists that already use a copy will keep it.</p>}
        <div className="h-[55dvh] min-h-64 overflow-hidden rounded-xl border border-gray-200 dark:border-white/10">
          <SongChartViewer title={preview.chart.title} artist={preview.chart.artist} songKey={preview.chart.song_key}
            chordproText={preview.chart.chordpro_text} hideTitleHeader editable={false} fullBleed />
        </div>
      </> : review ? <>
        <div>
          <h3 className="font-bold">{chosen.length} of {review.items.length} selected</h3>
          <p className={muted}>{localChartPreview ? 'Saved in this browser for your account only.' : 'Everyone in your organization can search these charts.'} Exact duplicates are skipped. Existing charts are never replaced.</p>
          {!localChartPreview && !!fillable.length && <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" disabled={!!busy} className="size-5 accent-emerald-600" checked={attach} onChange={e => setAttach(e.target.checked)} />
            Also fill {fillable.length} missing team charts in Songs and Live Mode (unique title and artist matches only).
          </label>}
          {!!review.duplicates && <p className={muted}>{review.duplicates} duplicate charts in this selection.</p>}
          {!!review.skipped && <p className={muted}>{review.skipped} deleted, empty or non-text songs skipped.</p>}
          {!!review.rejected.length && <details className="mt-2 break-words text-sm text-amber-800 dark:text-amber-300">
            <summary>{review.rejected.length} charts could not be read</summary>
            {review.rejected.map((reason, i) => <p key={i}>{reason}</p>)}
          </details>}
        </div>
        {!!review.items.length && <div>
          {!manual && <button type="button" className="mb-2 mr-4 text-sm font-bold text-emerald-700 disabled:opacity-50 dark:text-emerald-300"
            disabled={!!busy || !comparison.rows.some(row => row.suggested)}
            onClick={() => setExcluded(new Set(comparison.rows.flatMap((row, i) => row.suggested ? [] : [i])))}>
            Select Missing Matches ({comparison.rows.filter(row => row.suggested).length})</button>}
          <button type="button" className="mb-2 text-sm font-bold text-emerald-700 dark:text-emerald-300" disabled={!!busy}
            onClick={() => setExcluded(excluded.size ? new Set() : new Set(review.items.map((_, i) => i)))}>
            {excluded.size ? 'Select All' : 'Clear Selection'}</button>
          <div className="max-h-[44dvh] divide-y overflow-y-auto rounded-xl border dark:divide-white/10 dark:border-white/10">
            {review.items.map((item, i) => <div key={i} className="flex items-center pl-3">
              <input type="checkbox" aria-label={'Include ' + item.title} className="size-5 shrink-0 accent-emerald-600" disabled={!!busy}
                checked={!excluded.has(i)} onChange={() => {
                  const next = new Set(excluded);
                  if (next.has(i)) next.delete(i); else next.add(i);
                  setExcluded(next);
                }} />
              <button type="button" className={rowClass + ' min-w-0'} disabled={!!busy} onClick={() => setPreview({ chart: item })}>
                <ChartLabel chart={item} />
                <span className="max-w-24 text-right text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  {comparison.rows[i].suggested ? 'Missing chart' : comparison.rows[i].targets.length ? 'Check version' : comparison.rows[i].alreadySaved ? 'Has chart' : 'New song'}
                  <span className="block underline">Preview</span>
                </span>
              </button>
            </div>)}
          </div>
        </div>}
      </> : manual ? <>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_8rem]">
          <label className="text-sm font-semibold">Title<input className="input-field mt-1" maxLength={300} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
          <label className="text-sm font-semibold">Artist<input className="input-field mt-1" maxLength={300} value={draft.artist} onChange={e => setDraft({ ...draft, artist: e.target.value })} /></label>
          <label className="text-sm font-semibold">Source Key<input className="input-field mt-1" maxLength={3} placeholder="Auto-detect" value={draft.key}
            onChange={e => setDraft({ ...draft, key: e.target.value.replace(/^[a-g]/, c => c.toUpperCase()) })} /></label>
        </div>
        <label className="block text-sm font-semibold">Chord Chart<textarea className="input-field mt-1 min-h-52 font-mono text-sm" value={draft.text}
          placeholder="Paste ChordPro or chords above lyrics" spellCheck={false} onChange={e => setDraft({ ...draft, text: e.target.value })} /></label>
      </> : comparing && canManage ? <SongbookCompare songs={songs} onReview={startReview} onUpload={() => file.current?.click()}
        busy={!!busy} onSync={!localChartPreview && fresh && library.scope?.orgId === 'b91a4002-0c6a-4a37-ab4d-769500e0d7d8' ? save : undefined} /> : <>
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-emerald-50 p-4 dark:bg-emerald-500/10">
          <div className="min-w-48 flex-1">
            <h3 className="font-bold text-emerald-950 dark:text-emerald-100">{localChartPreview ? 'Local Preview' : 'Team Charts'}</h3>
            <p className="mt-1 text-xs leading-5 text-emerald-900 dark:text-emerald-200">{localChartPreview ? 'Uploads stay in this browser for your account. ' : ''}
              Find these charts in Add Chart and when building a setlist.</p>
          </div>
          {canManage && <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" disabled={!canSave} onClick={() => { setNotice(''); setError(''); setManual(true); }}>
              <Plus className="size-4" /> New Chart</button>
            <button type="button" className="btn-primary" disabled={!canSave} onClick={() => file.current?.click()}>
              <Upload className="size-4" /> Upload Files</button>
          </div>}
        </div>
        {canManage && <button type="button" className="flex w-full items-center gap-3 rounded-xl border border-gray-200 px-3 py-3 text-left text-sm transition hover:border-emerald-600 dark:border-white/15"
          disabled={!!busy} onClick={() => { setNotice(''); setError(''); setComparing(true); }}>
          <BookOpen className="size-5 text-emerald-600" /><strong className="flex-1">Compare SongbookPro</strong>
          <span className={muted}>{comparison.missing.length} missing charts</span><ChevronRight className="size-4" />
        </button>}
        {notice && <p role="status" className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="size-4" />{notice}</p>}
        <label className="relative block">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
          <input type="search" className="input-field !pl-10" aria-label="Search Chart Library" placeholder="Search by title or artist" maxLength={150}
            value={query} onChange={e => { setPage(0); setQuery(e.target.value); }} />
        </label>
        <div className="flex gap-5 border-b dark:border-white/10">
          {[false, true].map(saved => <button type="button" key={String(saved)} aria-pressed={saved === inSongs}
            onClick={() => { setPage(0); setInSongs(saved); setError(''); }} className={'border-b-2 px-1 pb-2 text-sm font-bold ' + (saved === inSongs
              ? 'border-emerald-600 text-emerald-700 dark:text-emerald-300' : 'border-transparent text-gray-500 dark:text-gray-400')}>
            {saved ? 'In Songs · ' + existing.length : 'Uploads' + (library.loading || library.error ? '' : ' · ' + library.total)}
          </button>)}
        </div>
        {!inSongs && library.error ? <p role="alert">{library.error} <button className="underline" onClick={library.refresh}>Retry</button></p>
          : !inSongs && library.loading ? <p className={muted} role="status">Loading charts…</p>
          : !total ? <div className="mx-auto max-w-sm py-7 text-center">
            <Music2 className="mx-auto mb-3 size-7 text-emerald-600" />
            <strong>{query || inSongs ? 'No matching charts' : 'No uploads yet'}</strong>
            <p className={'mt-1 ' + muted}>{query || inSongs ? 'Try a different title or artist.' : canManage
              ? 'Export songs or a set from SongbookPro as an .sbp file. Choose Upload Files to review them here. ChordPro and text files work too.'
              : 'An admin can add charts here. Browse In Songs for charts already saved by the team.'}</p>
          </div> : <div className="max-h-[40dvh] divide-y overflow-y-auto dark:divide-white/10" key={JSON.stringify([inSongs, page, query])}>
            {inSongs ? existing.slice(page * pageSize, (page + 1) * pageSize).map(song =>
              <button type="button" className={rowClass} key={song.id} onClick={() => setPreview({ chart: { ...song, chordpro_text: song.chordpro_text! } })}>
                <ChartLabel chart={song} /><ChevronRight className="size-4" /></button>)
              : library.items.map(row => <button type="button" key={row.id} className={rowClass} disabled={!!busy} onClick={() => open(row)}>
                <ChartLabel chart={row} /><span className={muted}>{new Date(row.created_at).toLocaleDateString()}</span><ChevronRight className="size-4" />
              </button>)}
          </div>}
        {(page > 0 || total > pageSize) && <div className="flex items-center justify-between text-sm">
          <button type="button" className="btn-secondary" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page + 1}</span>
          <button type="button" className="btn-secondary" disabled={(page + 1) * pageSize >= total} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
        {canManage && !inSongs && <p className={muted}>Up to 500 songs or 20 MB per upload. Only add charts you can share with your team.</p>}
      </>}
    </div>
  </Modal>;
}
