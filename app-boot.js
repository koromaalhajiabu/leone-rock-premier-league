// Single shared Supabase client for the whole app.
// Must load after config.js (and the Supabase library) and before public.js,
// admin.js or auth-ui.js — they all read window.slfaDb rather than creating
// their own client, so there is exactly one client and one auth session.
(function () {
  var cfg = window.SLFA_CONFIG;
  window.slfaDb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: true }
  });
})();
