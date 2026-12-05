// Public browser configuration. Supabase anon/publishable keys are intended for client use;
// protect every table with the RLS policies in supabase/schema.sql. Never put a service-role key here.
window.POWERCALC_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  // Same-origin Worker endpoint. Deploy worker.js with Workers AI to enable generated advice.
  aiEndpoint: '/api/advice'
};
