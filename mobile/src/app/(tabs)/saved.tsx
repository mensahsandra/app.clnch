import { useCallback, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Screen from '../../components/Screen';
import { deleteItem, listItems, type SavedItem } from '../../lib/supabase';

export default function SavedScreen() {
  const [items, setItems] = useState<SavedItem[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setItems(await listItems());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load saved items.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const filtered = items.filter((item) => {
    const haystack = `${item.content} ${item.reason} ${item.source}`.toLowerCase();
    return haystack.includes(query.trim().toLowerCase());
  });

  const confirmDelete = (item: SavedItem) => {
    Alert.alert('Delete this saved item?', 'This deletes the item for real.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void deleteItem(item.id)
            .then(reload)
            .catch((err) => setError(err instanceof Error ? err.message : 'Delete failed.'));
        },
      },
    ]);
  };

  return (
    <Screen title="Saved" subtitle="Each item keeps the source, your reason, and the date.">
      <TextInput
        className="mb-3 rounded-xl border border-border bg-card px-3 py-2"
        placeholder="Search saved items"
        value={query}
        onChangeText={setQuery}
      />
      {error && <Text className="mb-2 text-sm text-error">{error}</Text>}
      {filtered.length === 0 && <Text className="text-sm text-slate">No saved items match.</Text>}
      {filtered.map((item) => (
        <View key={item.id} className="mb-3 rounded-xl border border-border bg-card p-3">
          <Text className="text-sm text-charcoal">{item.content}</Text>
          <Text className="mt-2 text-xs text-slate">Why: {item.reason}</Text>
          <Text className="text-xs text-slate">
            Source: {item.source} · {new Date(item.created_at).toLocaleString()}
          </Text>
          <Pressable onPress={() => confirmDelete(item)}>
            <Text className="mt-2 text-sm text-error">Delete</Text>
          </Pressable>
        </View>
      ))}
    </Screen>
  );
}
