import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export function accountSetupUrl(): string {
  const appUrl = Deno.env.get("APP_URL");
  if (!appUrl) throw new Error("APP_URL must be configured before sending account emails");
  const url = new URL(appUrl);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error("APP_URL must use HTTPS");
  }
  url.searchParams.set("account_setup", "1");
  return url.toString();
}

export async function sendPasswordSetup(client: SupabaseClient, email: string, redirectTo: string): Promise<void> {
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
}
