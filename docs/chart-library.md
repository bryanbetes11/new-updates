# Chart Library

Open **Songs → Chart Library → Upload Files**. Select a SongbookPro sharing export (`.sbp`, format 1.0) or ChordPro/text files. A selection can contain up to 500 songs and 20 MB. Backups, PDFs and audio are unsupported. **New Chart** accepts individual charts. Check the selection before adding it.

**Uploads** holds alternate arrangements. **In Songs** shows the charts already attached to team songs. Uploading or removing a version never edits a song or changes a setlist. Reimporting identical title, artist, key and normalized chart text skips the duplicate.

Choose **Compare SongbookPro** to scan saved songs with the desktop extension or open an exported .sbp file. Review the exact matches. On the live site, select the optional fill checkbox to attach charts to songs with matching titles and artists. The save checks that the existing chart is still empty.

## Storage and rollout

Vite development mode stores uploads in IndexedDB per user and organization on that browser and origin. Local uploads do not migrate to the shared database. The existing Songs and event screens may be connected to production. Keep those read-only during local testing.

Before deploying the client, apply `supabase/migrations/20270101120706_chart_library.sql` to the target Supabase project. The shared library uses the existing project’s authenticated REST API. No external song provider or new secret is required. Use the existing ServeSync user session. Organization membership and admin rights are enforced with row-level security. There is no anonymous access.

## REST interface

The resource is `/rest/v1/chart_library`. Use the project's publishable key and the signed-in user's access token. The typed client in `src/lib/chartLibraryApi.ts` implements these operations.

| Method | Purpose | Behavior |
| --- | --- | --- |
| GET | Search | Select `id,title,artist,song_key,created_at`, filter by `org_id`, and use one `search_text=like.*term*` per lower-case alphanumeric search term. Results are newest first, 30 per page. |
| GET | Preview | Filter by `org_id` and `id` and include `chordpro_text`. |
| POST | Add | Admins submit an array of `org_id,title,artist,song_key,chordpro_text` with `on_conflict=org_id,fingerprint` and `Prefer: resolution=ignore-duplicates,return=representation`. Select `id` to count inserts. The database calculates the fingerprint. |
| DELETE | Remove | Admins filter by both `org_id` and the upload's `id`. Previously attached copies are independent. |

## Checks

Run `node tests/chartLibraryDatabase.mjs` to test the migration and permission boundaries in isolated PostgreSQL. Run `npm test` for file parsing and matching. For end-to-end checks on a staging project, use two organizations, verify member read-only access, import the same export twice and confirm existing songs keep their original arrangements.
