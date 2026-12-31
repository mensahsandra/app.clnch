import { createClient, type Session, type User } from "@supabase/supabase-js";
import type { SavedItem } from "./types";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL ?? "";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY ?? "";

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes("placeholder") &&
    supabaseAnonKey !== "placeholder-anon-key",
);

export const supabase = createClient(
  supabaseUrl || "https://placeholder.supabase.co",
  supabaseAnonKey || "placeholder-anon-key",
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  },
);

export interface ItemInsert {
  content: string;
  reason: string;
  source: string;
  tags: string[];
}

function requireConfigured(): void {
  if (!isSupabaseConfigured) {
    throw new Error(
      "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in desktop/.env.",
    );
  }
}

export async function getSession(): Promise<Session | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function signInWithPassword(email: string, password: string): Promise<User> {
  requireConfigured();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  if (!data.user) throw new Error("Sign-in succeeded but no user was returned.");
  return data.user;
}

export async function signOut(): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) throw error;
}

/**
 * Insert a saved item. RLS requires an authenticated session; `user_id` is set
 * from the current user so owner-only policies succeed from day one.
 */
export async function insertItem(input: ItemInsert): Promise<SavedItem> {
  requireConfigured();
  const reason = input.reason.trim();
  const content = input.content.trim();
  if (!content) throw new Error("Cannot save empty content.");
  if (!reason) throw new Error("A reason is required before saving.");

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const userId = userData.user?.id;
  if (!userId) {
    throw new Error("Sign in with your CLNCH account before saving to the cloud.");
  }

  const { data, error } = await supabase
    .from("items")
    .insert({
      content,
      reason,
      source: input.source || "clipboard",
      tags: input.tags,
      user_id: userId,
    })
    .select("id, content, reason, source, created_at, user_id, tags")
    .single();

  if (error) throw error;
  return {
    ...(data as Omit<SavedItem, "synced">),
    tags: data.tags ?? [],
    synced: true,
  };
}

export async function listItems(limit = 40): Promise<SavedItem[]> {
  requireConfigured();
  const { data, error } = await supabase
    .from("items")
    .select("id, content, reason, source, created_at, user_id, tags")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data ?? []).map((row) => ({
    ...(row as Omit<SavedItem, "synced">),
    tags: row.tags ?? [],
    synced: true,
  }));
}

export async function deleteItem(id: string): Promise<void> {
  requireConfigured();
  const { error } = await supabase.from("items").delete().eq("id", id);
  if (error) throw error;
}
