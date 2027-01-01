import { getPrivilegedSupabaseClient } from '../agent/supabase-client.ts';

const memorySettings = new Map<string, boolean>();
let settingsOverride: Map<string, boolean> | undefined;

export function setUserMemorySettingsForTesting(settings?: Record<string, boolean>): void {
  if (!settings) {
    settingsOverride = undefined;
    memorySettings.clear();
    return;
  }
  settingsOverride = new Map(Object.entries(settings));
}

export async function isUserMem0Enabled(userId: string): Promise<boolean> {
  if (settingsOverride) return settingsOverride.get(userId) === true;
  if (memorySettings.has(userId) && !getPrivilegedSupabaseClient()) {
    return memorySettings.get(userId) === true;
  }

  const client = getPrivilegedSupabaseClient();
  if (!client) return memorySettings.get(userId) === true;

  const { data, error } = await client
    .from('user_memory_settings')
    .select('mem0_enabled')
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data) return false;
  return data.mem0_enabled === true;
}

export async function setUserMem0Enabled(userId: string, enabled: boolean): Promise<boolean> {
  if (settingsOverride) {
    settingsOverride.set(userId, enabled);
    return enabled;
  }

  const client = getPrivilegedSupabaseClient();
  if (!client) {
    memorySettings.set(userId, enabled);
    return enabled;
  }

  const { error } = await client.from('user_memory_settings').upsert({
    user_id: userId,
    mem0_enabled: enabled,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    throw new Error(error.message || 'Could not save memory setting.');
  }
  memorySettings.set(userId, enabled);
  return enabled;
}
