/**
 * The game's league server (D-111): the Pennant Chase Supabase project.
 *
 * Both values are public by design. The publishable key ships in every copy
 * of the site, the way a website's address does; it can only do what the
 * row-level security rules in supabase/schema.sql allow a signed-in player
 * (or a visitor) to do. The project's secret and service_role keys never
 * appear in this repository.
 *
 * A build can point at another project with VITE_SUPABASE_URL and
 * VITE_SUPABASE_ANON_KEY, or switch online play off with VITE_SUPABASE_URL=off.
 */
export const SUPABASE_URL = "https://yflmmcujxekfbyjyfrwp.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mx7f2pmBejRj55h5-rJhFA_3ot_LWhu";
