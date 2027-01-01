# ServeSync for SongbookPro Groups

Use Chrome or Brave on a desktop computer. Sign in to ServeSync and SongbookPro Groups in the same browser profile. This extension reads saved text charts, and does not search the web or change SongbookPro.

## Install

1. If you received a ZIP, extract it. Open `brave://extensions` in Brave or `chrome://extensions` in Chrome.
2. Enable Developer mode and choose Load unpacked. Select the folder containing this file and `manifest.json`.
3. Refresh any existing ServeSync tab. Pin the extension if you want a shortcut from SongbookPro.

## Compare and review

1. In version 1.1, click **Sync Missing Charts** to fill up to 20 exact matches from MCJC Worship into MCJC Church. Leave the ServeSync tab open until it reports the result. Both sites must be signed in to the same browser profile but neither tab has to be open beforehand. This runs once per click. It never overwrites an existing chart or changes the team's chosen song key. To check versions before saving, choose **Review Matches First** and follow the steps below.
2. Alternatively open Songs → Chart Library → Compare SongbookPro in ServeSync. Only library admins can import.
3. Choose Scan Saved Songs. Confirm the displayed SongbookPro group. The extension reads the list in a temporary tab. It never sends your ServeSync song list to SongbookPro.
4. Select exact matches or verify the version manually. Review up to 20 at a time. Only selected saved editors are opened for reading. Check preview text, credits and source key before adding.
5. Add the reviewed charts to the library. Exact duplicates are skipped. Before deployment, uploads stay in the current browser profile and origin. In production, the optional fill checkbox also attaches unique title and artist matches to empty Songs entries. Existing charts stay unchanged. Check any failures before retrying.

## Native app or unavailable Groups access

Export a set or songs as a SongbookPro sharing file (.sbp, version 1.0). Choose Upload SongbookPro File on the comparison screen. Unique missing matches are preselected. The native app does not need the browser extension for this path. PDF charts, backups and web search results are unsupported.

## Privacy and troubleshooting

The extension runs a small bridge on the ServeSync site and the local preview. The local preview on port 5176 supports manual comparison only. A popup click authorizes one new live ServeSync tab for a single sync. Opening a link or refreshing never authorizes a sync. The extension keeps the list in memory for the current review. It never asks for a password or a token.

If a login page opens, sign in to the correct group and compare again. Do not edit the temporary tabs. Changes in the Groups interface may require an extension update. The file option remains available if a scan cannot complete.
