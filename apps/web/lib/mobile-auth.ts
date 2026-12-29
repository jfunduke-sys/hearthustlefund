import { createClient, type User } from "@supabase/supabase-js";

export async function userFromBearer(
  request: Request
): Promise<{ user: User } | { error: string; status: number }> {
  const auth = request.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : null;
  if (!token) {
    return { error: "Missing Authorization bearer token.", status: 401 };
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    return {
      error: "Server Supabase configuration is incomplete.",
      status: 500,
    };
  }

  const supabase = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return { error: "Invalid or expired session.", status: 401 };
  }
  return { user };
}
