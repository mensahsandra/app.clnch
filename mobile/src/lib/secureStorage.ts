import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

const CHUNK = 1800;

/**
 * Session persistence: SecureStore for secrets, AsyncStorage for overflow chunks.
 * Follows the Supabase React Native quickstart (persistSession + auto refresh)
 * and keeps large session payloads off the SecureStore size limit.
 */
export const supabaseSessionStorage = {
  async getItem(key: string): Promise<string | null> {
    const chunkCountRaw = await SecureStore.getItemAsync(`${key}.chunks`);
    if (!chunkCountRaw) {
      return (await SecureStore.getItemAsync(key)) || (await AsyncStorage.getItem(key));
    }
    const chunkCount = Number(chunkCountRaw);
    const parts: string[] = [];
    for (let i = 0; i < chunkCount; i += 1) {
      const part = (await SecureStore.getItemAsync(`${key}.${i}`)) || (await AsyncStorage.getItem(`${key}.${i}`));
      if (part == null) return null;
      parts.push(part);
    }
    return parts.join('');
  },
  async setItem(key: string, value: string): Promise<void> {
    await this.removeItem(key);
    if (value.length <= CHUNK) {
      try {
        await SecureStore.setItemAsync(key, value);
        return;
      } catch {
        await AsyncStorage.setItem(key, value);
        return;
      }
    }
    const chunks = Math.ceil(value.length / CHUNK);
    await SecureStore.setItemAsync(`${key}.chunks`, String(chunks));
    for (let i = 0; i < chunks; i += 1) {
      const slice = value.slice(i * CHUNK, (i + 1) * CHUNK);
      try {
        await SecureStore.setItemAsync(`${key}.${i}`, slice);
      } catch {
        await AsyncStorage.setItem(`${key}.${i}`, slice);
      }
    }
  },
  async removeItem(key: string): Promise<void> {
    const chunkCountRaw = await SecureStore.getItemAsync(`${key}.chunks`);
    await SecureStore.deleteItemAsync(key).catch(() => undefined);
    await SecureStore.deleteItemAsync(`${key}.chunks`).catch(() => undefined);
    await AsyncStorage.removeItem(key);
    if (chunkCountRaw) {
      const chunkCount = Number(chunkCountRaw);
      for (let i = 0; i < chunkCount; i += 1) {
        await SecureStore.deleteItemAsync(`${key}.${i}`).catch(() => undefined);
        await AsyncStorage.removeItem(`${key}.${i}`);
      }
    }
  },
};
