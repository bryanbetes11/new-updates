import type { Song } from '../types';
import { getSongLyricsSource } from './songLyrics';
import { describeSongReuse, type SongHistory } from './songReadiness';

export const historyFilters = {
  all: 'All history',
  eligible: 'Meets rule',
  recent: 'Recent repeats',
  once: 'Used once',
  unused: 'No prior use',
};
export type HistoryFilter = keyof typeof historyFilters;

const searchText = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function matchesSongSearch(song: { title: string; artist?: string | null }, query: string) {
  const terms = query.trim().split(/\s+/).map(searchText).filter(Boolean);
  const haystack = searchText(song.title + ' ' + (song.artist || ''));
  return terms.every(term => haystack.includes(term));
}

export function indexPickerSongs(songs: Song[], history: SongHistory | null, event: { event_type: string; event_date: string }, today: string) {
  return songs.map(song => ({
    song,
    reuse: describeSongReuse(history, song.id, event, today),
    missing: [!song.artist?.trim() && 'artist', (song.lyrics_source ?? getSongLyricsSource(song)) === 'missing' && 'lyrics'].filter(Boolean).join(' & '),
  }));
}

export function filterPickerSongs(
  rows: ReturnType<typeof indexPickerSongs>, excluded: Set<string>, reservations: Record<string, unknown>,
  filters: { history: HistoryFilter; key: string; complete: boolean; search: string },
) {
  const query = filters.search.trim().toLowerCase();
  return rows.filter(({ song, reuse, missing }) => {
    if (excluded.has(song.id)) return false;
    if (filters.key && song.song_key?.trim() !== filters.key) return false;
    if (filters.complete && (missing || reservations[song.id])) return false;
    if (query && ![song.title, song.artist].some(text => text?.toLowerCase().includes(query))) return false;
    switch (filters.history) {
      case 'all': return true;
      case 'once': return reuse.usage?.setlistCount === 1;
      case 'eligible': return ['meets', 'unused', 'exempt'].includes(reuse.kind);
      case 'unused': return reuse.kind === 'unused' || (reuse.kind === 'exempt' && !reuse.usage);
      case 'recent': return reuse.kind === 'recent';
    }
  });
}
