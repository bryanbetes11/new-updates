import { format, parseISO, subDays } from 'date-fns';
import { supabase } from './supabase';
import { buildSongHistory, type SongHistoryRow } from './songReadiness';
import type { PlanningEvent, PlanningMember, Targets } from './teamPlanning';
import type { MemberAvailabilityWindow } from './memberAvailability';
import type { SundayRegular, AutomaticSlot } from './sundayRegulars';
import type { Song } from '../types';

async function pages<T>(fetch: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>) {
  const all: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await fetch(offset, offset + 499);
    if (error || !data) throw error || new Error('Incomplete results');
    all.push(...data as T[]);
    if (data.length < 500) return all;
  }
}

export async function loadPlanning(orgId: string, today: string) {
  const from = format(subDays(parseISO(today), 90), 'yyyy-MM-dd');
  const [events, members, skills, settings, leave, saved, regulars, automatic] = await Promise.all([
    pages<PlanningEvent>((a, b) => supabase.from('events')
      .select('id,event_type,event_date,start_time,end_time,title,lifecycle_override,linked_event_id,song_leader_id,event_assignments(id,user_id,role_id,status)')
      .eq('org_id', orgId).gte('event_date', from).order('event_date').order('start_time').order('id').range(a, b)),
    pages<PlanningMember>((a, b) => supabase.from('profiles').select('id,first_name,last_name,ministry_status')
      .eq('org_id', orgId).order('id').range(a, b)),
    pages<{ user_id: string; role_id: string }>((a, b) => supabase.from('user_roles').select('user_id,role_id')
      .eq('org_id', orgId).order('user_id').order('role_id').range(a, b)),
    pages<{ user_id: string }>((a, b) => supabase.from('organization_member_settings').select('user_id')
      .eq('org_id', orgId).eq('include_in_assignments', false).order('user_id').range(a, b)),
    pages<MemberAvailabilityWindow>((a, b) => supabase.from('user_availability')
      .select('user_id,status,request_type,leave_type,unavailable_date,start_date,end_date,is_recurring,recurrence_type')
      .eq('org_id', orgId).eq('status', 'approved').order('id').range(a, b)),
    pages<{ event_id: string; targets: Targets }>((a, b) => supabase.from('event_role_targets')
      .select('event_id,targets').eq('org_id', orgId).order('event_id').range(a, b)),
    pages<SundayRegular>((a, b) => supabase.from('sunday_regulars')
      .select('id,role_id,user_id,quarter_start,excluded_event_ids').eq('org_id', orgId).order('id').range(a, b)),
    pages<AutomaticSlot>((a, b) => supabase.from('sunday_regular_assignments')
      .select('assignment_id,event_id,role_id,user_id').eq('org_id', orgId).order('assignment_id').range(a, b)),
  ]);
  if (saved.some(row => !row.targets || Object.values(row.targets).some(n => !Number.isInteger(n) || n < 0 || n > 30))) {
    throw new Error('Invalid coverage targets');
  }
  return { events, members, skills, regulars, automatic, excluded: new Set(settings.map(s => s.user_id)), leave,
    targets: new Map(saved.map(item => [item.event_id, item.targets])) };
}

export async function loadIntroductions(orgId: string) {
  const rows = await pages<{ song_id: string }>((a, b) => supabase.from('song_introductions')
    .select('song_id').eq('org_id', orgId).eq('is_active', true).order('song_id').range(a, b));
  return new Set(rows.map(row => row.song_id));
}

export async function loadSongTracking(orgId: string, today: string) {
  const [songs, active, rows] = await Promise.all([
    pages<Pick<Song, 'id' | 'title' | 'artist'>>((a, b) => supabase.from('songs').select('id,title,artist')
      .eq('org_id', orgId).order('title').order('id').range(a, b)),
    loadIntroductions(orgId),
    pages<SongHistoryRow>((a, b) => supabase.from('setlists')
      .select('status,event_id,events!inner(title,event_date,event_type),setlist_songs(song_id)')
      .eq('org_id', orgId).eq('status', 'approved').lt('events.event_date', today).order('id').range(a, b)),
  ]);
  const services = rows.filter(row => {
    const event = Array.isArray(row.events) ? row.events[0] : row.events;
    return !/rehearsal|practice/i.test(event?.event_type || '');
  });
  const history = buildSongHistory(services, { id: '', event_date: today });
  return { songs, active, history };
}
