import { supabase } from './supabase';
import { withSaveTimeout } from './saveTimeout';
import { hasSongChart, withChartKey, type ChartDraft, type ChartSong } from './chartImport';

// Match the previously empty value in the UPDATE itself. A concurrent upload
// must never be replaced by an older open import dialog.
export async function saveMissingChart(song: ChartSong, draft: ChartDraft, orgId: string, checkCredit = false) {
  if (!orgId || hasSongChart(song)) throw new Error('Refresh Songs to check the current chart.');
  const { text, key } = withChartKey(draft);
  let query = supabase.from('songs').update({
    chordpro_text: text,
    ...(!song.song_key ? { song_key: key } : {}),
  }).eq('org_id', orgId).eq('id', song.id);
  if (checkCredit) {
    query = query.eq('title', song.originalTitle ?? song.title);
    query = song.artist ? query.eq('artist', song.artist) : query.or('artist.is.null,artist.eq.""');
  }
  query = song.chordpro_text == null ? query.is('chordpro_text', null) : query.eq('chordpro_text', song.chordpro_text);
  if (!song.song_key) query = query.or('song_key.is.null,song_key.eq.""');
  const { data, error } = await withSaveTimeout(query.select('id, chordpro_text, song_key').maybeSingle());
  if (error) throw error;
  if (!data) throw new Error('The song changed or you do not have edit access. Refresh Songs and check the current chart.');
  return { id: song.id, chordpro_text: String(data.chordpro_text), song_key: String(data.song_key || '') };
}
