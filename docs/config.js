// Public values only. The anon key is designed to be public: the database rules
// (row level security in schema spv2) allow nothing unless you are signed in as an allowed user.
// NEVER put the service_role key here.
window.SP_CONFIG = {
  supabaseUrl: "https://oixbkclczqzgqltkmive.supabase.co",
  supabaseAnonKey: "sb_publishable_gxuZxsi2dRpKmij1-Vb1wg_Ulw57rmt",
  loginHint: "simon.r@softpapaya.com"
};
