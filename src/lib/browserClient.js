// Browser-side Supabase connection. The session lives in localStorage (per origin), so it survives
// reloads and is not tied to an IP address. supabase-js is loaded on demand, so a site running in demo
// mode (no Supabase project configured) never needs the CDN.
//
// Public settings come from /api/public-config. When SUPABASE_URL / SUPABASE_ANON_KEY are missing (or the
// endpoint does not exist, e.g. a plain static server) the app runs on the in-browser demo backend.

let browserClient = null;

export function getSupabase() {
  browserClient ??= fetch('/api/public-config', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : {}), () => ({}))
    .then(async ({ supabaseUrl, supabaseAnonKey } = {}) => {
      if (!supabaseUrl || !supabaseAnonKey) return (await import('./demoBackend.js')).getDemoClient();
      const { createClient } = await import('@supabase/supabase-js');
      return createClient(supabaseUrl, supabaseAnonKey, {
        db: { schema: 'public' },
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,   // Google OAuth / password-reset redirects
          flowType: 'pkce',
          storageKey: 'app-auth',
        },
      });
    })
    .catch((e) => { browserClient = null; throw e; });   // retry on the next call
  return browserClient;
}
