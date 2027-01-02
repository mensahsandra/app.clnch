import '../../global.css';
import { Stack, useRouter, useSegments } from 'expo-router';
import { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { ShareIntentProvider } from 'expo-share-intent';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { CaptureProvider, useCapture } from '../context/CaptureContext';
import ReasonCard from '../components/ReasonCard';

function Gate({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    const inAuth = segments[0] === '(auth)';
    if (!user && !inAuth) router.replace('/(auth)/sign-in');
    if (user && inAuth) router.replace('/(tabs)');
  }, [user, loading, segments, router]);

  return <>{children}</>;
}

function ShareOverlay() {
  const { pending, skipPending, savePending } = useCapture();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!pending) return null;
  return (
    <ReasonCard
      key={`${pending.capturedAt}:${pending.content}`}
      pending={pending}
      saving={saving}
      error={error}
      onSkip={skipPending}
      onSave={async (input) => {
        setSaving(true);
        setError(null);
        try {
          await savePending(input);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not save.');
        } finally {
          setSaving(false);
        }
      }}
    />
  );
}

export default function RootLayout() {
  return (
    <ShareIntentProvider>
      <AuthProvider>
        <CaptureProvider>
          <Gate>
            <StatusBar style="dark" />
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="(auth)" />
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="tracker/[id]" options={{ headerShown: true, title: 'Opportunity' }} />
            </Stack>
            <ShareOverlay />
          </Gate>
        </CaptureProvider>
      </AuthProvider>
    </ShareIntentProvider>
  );
}
