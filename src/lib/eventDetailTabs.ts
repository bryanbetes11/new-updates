import type { Event } from '../types';

export type EventDetailTab = 'setlist' | 'team' | 'attendance';
type SetlistSetting = Pick<Event, 'setlist_required'>;

const allTabs: readonly EventDetailTab[] = ['setlist', 'team', 'attendance'];
const teamTabs: readonly EventDetailTab[] = ['team', 'attendance'];

export function getEventDetailTabs(
  event: SetlistSetting | null,
  linkedService: SetlistSetting | null,
  requested: string | null,
) {
  // Older events omit the flag. A rehearsal can only show a shared setlist
  // when both it and the service that owns the songs allow one.
  const showSetlistDetails = !!event && event.setlist_required !== false && linkedService?.setlist_required !== false;
  const tabs = showSetlistDetails ? allTabs : teamTabs;
  const activeEventTab = tabs.find(tab => tab === requested) ?? tabs[0];
  return { tabs, activeEventTab, showSetlistDetails };
}
