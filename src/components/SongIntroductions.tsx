import { useEffect, useState } from 'react';
import { format, parseISO, subDays } from 'date-fns';
import { Check, Music, Music2, ListMusic, Plus, Search } from 'lucide-react';
import { ToolArt } from './PlanningUI';
import { useToast } from '../contexts/ToastContext';
import { supabase } from '../lib/supabase';
import { loadSongTracking } from '../lib/planningData';

type Tracking = Awaited<ReturnType<typeof loadSongTracking>>;
const dayLabel = (date: string) => format(parseISO(date), 'MMM d, yyyy');

export function SongIntroductions({ orgId, today }: { orgId: string; today: string }) {
  const { toast } = useToast();
  const [tracking, setTracking] = useState<Tracking | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(false);
  const [limit, setLimit] = useState(25);

  useEffect(() => {
    let current = true;
    loadSongTracking(orgId, today).then(data => { if (current) setTracking(data); })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [orgId, today]);

  async function change(songId: string, introduce: boolean) {
    if (busy || !tracking) return;
    setBusy(songId);
    try {
      const result = await supabase.from('song_introductions').upsert({
        org_id: orgId, song_id: songId, is_active: introduce, updated_at: new Date().toISOString(),
      }, { onConflict: 'song_id' });
      if (result.error) throw result.error;
      const active = new Set(tracking.active);
      if (introduce) active.add(songId);
      else active.delete(songId);
      setTracking({ ...tracking, active });
      toast('success', introduce ? 'Marked as introducing in setlist review.' : 'Introduction ended. Song history kept.');
    } catch { toast('error', 'Could not update this song. Try again.'); }
    finally { setBusy(''); }
  }

  if (error) return <p role="alert" className="py-5 text-sm">Could not load song history. Refresh team planning to try again.</p>;
  if (!tracking) return <p role="status" className="py-5 text-sm">Checking approved setlists…</p>;
  const { songs, history, active } = tracking;
  const since = format(subDays(parseISO(today), 90), 'yyyy-MM-dd');
  const matches = songs.filter(s => {
    if (filter === 'active' && !active.has(s.id)) return false;
    if (filter === 'recent' && !(history[s.id]?.firstDate >= since)) return false;
    if (filter === 'unused' && history[s.id]) return false;
    return [s.title, s.artist].join(' ').toLowerCase().includes(query.trim().toLowerCase());
  }).sort((a, b) => Number(active.has(b.id)) - Number(active.has(a.id)) ||
    (history[b.id]?.firstDate || '').localeCompare(history[a.id]?.firstDate || '') || a.title.localeCompare(b.title));
  const filters = [
    ['all', 'All songs', songs.length], ['active', 'Introducing', active.size],
    ['recent', 'First used in last 90 days'], ['unused', 'No past use'],
  ] as const;
  return <div>
    <div className="sp-intro">
      <ToolArt kind="songs" />
      <div>
        <h3 className="sp-heading">New to the congregation</h3>
        <p className="sp-muted">Mark a song while the team is teaching it. Reviewers still see the 90-day warning and decide whether to approve a repeat.</p>
      </div>
    </div>
    <div className="sp-library-tools">
      <label className="sp-search">
        <Search />
        <input type="search" aria-label="Find a song or artist" placeholder="Find a song or artist" value={query}
          onChange={e => { setQuery(e.target.value); setLimit(25); }} className="sp-input" />
      </label>
      <select className="sp-input" aria-label="Song history filter" value={filter}
        onChange={e => { setFilter(e.target.value); setLimit(25); }}>
        {filters.map(([id, title, count]) => <option key={id} value={id}>{title}{count !== undefined && ' (' + count + ')'}</option>)}
      </select>
    </div>
    <div className="sp-line sp-song-count">
      <strong aria-live="polite">{matches.length} {matches.length === 1 ? 'song' : 'songs'}</strong>
      <small>Past approved sets, excluding rehearsals</small>
    </div>
    {matches.length === 0 && <p className="sp-empty">{filter === 'active' && !query ? 'Choose a song under All songs to start tracking it.' : 'No songs match these filters.'}</p>}
    <ul>
      {matches.slice(0, limit).map(song => {
        const use = history[song.id];
        const marked = active.has(song.id);
        const index = song.id.charCodeAt(0) % 3;
        const Icon = [Music, Music2, ListMusic][index];
        return <li key={song.id} className="sp-row sp-track-row">
          <span className={'sp-sleeve ' + ['sp-songs', 'sp-rotation', 'sp-coverage'][index]} aria-hidden="true"><Icon /></span>
          <div className="sp-row-copy">
            <strong>{song.title}</strong>
            {song.artist && <small>{song.artist}</small>}
            {marked && <span className="sp-flag is-good"><Check />Introducing</span>}
          </div>
          <div className="sp-history">
            <strong>{use ? use.setlistCount + (use.setlistCount === 1 ? ' set' : ' sets') : 'No past use'}</strong>
            {use && <small>First {dayLabel(use.firstDate)}</small>}
            {use && use.lastDate !== use.firstDate && <small>Last {dayLabel(use.lastDate)}</small>}
          </div>
          <button type="button" disabled={!!busy} aria-label={(marked ? 'End introduction for ' : 'Introduce ') + song.title}
            onClick={() => change(song.id, !marked)} className={'sp-btn ' + (marked ? '' : 'sp-find')}>
            {!marked && <Plus />}{busy === song.id ? 'Saving…' : marked ? 'End intro' : 'Introduce'}
          </button>
        </li>;
      })}
    </ul>
    {matches.length > limit && <button type="button" className="sp-btn sp-more" onClick={() => setLimit(limit + 25)}>Show more songs</button>}
  </div>;
}
