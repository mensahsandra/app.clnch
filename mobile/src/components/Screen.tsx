import { type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function Screen({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <SafeAreaView className="flex-1 bg-cream" edges={['top']}>
      <ScrollView className="flex-1 px-4" contentContainerStyle={{ paddingBottom: 40 }}>
        <Text className="mt-3 text-2xl font-semibold text-charcoal">{title}</Text>
        {subtitle ? <Text className="mt-1 text-sm text-slate">{subtitle}</Text> : null}
        <View className="mt-4">{children}</View>
      </ScrollView>
    </SafeAreaView>
  );
}
