import { type Device } from '@obgyn/types';
import { Laptop, Smartphone, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { userApi } from '../../api/endpoints';
import { AppButton, Badge, Banner, Card, LoadingView, Screen } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { spacing, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

export function SecurityDevicesScreen() {
  const palette = usePalette();
  const { signOut } = useAuth();
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      const list = await userApi.devices();
      setDevices(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load signed-in devices.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRevoke = async (device: Device) => {
    setRevokingId(device.id);
    setError(null);
    try {
      await userApi.revokeDevice(device.id);
      if (device.current) {
        await signOut();
      } else {
        await load();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke device session.');
    } finally {
      setRevokingId(null);
    }
  };

  const confirmDeleteAccount = () => {
    Alert.alert(
      'Delete Account',
      'Your profile, sessions, and learning access will be permanently closed. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Permanently',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setDeleting(true);
              try {
                await userApi.deleteAccount();
                await signOut();
              } catch (err) {
                setError(
                  err instanceof Error ? err.message : 'Unable to delete account right now.',
                );
              } finally {
                setDeleting(false);
              }
            })();
          },
        },
      ],
    );
  };

  if (loading) {
    return <LoadingView label="Loading active devices..." />;
  }

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      {error ? <Banner message={error} tone="destructive" /> : null}

      <Card>
        <Text style={[styles.title, { color: palette.foreground }]}>
          Signed-In Devices ({devices.length})
        </Text>
        <Text style={[styles.meta, { color: palette.mutedForeground }]}>
          Your account is bound to trusted devices. Revoke any device you no longer use.
        </Text>

        <View style={{ gap: spacing.sm }}>
          {devices.map((d) => {
            const label = d.label ?? 'Recognized Device';
            const isMobile = /android|iphone|ipad|mobile/i.test(label);
            return (
              <View
                key={d.id}
                style={[styles.deviceCard, { borderColor: palette.border, backgroundColor: palette.muted }]}
              >
                <View style={styles.deviceTop}>
                  {isMobile ? (
                    <Smartphone size={18} color={palette.primary} />
                  ) : (
                    <Laptop size={18} color={palette.primary} />
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.deviceName, { color: palette.foreground }]}>{label}</Text>
                    <Text style={[styles.meta, { color: palette.mutedForeground }]}>
                      Last active {formatDateTime(d.lastSeenAt)}
                    </Text>
                  </View>
                  {d.current ? <Badge label="This Device" tone="success" /> : null}
                </View>

                <AppButton
                  title={d.current ? 'Sign Out This Device' : 'Revoke Access'}
                  variant="outline"
                  loading={revokingId === d.id}
                  onPress={() => void handleRevoke(d)}
                />
              </View>
            );
          })}
        </View>
      </Card>

      <Card>
        <Text style={[styles.title, { color: palette.destructive }]}>Account Erasure</Text>
        <Text style={[styles.meta, { color: palette.mutedForeground }]}>
          Under the DPDP Act, you may permanently close your account and revoke all device access.
        </Text>
        <AppButton
          title="Delete My Account"
          variant="destructive"
          loading={deleting}
          icon={<Trash2 size={16} color={palette.destructiveForeground} />}
          onPress={confirmDeleteAccount}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
  },
  meta: {
    fontFamily: 'Inter_400Regular', fontSize: 13,
    lineHeight: 18,
  },
  deviceCard: {
    padding: spacing.sm,
    borderRadius: 12,
    borderWidth: 1,
    gap: spacing.sm,
  },
  deviceTop: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  deviceName: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
});
