import { prepareChart, withChartKey, type ChartSong } from './chartImport';
import { parseChordProMetadata } from './chordPro';
import { readChartUploadFiles } from './songBookProImport';
import { normalizeSongTitle } from './songTitle';
import { sameEntry, type GroupSong, type SavedSong } from './songbookMatch';

export type LibraryInput = Omit<ChartSong, 'id' | 'chart_on_file' | 'chordpro_text'> & { chordpro_text: string };
export type LibraryRow = Omit<LibraryInput, 'chordpro_text'> & { id: string; created_at: string };
export type LibraryChart = LibraryRow & LibraryInput;
export type LibraryScope = { orgId: string; userId: string };
export type LibraryPage = { items: LibraryRow[]; total: number };
export const pageSize = 30;

export function libraryTerms(query: string) {
  return query.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

export function matchesLibraryQuery(row: Pick<LibraryRow, 'title' | 'artist'>, query: string) {
  const text = libraryTerms(row.title + ' ' + row.artist).join('');
  return libraryTerms(query).every(term => text.includes(term));
}

// A matching team song already has an Add Chart action and a service history.
// Only offer the new-song flow for titles that are not in Songs yet.
export function newUploadFilter(songs: { title: string }[], key: string, completeOnly: boolean) {
  const titles = new Set(songs.map(song => normalizeSongTitle(song.title)));
  return (row: Pick<LibraryRow, 'title' | 'artist' | 'song_key'>) =>
    (!key || row.song_key === key) && (!completeOnly || !!row.artist.trim()) && !titles.has(normalizeSongTitle(row.title));
}

export async function libraryInput(raw: string, fallback = '', details?: { title: string; artist: string }) {
  const draft = await prepareChart(raw);
  const meta = parseChordProMetadata(draft.text);
  const title = (details?.title || meta.title || fallback).trim();
  const artist = (details?.artist ?? meta.artist).trim();
  if (!title || title.length > 300 || artist.length > 300 || draft.key.length > 24) {
    throw new Error('Check the title, artist and key.');
  }
  // Keep the original arrangement. The team can adjust the key when using it.
  return { title, artist, song_key: draft.key, chordpro_text: draft.text };
}

export async function prepareLibraryUpload(files: File[]) {
  const { charts, skipped } = await readChartUploadFiles(files);
  const items: LibraryInput[] = [];
  const rejected: string[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  for (const { name, text } of charts) {
    try {
      const input = await libraryInput(text, name.split('/').pop()?.replace(/\.[^.]+$/, ''));
      const identity = JSON.stringify(input);
      if (seen.has(identity)) { duplicates++; continue; }
      seen.add(identity);
      items.push(input);
    } catch (error) {
      rejected.push(name + ' — ' + (error instanceof Error ? error.message : 'Unreadable chart.'));
    }
  }
  return { items, skipped, rejected, duplicates };
}

// Use the same parser and review screen for desktop transfers and file imports.
// Normalize chords-over-lyrics before adding metadata so the converter does not
// mistake unconverted text for a ChordPro chart.
export async function prepareGroupCharts(selected: GroupSong[], charts: SavedSong[], failed: string[]) {
  if (!Array.isArray(charts) || !Array.isArray(failed) || !selected.length || selected.length > 20 ||
    charts.length + failed.length !== selected.length) throw new Error('The selection changed. Compare again.');
  const pending = new Map(selected.map(song => [song.id, song]));
  const items: LibraryInput[] = [];
  const rejected = failed.filter(reason => typeof reason === 'string');
  for (const saved of charts) {
    const source = pending.get(saved?.id);
    if (!source || !sameEntry(source, saved)) throw new Error('Unexpected song returned. Compare again.');
    pending.delete(saved.id);
    try {
      const item = await libraryInput(saved.text, '', { title: source.title, artist: source.artist || '' });
      const explicit = parseChordProMetadata(item.chordpro_text).key;
      if (!explicit && /^[A-G][#b]?m?$/.test(source.key)) {
        const keyed = withChartKey({ text: item.chordpro_text, key: source.key });
        if (keyed.text.length > 100000) throw new Error('Chart is too large.');
        item.song_key = keyed.key;
        item.chordpro_text = keyed.text;
      }
      items.push(item);
    } catch (e) {
      rejected.push(source.title + ' — ' + (e instanceof Error ? e.message : 'Unreadable chart.'));
    }
  }
  return { items, rejected, skipped: 0, duplicates: 0 };
}
