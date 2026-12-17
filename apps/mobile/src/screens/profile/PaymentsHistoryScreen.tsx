import { formatRupees, type MyPayment } from '@obgyn/types';
import { CreditCard } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { userApi } from '../../api/endpoints';
import { Badge, Banner, Card, EmptyState, LoadingView, Screen } from '../../components/ui';
import { spacing, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

export function PaymentsHistoryScreen() {
  const palette = usePalette();
  const [items, setItems] = useState<MyPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      const list = await userApi.myPayments();
      setItems(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load payment history.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return <LoadingView label="Loading payment receipts..." />;
  }

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      {error ? <Banner message={error} tone="destructive" /> : null}

      {items.length === 0 ? (
        <EmptyState
          title="No payment receipts yet"
          subtitle="Course purchase receipts will appear here after checkout."
        />
      ) : (
        items.map((p) => (
          <Card key={p.id}>
            <View style={styles.rowBetween}>
              <View style={styles.left}>
                <CreditCard size={18} color={palette.primary} />
                <Text style={[styles.title, { color: palette.foreground }]} numberOfLines={2}>
                  {p.courseTitle}
                </Text>
              </View>
              <Badge label={p.status} tone={p.status === 'PAID' ? 'success' : 'accent'} />
            </View>
            <Text style={[styles.amount, { color: palette.foreground }]}>
              {formatRupees(p.amountPaise)}
            </Text>
            <Text style={[styles.meta, { color: palette.mutedForeground }]}>
              Receipt: {p.receiptNumber} · {formatDateTime(p.paidAt ?? p.createdAt)}
            </Text>
          </Card>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  title: {
    fontSize: 15,
    fontFamily: 'Inter_700Bold',
    flex: 1,
  },
  amount: {
    fontSize: 18,
    fontFamily: 'Inter_700Bold',
  },
  meta: {
    fontFamily: 'Inter_400Regular', fontSize: 12,
  },
});
