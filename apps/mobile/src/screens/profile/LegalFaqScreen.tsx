import { parseContentBlocks, type ContentPage, type Faq } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { contentApi } from '../../api/endpoints';
import { AppButton, Banner, Card, EmptyState, LoadingView, Screen } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { usePalette } from '../../theme/tokens';

type Props = NativeStackScreenProps<AppStackParamList, 'LegalFaq'>;

export function LegalFaqScreen({ route, navigation }: Props) {
  const { mode, slug, title } = route.params;
  const palette = usePalette();
  const [faqs, setFaqs] = useState<Faq[]>([]);
  const [page, setPage] = useState<ContentPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    navigation.setOptions({ title });
    try {
      if (mode === 'faq') {
        setFaqs(await contentApi.faqs());
      } else if (slug) {
        setPage(await contentApi.page(slug));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load content.');
    } finally {
      setLoading(false);
    }
  }, [mode, navigation, slug, title]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return <LoadingView label="Loading..." />;
  }

  return (
    <Screen>
      {error ? (
        <>
          <Banner message={error} tone="destructive" />
          <AppButton title="Retry" onPress={() => void load()} />
        </>
      ) : mode === 'faq' ? (
        faqs.length === 0 ? (
          <EmptyState title="No FAQs published yet" />
        ) : (
          faqs.map((faq) => (
            <Card key={faq.id}>
              <Text style={[styles.heading, { color: palette.foreground }]}>{faq.question}</Text>
              <Text style={[styles.body, { color: palette.mutedForeground }]}>{faq.answer}</Text>
            </Card>
          ))
        )
      ) : page ? (
        <Card>
          <Text style={[styles.pageTitle, { color: palette.foreground }]}>{page.title}</Text>
          {parseContentBlocks(page.body).map((block, idx) => {
            if (block.kind === 'heading') {
              return (
                <Text
                  key={idx}
                  style={[
                    block.level === 2 ? styles.h2 : styles.h3,
                    { color: palette.foreground },
                  ]}
                >
                  {block.text}
                </Text>
              );
            }
            if (block.kind === 'list') {
              return (
                <View key={idx} style={styles.list}>
                  {block.items.map((item, li) => (
                    <View key={li} style={styles.listRow}>
                      <Text style={{ color: palette.primary, fontFamily: 'Inter_600SemiBold' }}>•</Text>
                      <Text style={[styles.body, { color: palette.mutedForeground, flex: 1 }]}>
                        {item}
                      </Text>
                    </View>
                  ))}
                </View>
              );
            }
            return (
              <Text key={idx} style={[styles.body, { color: palette.mutedForeground }]}>
                {block.text}
              </Text>
            );
          })}
        </Card>
      ) : (
        <EmptyState title="Document not found" />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pageTitle: { fontSize: 20, fontFamily: 'Inter_700Bold', marginBottom: 4 },
  h2: { fontSize: 17, fontFamily: 'Inter_600SemiBold', marginTop: 8 },
  h3: { fontSize: 15, fontFamily: 'Inter_600SemiBold', marginTop: 6 },
  heading: { fontSize: 15, fontFamily: 'Inter_600SemiBold' },
  list: { gap: 6 },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  body: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21 },
});
