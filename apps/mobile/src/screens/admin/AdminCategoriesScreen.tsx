import { CategoryInputSchema, slugify, type AdminCategory } from '@obgyn/types';
import { ArrowDown, ArrowUp, Edit2, FolderPlus, Trash2, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { adminApi } from '../../api/admin-endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import {
  AppButton,
  AppInput,
  Badge,
  Banner,
  Card,
  EmptyState,
  LoadingView,
  Screen,
} from '../../components/ui';
import { radii, usePalette } from '../../theme/tokens';

export function AdminCategoriesScreen() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<AdminCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminCategory | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [parentId, setParentId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      setItems(await adminApi.categories());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load categories.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const topLevel = useMemo(
    () => items.filter((c) => !c.parentId && c.id !== editing?.id),
    [editing?.id, items],
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setSlug('');
    setDescription('');
    setParentId(null);
    setModalOpen(true);
  };

  const openEdit = (cat: AdminCategory) => {
    setEditing(cat);
    setName(cat.name);
    setSlug(cat.slug);
    setDescription(cat.description ?? '');
    setParentId(cat.parentId);
    setModalOpen(true);
  };

  const save = async () => {
    setError(null);
    const parsed = CategoryInputSchema.safeParse({
      name: name.trim(),
      slug: slug.trim() || slugify(name.trim()),
      description: description.trim() || null,
      parentId,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid category fields.');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await adminApi.updateCategory(editing.id, parsed.data);
        setNotice(`Updated "${parsed.data.name}".`);
      } else {
        await adminApi.createCategory(parsed.data);
        setNotice(`Created "${parsed.data.name}".`);
      }
      setModalOpen(false);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save category.');
    } finally {
      setSaving(false);
    }
  };

  const move = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const reordered = [...items];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(target, 0, moved);
    setItems(reordered);
    try {
      const saved = await adminApi.reorderCategories({
        items: reordered.map((c, pos) => ({ id: c.id, parentId: c.parentId, position: pos })),
      });
      setItems(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reorder failed.');
      await load(true);
    }
  };

  const confirmDelete = (cat: AdminCategory) => {
    Alert.alert('Delete category?', `Delete "${cat.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await adminApi.deleteCategory(cat.id);
              setNotice(`Deleted "${cat.name}".`);
              await load(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Delete failed.');
            }
          })();
        },
      },
    ]);
  };

  if (loading && items.length === 0) return <LoadingView label="Loading categories…" />;

  const byId = new Map(items.map((c) => [c.id, c.name]));

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.topRow}>
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
          {items.length} {items.length === 1 ? 'category' : 'categories'}
        </Text>
        <AppButton
          title="New category"
          icon={<FolderPlus size={15} color={palette.primaryForeground} />}
          onPress={openCreate}
        />
      </View>

      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      {items.length === 0 ? (
        <EmptyState title="No categories yet" />
      ) : (
        items.map((cat, idx) => (
          <Card key={cat.id}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>
                  {cat.name}
                </Text>
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  /{cat.slug}
                  {cat.parentId ? ` · under ${byId.get(cat.parentId) ?? 'Parent'}` : ''}
                </Text>
              </View>
              <Badge label={`${cat.courseCount} courses`} tone="primary" />
            </View>
            {cat.description ? (
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>{cat.description}</Text>
            ) : null}

            <View style={styles.actionsRow}>
              <TouchableOpacity
                disabled={idx === 0}
                onPress={() => void move(idx, -1)}
                style={[styles.iconBtn, { borderColor: palette.border, opacity: idx === 0 ? 0.35 : 1 }]}
              >
                <ArrowUp size={15} color={palette.foreground} />
              </TouchableOpacity>
              <TouchableOpacity
                disabled={idx === items.length - 1}
                onPress={() => void move(idx, 1)}
                style={[
                  styles.iconBtn,
                  { borderColor: palette.border, opacity: idx === items.length - 1 ? 0.35 : 1 },
                ]}
              >
                <ArrowDown size={15} color={palette.foreground} />
              </TouchableOpacity>
              <AppButton
                title="Edit"
                variant="outline"
                icon={<Edit2 size={14} color={palette.primary} />}
                onPress={() => openEdit(cat)}
                style={{ flex: 1 }}
              />
              {cat.courseCount === 0 && cat.childCount === 0 ? (
                <TouchableOpacity
                  onPress={() => confirmDelete(cat)}
                  style={[styles.iconBtn, { borderColor: palette.destructive }]}
                >
                  <Trash2 size={15} color={palette.destructive} />
                </TouchableOpacity>
              ) : null}
            </View>
          </Card>
        ))
      )}

      <Modal visible={modalOpen} animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <View
          style={[
            styles.modalRoot,
            {
              backgroundColor: palette.background,
              paddingTop: insets.top + 8,
              paddingBottom: insets.bottom + 8,
            },
          ]}
        >
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>
              {editing ? 'Edit category' : 'New category'}
            </Text>
            <TouchableOpacity onPress={() => setModalOpen(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <AppInput label="Name *" value={name} onChangeText={setName} autoCapitalize="words" />
            <AppInput
              label="Slug (optional)"
              value={slug}
              onChangeText={setSlug}
              helper="Leave blank to generate from name"
            />
            <AppInput
              label="Description (optional)"
              value={description}
              onChangeText={setDescription}
              multiline
              autoCapitalize="sentences"
            />
            <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
              Parent category
            </Text>
            <View style={styles.parentWrap}>
              <TouchableOpacity
                onPress={() => setParentId(null)}
                style={[
                  styles.parentChip,
                  {
                    backgroundColor: parentId === null ? palette.primary : palette.muted,
                    borderColor: parentId === null ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color: parentId === null ? palette.primaryForeground : palette.foreground,
                    fontSize: 12,
                    fontFamily: 'Inter_600SemiBold',
                  }}
                >
                  Top-level
                </Text>
              </TouchableOpacity>
              {topLevel.map((p) => {
                const active = parentId === p.id;
                return (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => setParentId(p.id)}
                    style={[
                      styles.parentChip,
                      {
                        backgroundColor: active ? palette.primary : palette.muted,
                        borderColor: active ? palette.primary : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? palette.primaryForeground : palette.foreground,
                        fontSize: 12,
                        fontFamily: 'Inter_600SemiBold',
                      }}
                    >
                      {p.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <AppButton title={editing ? 'Save changes' : 'Create category'} loading={saving} onPress={save} />
          </AppScrollView>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalRoot: { flex: 1 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: { fontSize: 18, fontFamily: 'Inter_700Bold' },
  modalBody: { padding: 16, gap: 14, paddingBottom: 40 },
  parentWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  parentChip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 7 },
});
