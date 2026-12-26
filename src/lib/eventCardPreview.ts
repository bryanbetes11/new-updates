import type { Event } from '../types';
import { isSetlistPendingProcess } from './setlistReviewAge';

export interface EventSongArtwork {
  id: string;
  song_id?: string | null;
  position?: number | null;
  youtube_url?: string | null;
  songs?: ArtworkSongRecord | ArtworkSongRecord[] | null;
}
export interface ArtworkSongRecord {
  id?: string | null;
  title?: string | null;
  artist?: string | null;
  youtube_url?: string | null;
}
export interface SetlistInfo {
  status: string;
  created_at: string;
  submitted_at: string | null;
  artworkUrls?: string[];
  artworkSongs?: EventSongArtwork[];
  songCount?: number;
}

export interface EventCards {
  leaders: Record<string, string>;
  sets: Record<string, SetlistInfo>;
}

export interface UpcomingPreview extends EventCards {
  events: Event[];
}

function scoreSetlistInfo(info: SetlistInfo) {
  const statusScore = info.status === 'approved' ? 100 : isSetlistPendingProcess(info.status) ? 50 : 0;
  return statusScore + (info.artworkUrls?.length || 0) * 10 + (info.songCount || 0);
}

export function shouldReplaceSetlistInfo(current: SetlistInfo | undefined, next: SetlistInfo) {
  if (!current) return true;
  return scoreSetlistInfo(next) > scoreSetlistInfo(current);
}

export function linkEventCards(events: Pick<Event, 'id' | 'linked_event_id'>[], sets: EventCards['sets']) {
  for (const event of events) {
    const linked = event.linked_event_id && sets[event.linked_event_id];
    if (linked && shouldReplaceSetlistInfo(sets[event.id], linked)) sets[event.id] = linked;
  }
}

// Limit speculative image work to a few upcoming cards and the same thumbnail
// URLs used in both views. A slow or failed image never holds up navigation.
export function warmCardImages(events: Pick<Event, 'id'>[], sets: EventCards['sets']) {
  const urls = new Set(events.slice(0, 3).flatMap(event => sets[event.id]?.artworkUrls ?? []));
  for (const url of urls) {
    if (!url.startsWith('https://i.ytimg.com/vi/')) continue;
    const image = new Image();
    image.referrerPolicy = 'no-referrer';
    image.decoding = 'async';
    image.fetchPriority = 'low';
    image.src = url;
  }
}
