import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import Screen from '../../components/Screen';
import { useAuth } from '../../context/AuthContext';

export default function SignInScreen() {
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const googleEnabled = process.env.EXPO_PUBLIC_GOOGLE_AUTH_ENABLED === 'true';

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      if (ok) setMessage(ok);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="CLNCH" subtitle="Sign in to the same account as the web and desktop apps.">
      {!auth.configured && (
        <Text className="mb-3 text-sm text-error">
          Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY before signing in.
        </Text>
      )}
      <TextInput
        className="mb-2 rounded-xl border border-border bg-card px-3 py-3"
        autoCapitalize="none"
        keyboardType="email-address"
        placeholder="Email"
        value={email}
        onChangeText={setEmail}
      />
      <TextInput
        className="mb-3 rounded-xl border border-border bg-card px-3 py-3"
        placeholder="Password"
        secureTextEntry
        value={password}
        onChangeText={setPassword}
      />
      <Pressable
        disabled={busy}
        className="mb-2 rounded-xl bg-accent px-3 py-3"
        onPress={() => void run(() => auth.signInWithPassword(email, password))}
      >
        <Text className="text-center font-medium text-white">Sign in</Text>
      </Pressable>
      <Pressable
        disabled={busy}
        className="mb-2 rounded-xl border border-border px-3 py-3"
        onPress={() => void run(() => auth.signUpWithPassword(email, password), 'Check your email if confirmation is required.')}
      >
        <Text className="text-center text-charcoal">Create account</Text>
      </Pressable>
      <Pressable
        disabled={busy}
        className="mb-2 rounded-xl border border-border px-3 py-3"
        onPress={() => void run(() => auth.sendMagicLink(email), 'Magic link sent. Open it on this phone.')}
      >
        <Text className="text-center text-charcoal">Email me a magic link</Text>
      </Pressable>
      {googleEnabled && (
        <Pressable
          disabled={busy}
          className="mb-2 rounded-xl border border-border px-3 py-3"
          onPress={() => void run(() => auth.signInWithGoogle())}
        >
          <Text className="text-center text-charcoal">Continue with Google</Text>
        </Pressable>
      )}
      {message && <Text className="mt-2 text-sm text-slate">{message}</Text>}
      <View className="mt-6">
        <Text className="text-xs text-slate">
          CLNCH saves nothing from a share or paste until you write a reason. Skip discards the capture.
        </Text>
      </View>
    </Screen>
  );
}
