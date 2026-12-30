import { getValidAccessToken, supabase } from './supabase';

export interface VoiceProfileResult {
  success: boolean;
  transcript?: string;
  toneProfileSchema?: string;
  saved?: boolean;
  error?: string;
}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const EDGE_FN_URL = `${SUPABASE_URL}/functions/v1/profile-voice`;

export async function uploadVoiceProfile(
  audioBlob: Blob,
  durationSeconds: number
): Promise<VoiceProfileResult> {
  const accessToken = await getValidAccessToken();
  if (!accessToken) {
    throw new Error('Authentication required. Please sign in to record your voice profile.');
  }

  const formData = new FormData();
  formData.append('voiceSample', audioBlob, 'profile-voice.wav');
  formData.append('duration', String(durationSeconds));

  const response = await fetch(EDGE_FN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: formData,
  });

  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(data.error ?? 'Upload failed');
  }

  return data as VoiceProfileResult;
}

export async function getLatestVoiceProfile() {
  const { data, error } = await supabase
    .from('voice_profiles')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data;
}
