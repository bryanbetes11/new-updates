import { supabase } from './supabase';
import { confirmedObservations, type ObservationInsert } from './observationLog';
import type { PostEventObservation } from '../types';

export const OBSERVATION_FIELDS = '*, profiles!post_event_observations_author_id_fkey(first_name, last_name, avatar_url), assignee:profiles!post_event_observations_assigned_to_fkey(first_name, last_name, avatar_url)';

export async function saveObservations(rows: ObservationInsert[], orgId: string): Promise<PostEventObservation[]> {
  if (!rows.length) return [];
  // One INSERT keeps the notes atomic. Use the same client IDs for any retry.
  const failure = 'Could not confirm the save. Your notes are still here. Try again.';
  // A transport error does not tell us whether the insert committed.
  const result = await Promise.resolve(supabase.from('post_event_observations').insert(rows).select(OBSERVATION_FIELDS))
    .catch(() => null);
  if (result?.data && confirmedObservations(rows, result.data, orgId)) return result.data;
  if (result?.error?.code === '42501') throw new Error('You do not have permission to save these observations. Your drafts are still here.');
  const { data, error } = await supabase.from('post_event_observations').select(OBSERVATION_FIELDS)
    .eq('event_id', rows[0].event_id).eq('org_id', orgId).eq('author_id', rows[0].author_id)
    .in('id', rows.map(row => row.id));
  if (!error && data && confirmedObservations(rows, data, orgId)) return data;
  if (!error && data?.length) throw new Error('Some of these notes are already in the discussion. Review them and remove those drafts before saving again.');
  throw new Error(failure);
}
