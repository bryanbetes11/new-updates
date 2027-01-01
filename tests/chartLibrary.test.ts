import { strToU8, zipSync } from 'fflate';
import { newUploadFilter, libraryInput, matchesLibraryQuery, prepareLibraryUpload } from '../src/lib/chartLibrary';

function check(test: unknown, message: string) {
  if (!test) throw new Error(message);
}

// The song names exercise actual ServeSync lookups. Isolated single chords
// test the parser; no team's chart text is stored in source control.
const song = { type: 1, name: 'For you Alone', author: 'City Harvest Church', key: 10, content: '[G]' };
const bytes = zipSync({ 'dataFile.txt': strToU8('1.0\n' + JSON.stringify({
  songs: [song, song, { ...song, key: 3, content: '[C]' }, { ...song, Deleted: true }, { ...song, type: 2 }],
})) });
const reviewed = await prepareLibraryUpload([
  new File([new Uint8Array(bytes).buffer], 'Worship.sbp'),
  new File(['{title: Blessings}\n{artist: Laura Story}\n[G]'], 'song.cho'),
  new File(['Words only'], 'lyrics.txt'),
]);
check(reviewed.items.length === 3 && reviewed.duplicates === 1, 'Coalesce exact copies only');
check(reviewed.rejected.length === 1 && reviewed.skipped === 2, 'Report unsupported entries without losing usable charts');
const [first, version, direct] = reviewed.items;
check(first.title === song.name && first.artist === song.author, 'Preserve the chart credit');
check(first.song_key === 'G' && version.song_key === 'C', 'Keep alternate versions and keys');
check(newUploadFilter([direct], 'G', true)(first), 'Offer matching uploads in the event picker');
check(!newUploadFilter([{ title: 'For You Alone!' }], '', false)(first), 'Preserve the existing song and its history');
check(!newUploadFilter([], 'G', false)(version), 'Picker respects the selected key');
check(!newUploadFilter([], '', true)({ ...version, artist: '' }), 'Complete-only picker requires an artist');
check(matchesLibraryQuery(first, 'HARVEST for you') && !matchesLibraryQuery(first, 'don harris'), 'Match multiple terms across title and artist');
check(matchesLibraryQuery(direct, 'bless story'), 'Include single ChordPro uploads');
check(!matchesLibraryQuery(direct, 'bless alone'), 'Require all query terms');
const manual = await libraryInput('[C]', '', { title: '  Amazing Grace ', artist: ' John Newton ' });
check(manual.title === 'Amazing Grace' && manual.artist === 'John Newton', 'Respect manual metadata');
let invalid = false;
try { await libraryInput('Words only', 'No chords'); } catch { invalid = true; }
check(invalid, 'Reject unreadable charts');
