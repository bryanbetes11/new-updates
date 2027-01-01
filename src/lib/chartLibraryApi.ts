import { supabase } from './supabase';
import { withSaveTimeout } from './saveTimeout';
import { libraryTerms, pageSize, type LibraryChart, type LibraryInput, type LibraryPage, type LibraryScope } from './chartLibrary';

export const localChartPreview = import.meta.env.DEV;
const metadata = 'id,title,artist,song_key,created_at';
const unavailable = 'Chart Library is unavailable. Check your connection and try again.';

export async function searchLibrary(scope: LibraryScope, query: string, page = 0): Promise<LibraryPage> {
  if (localChartPreview) return (await import('./chartLibraryPreview')).searchLocal(scope, query, page);
  let request = supabase.from('chart_library').select(metadata, { count: 'exact' }).eq('org_id', scope.orgId);
  for (const word of libraryTerms(query)) request = request.like('search_text', '%' + word + '%');
  const { data, error, count } = await withSaveTimeout(request.order('created_at', { ascending: false }).order('id')
    .range(page * pageSize, (page + 1) * pageSize - 1));
  if (error) throw new Error(unavailable);
  return { items: data, total: count ?? data.length };
}

export async function getLibraryChart(scope: LibraryScope, id: string): Promise<LibraryChart> {
  const missing = 'This chart is no longer available. Refresh the results and try again.';
  if (localChartPreview) {
    const chart = await (await import('./chartLibraryPreview')).getLocal(scope, id);
    if (!chart) throw new Error(missing);
    return chart;
  }
  const { data, error } = await withSaveTimeout(supabase.from('chart_library').select(metadata + ',chordpro_text')
    .eq('org_id', scope.orgId).eq('id', id).maybeSingle<LibraryChart>());
  if (error || !data) throw new Error(missing);
  return data;
}

export async function addLibraryCharts(scope: LibraryScope, charts: LibraryInput[]) {
  if (!charts.length || charts.length > 500) throw new Error('Choose between 1 and 500 charts.');
  if (localChartPreview) return (await import('./chartLibraryPreview')).addLocal(scope, charts);
  // One atomic insert. Ignore an identical re-export even if another admin
  // imported it after the review opened. The database computes the fingerprint.
  const rows = charts.map(({ title, artist, song_key, chordpro_text }) =>
    ({ org_id: scope.orgId, title, artist, song_key, chordpro_text }));
  const { data, error } = await withSaveTimeout(supabase.from('chart_library')
    .upsert(rows, { onConflict: 'org_id,fingerprint', ignoreDuplicates: true }).select('id'), 60000);
  if (error) throw new Error('Could not add charts. Check admin access and try again. Your selection is still here.');
  return data.length;
}

export async function removeLibraryChart(scope: LibraryScope, id: string) {
  const message = 'Could not remove this upload. Refresh the library and check your access.';
  if (localChartPreview) {
    if (!await (await import('./chartLibraryPreview')).removeLocal(scope, id)) throw new Error(message);
    return;
  }
  const { data, error } = await withSaveTimeout(supabase.from('chart_library').delete()
    .eq('org_id', scope.orgId).eq('id', id).select('id').maybeSingle());
  if (error || !data) throw new Error(message);
}
