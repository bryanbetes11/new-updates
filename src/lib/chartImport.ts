import { detectChordProKey, parseChordPro, parseChordProMetadata } from './chordPro';

export type ChartDraft = { text: string; key: string };
export type ChartSong = {
  id: string;
  title: string;
  artist: string;
  song_key: string;
  chordpro_text?: string | null;
  chart_on_file?: boolean;
  originalTitle?: string;
};

export const maxChartSize = 100_000;

export function hasSongChart(song: Pick<ChartSong, 'chordpro_text' | 'chart_on_file'>) {
  return Boolean(song.chordpro_text?.trim() || song.chart_on_file);
}

export async function prepareChart(raw: string, fallbackKey = ''): Promise<ChartDraft> {
  if (!raw.trim()) throw new Error('Paste a chart or open a chart file first.');
  if (raw.length > maxChartSize || raw.includes('\0')) throw new Error('Choose a plain text chart under 100 KB.');
  const { normalizeImportedChordSheet } = await import('./chordSheetAdapter');
  const { chordproText: text } = normalizeImportedChordSheet(raw.trim());
  const hasChords = parseChordPro(text).some(line => line.chords?.split(/\s+/).some(token =>
    /^[A-G](?:#|b)?(?:(?:m|maj|min|M|sus|dim|aug|add|no|[0-9#b+()°ø-])*)(?:\/[A-G][#b]?)?$/.test(token)
  ));
  if (!hasChords) throw new Error('No chords found. Use chord names above the lyrics or in square brackets.');
  const key = parseChordProMetadata(text).key || detectChordProKey(text, fallbackKey) || fallbackKey;
  return { text, key };
}

export function withChartKey(draft: ChartDraft) {
  const key = draft.key.trim();
  if (!/^[A-G][#b]?m?$/.test(key)) throw new Error('Check the chart key. Use a key like G, Bb or F#m.');
  const body = draft.text.replace(/^\s*\{\s*key\s*:[^}]*\}\s*$/gim, '').trim();
  return { key, text: '{key: ' + key + '}\n' + body };
}
