import { hasSongChart, type ChartSong } from './chartImport';

type Credit = { title: string; artist?: string | null };
export type GroupSong = Credit & { id: string; key: string };
export type SavedSong = GroupSong & { text: string };
export type SongbookList = { group: string; songs: GroupSong[] };
const clean = (text?: string | null) => (text || '').normalize('NFKC').toLowerCase()
  .replace(/['’]/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Keep words, languages, numbers and version subtitles distinct. Never decide
// that different arrangements are interchangeable on the basis of a title.
export function compareCharts(songs: ChartSong[], sources: Credit[]) {
  const missing = songs.filter(song => !hasSongChart(song));
  const index = new Map<string, ChartSong[]>();
  for (const song of songs) {
    const key = clean(song.title);
    if (key) index.set(key, [...(index.get(key) || []), song]);
  }
  const matches = sources.map(source => {
    const title = index.get(clean(source.title)) || [];
    const artist = clean(source.artist);
    const sameArtist = artist ? title.filter(song => clean(song.artist) === artist) : [];
    const relevant = sameArtist.length ? sameArtist : title;
    const targets = relevant.filter(song => !hasSongChart(song));
    const exact = targets.length === 1 && sameArtist.length === 1;
    return { targets, exact, alreadySaved: relevant.length > 0 && !targets.length };
  });
  const covered = new Map<string, number>();
  for (const { targets } of matches) for (const { id } of targets) covered.set(id, (covered.get(id) || 0) + 1);
  const rows = matches.map(row => ({
    ...row, suggested: row.exact && covered.get(row.targets[0].id) === 1,
  }));
  return { rows, missing, unmatched: missing.filter(song => !covered.has(song.id)) };
}

// Store the destination the admin actually saw. A refresh must never silently
// redirect a selection to a second song with the same title.
export function chartDestinations(songs: ChartSong[], items: Credit[]) {
  return compareCharts(songs, items).rows.map(row =>
    row.suggested ? row.targets[0].id : row.targets.length ? undefined : '');
}

export function planAssignments<T extends Credit>(
  songs: ChartSong[], items: T[], destinations: (string | undefined)[], excluded: Set<number>,
) {
  const available = new Map(songs.filter(song => !hasSongChart(song)).map(song => [song.id, song]));
  const used = new Set<string>();
  let unresolved = 0;
  let conflict = false;
  const targets = items.flatMap((item, index) => {
    const id = destinations[index];
    if (excluded.has(index) || id === '') return [];
    const song = id && available.get(id);
    if (!song) { unresolved++; return []; }
    if (used.has(song.id)) conflict = true;
    used.add(song.id);
    return [{ song, item }];
  });
  return { targets, unresolved, conflict };
}

export function validGroupSong(value: unknown): value is GroupSong {
  if (!value || typeof value !== 'object') return false;
  const song = value as Partial<GroupSong>;
  return typeof song.id === 'string' && /^[a-f0-9-]{36}$/i.test(song.id)
    && typeof song.title === 'string' && !!song.title.trim() && song.title.length <= 300
    && typeof song.artist === 'string' && song.artist.length <= 300
    && typeof song.key === 'string' && song.key.length <= 24;
}

export function sameEntry(source: GroupSong, saved: SavedSong) {
  return validGroupSong(saved) && saved.id === source.id && source.title === saved.title &&
    source.artist === saved.artist && typeof saved.text === 'string' && saved.text.length <= 100_000;
}
