import { supabase } from './supabase';
import { withRequestTimeout } from './requestTimeout';
import type { WorshipChange, WorshipChoice, WorshipService } from './worshipServices';

export const worshipScheduleUpdated = 'servesync:worship-schedule-updated';

export async function readWorshipSchedule(): Promise<WorshipService[]> {
  const result = await withRequestTimeout(supabase.rpc('worship_schedule'), null, 'Worship schedule');
  if (!result || result.error || !Array.isArray(result.data)) throw new Error('Schedule unavailable');
  return result.data;
}

export async function manageWorshipSchedule(changes: WorshipChange[] = []): Promise<WorshipChoice[]> {
  const result = await withRequestTimeout(
    supabase.rpc('manage_worship_schedule', { p_changes: changes }), null, 'Manage welcome schedule',
  );
  if (!result || result.error || !Array.isArray(result.data)) {
    if (result?.error?.code === 'P0001') throw new Error('The schedule changed. Reload the dates before making this change.');
    if (result?.error?.code === '42501') throw new Error('Only active MCJC leaders can manage this schedule.');
    throw new Error(changes.length ? 'Couldn’t confirm this update. Reload the schedule to check your changes.' : 'Couldn’t load the schedule. Please try again.');
  }
  if (changes.length) {
    // Wake other open welcome tabs without sharing any event information.
    try { localStorage.setItem(worshipScheduleUpdated, String(Date.now())); } catch { /* polling also refreshes the page */ }
  }
  return result.data;
}
