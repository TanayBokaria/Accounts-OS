import 'server-only';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

/** Server-only Supabase client with the service role. Never import from client components. */
export function db(): SupabaseClient {
  if (!client) {
    const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set');
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return client;
}

/** Throw on Supabase errors so failures never pass silently. */
export function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data as T;
}

export async function audit(actor: string, action: string, objectType: string | null, objectId: string | null, detail: unknown = null) {
  await db().from('acc_audit_log').insert({ actor, action, object_type: objectType, object_id: objectId, detail });
}

/** Every row of a query, fetched 1,000 at a time: Supabase returns at most 1,000 rows per request.
 *  Pass a function that builds the query (with a stable `.order`) — it is called once per page. */
export async function allRows<T>(build: () => { range: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }> }, what: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const page = must(await build().range(from, from + 999), what) as T[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}
