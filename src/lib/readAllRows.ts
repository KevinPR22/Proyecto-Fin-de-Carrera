import { supabase } from './supabaseClient';

/** Lee todas las páginas respetando el límite predeterminado de la API. */
export async function readAllRows<T>(table: string, order = 'id'): Promise<{ data: T[]; error: { code?: string; message: string } | null }> {
  const rows: T[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const result = await supabase.from(table).select('*').order(order).order('id').range(offset, offset + pageSize - 1);
    if (result.error) return { data: [], error: result.error };
    rows.push(...(result.data ?? []) as T[]);
    if (!result.data || result.data.length < pageSize) return { data: rows, error: null };
  }
}
