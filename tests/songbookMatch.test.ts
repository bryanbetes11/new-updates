import { compareCharts, validGroupSong } from '../src/lib/songbookMatch';
import { prepareGroupCharts } from '../src/lib/chartLibrary';

function check(value: unknown, message: string) {
  if (!value) throw new Error(message);
}

const song = { title: 'For you Alone', artist: 'City Harvest Church', id: 'a', song_key: 'G' };
const saved = { ...song, id: 'b', artist: 'Don Harris', chart_on_file: true };
const noArtist = { title: 'Consuming Fire', id: 'c', artist: '', song_key: '' };
const group = { id: '428df2ec-3329-4186-a6e0-2a942420018d', title: 'For You Alone', artist: song.artist, key: 'D' };
const compare = compareCharts([song, saved, noArtist], [group, saved, noArtist, { title: 'To You Alone' }]);
check(compare.missing.length === 2 && compare.unmatched.length === 0, 'check actual missing fields including chart_on_file');
check(compare.rows[0].suggested && compare.rows[1].alreadySaved && !compare.rows[1].suggested, 'credit-aware targeting');
check(!compare.rows[2].suggested && compare.rows[2].targets.length === 1, 'never auto-fill an unknown credit');
check(!compare.rows[3].targets.length, 'do not conflate different titles');
check(compareCharts([song], [group, group]).rows.every(row => !row.suggested), 'duplicate versions require review');
check(!compareCharts([song, { ...song, id: 'x' }], [group]).rows[0].suggested, 'duplicate destinations require review');
check(!compareCharts([song], [saved]).rows[0].suggested, 'different artists require review');
check(compareCharts([{ ...song, chordpro_text: '  ' }], []).unmatched.length === 1, 'blank chart text is missing');
check(!validGroupSong({ ...group, id: '../other' }) && validGroupSong(group), 'require group entry identifiers');

const review = await prepareGroupCharts([group], [{ ...group, text: 'G\nExample' }], []);
check(review.items[0]?.song_key === 'D' && review.items[0].chordpro_text.includes('[G]'), 'use listed key and convert chords above lyrics');
check(review.items[0].chordpro_text.startsWith('{key: D}'), 'preserve the source key through export and subsequent review');
check((await prepareGroupCharts([group], [{ ...group, text: '{key: C}\n[C]Example' }], [])).items[0]?.song_key === 'C', 'explicit key wins');
check((await prepareGroupCharts([group], [{ ...group, text: 'Words without chords' }], [])).rejected.length === 1, 'ignore uncharted entries');
check((await prepareGroupCharts([group], [], ['No chart'])).rejected.length === 1, 'show an access error for unavailable charts');
let blocked = false;
try { await prepareGroupCharts([group], [{ ...group, title: 'Unexpected', text: '[C]' }], []); } catch { blocked = true; }
check(blocked, 'reject changed songs during transfer');
