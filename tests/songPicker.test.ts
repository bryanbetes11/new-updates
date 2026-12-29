import { indexPickerSongs, filterPickerSongs, type HistoryFilter } from '../src/lib/songPicker';
import { buildSongHistory } from '../src/lib/songReadiness';
import type { Song } from '../src/types';

const target = { id: 'next', event_type: 'Sunday Service', event_date: '2027-01-24' };
const history = buildSongHistory(['2026-12-27', '2026-09-27'].map((date, i) => ({
  event_id: String(i), events: { event_date: date, event_type: 'Sunday Service', title: 'Sunday' }, status: 'approved',
  setlist_songs: (i ? ['old','repeat'] : ['repeat','once']).map(song_id => ({song_id})),
})), target);
const songs = ['once','repeat','old','unused','reserved','selected','no-lyrics'].map(id => ({
  id, title: id, artist: 'Artist', song_key: id === 'old' ? 'D' : 'G', lyrics: id === 'no-lyrics' ? '' : 'Test placeholder text',
})) as Song[];
const rows = indexPickerSongs(songs, history, target, '2026-12-30');
function check(history: HistoryFilter, expected: string, key = '', complete = false, search = '') {
  const result = filterPickerSongs(rows, new Set(['selected']), {reserved:{}}, {history, key, complete, search}).map(r => r.song.id).join();
  if (result !== expected) throw new Error(`Expected ${expected} from ${history}, got ${result}`);
}
check('all', 'once,repeat,old,unused,reserved,no-lyrics');
check('recent', 'once,repeat');
check('once', 'once,old');
check('unused', 'unused,reserved,no-lyrics');
check('eligible', 'unused', 'G', true);
check('all', 'once,repeat,unused', 'G', true, 'aRTisT');
check('recent', '', 'D');
