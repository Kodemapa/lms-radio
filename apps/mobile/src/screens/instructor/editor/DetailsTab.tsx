import {
  COURSE_LEVELS,
  CourseDetailsInputSchema,
  type CategoryNode,
  type CourseLevel,
  type InstructorCourse,
} from '@obgyn/types';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { ChevronDown, ChevronRight, Film, Image as ImageIcon, Plus, Trash2, X } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { catalogueApi } from '../../../api/endpoints';
import { instructorApi, uploadInstructorFile } from '../../../api/instructor-endpoints';
import { CourseThumbnail } from '../../../components/CourseThumbnail';
import { AppButton, AppInput, Card } from '../../../components/ui';
import { radii, usePalette } from '../../../theme/tokens';

const LEVEL_LABELS: Record<CourseLevel, string> = {
  BEGINNER: 'Beginner',
  INTERMEDIATE: 'Intermediate',
  ADVANCED: 'Advanced',
};

function flattenCategories(nodes: CategoryNode[], depth = 0): { id: string; label: string }[] {
  return nodes.flatMap((node) => [
    { id: node.id, label: `${depth > 0 ? '  '.repeat(depth) + '↳ ' : ''}${node.name}` },
    ...flattenCategories(node.children, depth + 1),
  ]);
}

export function DetailsTab({
  course,
  locked,
  onSaved,
  onNotice,
  onError,
}: {
  course: InstructorCourse;
  locked: boolean;
  onSaved: (next: InstructorCourse) => void;
  onNotice: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();

  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [title, setTitle] = useState(course.title);
  const [shortDesc, setShortDesc] = useState(course.shortDescription);
  const [description, setDescription] = useState(course.description);
  const [categoryId, setCategoryId] = useState<string | null>(course.categoryId);
  const [level, setLevel] = useState<CourseLevel>(course.level);
  // Desktop course editor presents English as the sole active course language.
  const [language, setLanguage] = useState(course.language || 'en');
  const [sequentialAccess, setSequentialAccess] = useState(course.sequentialAccess);
  const [thumbnailAssetId, setThumbnailAssetId] = useState<string | null>(course.thumbnailAssetId);
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(course.previewAssetId);
  const [learnings, setLearnings] = useState<string[]>(course.learnings);
  const [requirements, setRequirements] = useState<string[]>(course.requirements);
  const [tags, setTags] = useState<string[]>(course.tags);
  const [seoOpen, setSeoOpen] = useState(false);
  const [metaTitle, setMetaTitle] = useState(course.metaTitle ?? '');
  const [metaDesc, setMetaDesc] = useState(course.metaDescription ?? '');
  const [metaKeywords, setMetaKeywords] = useState(course.metaKeywords ?? '');
  const [saving, setSaving] = useState(false);
  const [uploadingThumb, setUploadingThumb] = useState(false);
  const [uploadingPrev, setUploadingPrev] = useState(false);

  useEffect(() => {
    void catalogueApi.categories().then(setCategories).catch(() => undefined);
  }, []);

  const flatCategories = flattenCategories(categories);

  const pickThumbnail = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      onError('Photo library permission is required to upload a cover image.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    setUploadingThumb(true);
    onError(null);
    try {
      const id = await uploadInstructorFile({
        uri: asset.uri,
        fileName: asset.fileName ?? 'thumbnail.jpg',
        mimeType: asset.mimeType ?? 'image/jpeg',
        sizeBytes: asset.fileSize ?? 1,
        kind: 'IMAGE',
        deidentified: true,
      });
      setThumbnailAssetId(id);
      onNotice('Course thumbnail uploaded. Save details to continue.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Thumbnail upload failed.');
    } finally {
      setUploadingThumb(false);
    }
  };

  const pickPreviewVideo = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['video/mp4', 'video/webm'],
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    setUploadingPrev(true);
    onError(null);
    try {
      const id = await uploadInstructorFile({
        uri: asset.uri,
        fileName: asset.name ?? 'preview.mp4',
        mimeType: asset.mimeType ?? 'video/mp4',
        sizeBytes: asset.size ?? 1,
        kind: 'VIDEO',
        deidentified: true,
      });
      setPreviewAssetId(id);
      onNotice('Preview video uploaded. Save details to continue.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Preview video upload failed.');
    } finally {
      setUploadingPrev(false);
    }
  };

  const save = async () => {
    onError(null);
    onNotice(null);
    const parsed = CourseDetailsInputSchema.safeParse({
      title: title.trim(),
      shortDescription: shortDesc.trim(),
      description: description.trim(),
      categoryId,
      level,
      language,
      tags: tags.map((t) => t.trim()).filter(Boolean),
      learnings: learnings.map((l) => l.trim()).filter(Boolean),
      requirements: requirements.map((r) => r.trim()).filter(Boolean),
      sequentialAccess,
      thumbnailAssetId,
      previewAssetId,
      metaTitle: metaTitle.trim() || null,
      metaDescription: metaDesc.trim() || null,
      metaKeywords: metaKeywords.trim() || null,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Please check the course details.');
      return;
    }
    setSaving(true);
    try {
      const updated = await instructorApi.updateDetails(course.id, parsed.data);
      onNotice('Course details saved.');
      onSaved(updated);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save details.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <Card>
        <AppInput label="Title *" value={title} onChangeText={setTitle} autoCapitalize="sentences" />
        <AppInput
          label="Short description"
          value={shortDesc}
          onChangeText={setShortDesc}
          multiline
          autoCapitalize="sentences"
          helper={`Shown on course cards and search results (${shortDesc.length}/300)`}
        />

        <Text style={[styles.label, { color: palette.foreground }]}>Category</Text>
        <View style={styles.chipsWrap}>
          <TouchableOpacity
            disabled={locked}
            onPress={() => setCategoryId(null)}
            style={[
              styles.chip,
              {
                backgroundColor: categoryId === null ? palette.primary : palette.muted,
                borderColor: categoryId === null ? palette.primary : palette.border,
              },
            ]}
          >
            <Text style={{ color: categoryId === null ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
              Select a category
            </Text>
          </TouchableOpacity>
          {flatCategories.map((c) => {
            const active = categoryId === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                disabled={locked}
                onPress={() => setCategoryId(active ? null : c.id)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? palette.primary : palette.muted,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text style={{ color: active ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                  {c.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={[styles.label, { color: palette.foreground }]}>Level *</Text>
        <View style={styles.chipsWrap}>
          {COURSE_LEVELS.map((lvl) => {
            const active = level === lvl;
            return (
              <TouchableOpacity
                key={lvl}
                disabled={locked}
                onPress={() => setLevel(lvl)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? palette.primary : palette.muted,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text style={{ color: active ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                  {LEVEL_LABELS[lvl]}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={[styles.label, { color: palette.foreground }]}>Language *</Text>
        <View style={styles.chipsWrap}>
          <TouchableOpacity
            disabled={locked}
            onPress={() => setLanguage('en')}
            style={[
              styles.chip,
              {
                backgroundColor: language === 'en' ? palette.primary : palette.muted,
                borderColor: language === 'en' ? palette.primary : palette.border,
              },
            ]}
          >
            <Text style={{ color: language === 'en' ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
              English
            </Text>
          </TouchableOpacity>
          {language !== 'en' ? (
            <View
              style={[
                styles.chip,
                { backgroundColor: palette.muted, borderColor: palette.border },
              ]}
            >
              <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                Legacy ({language.toUpperCase()}) — tap English to switch
              </Text>
            </View>
          ) : null}
        </View>

        <AppInput
          label="Description"
          value={description}
          onChangeText={setDescription}
          multiline
          autoCapitalize="sentences"
        />
      </Card>

      <StringListCard
        title="Tags"
        items={tags}
        onChange={setTags}
        placeholder="e.g. Doppler"
        editable={!locked}
      />
      <StringListCard
        title="What learners will learn"
        items={learnings}
        onChange={setLearnings}
        placeholder="Add a learning outcome"
        editable={!locked}
      />
      <StringListCard
        title="Requirements"
        items={requirements}
        onChange={setRequirements}
        placeholder="Add a prerequisite"
        editable={!locked}
      />

      <Card>
        <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>
          Course thumbnail & preview video
        </Text>
        <CourseThumbnail slug={course.slug} title={title || course.title} thumbnailAssetId={thumbnailAssetId} compact />
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
          JPG, PNG or WebP, up to 5 MB. 16:9 works best.
        </Text>
        {!locked ? (
          <View style={styles.uploadRow}>
            <AppButton
              title={uploadingThumb ? 'Uploading…' : thumbnailAssetId ? 'Replace thumbnail' : 'Upload thumbnail'}
              variant="secondary"
              icon={<ImageIcon size={14} color={palette.primary} />}
              loading={uploadingThumb}
              onPress={() => void pickThumbnail()}
              style={{ flex: 1 }}
            />
            {thumbnailAssetId ? (
              <AppButton
                title="Remove"
                variant="outline"
                icon={<Trash2 size={14} color={palette.destructive} />}
                onPress={() => setThumbnailAssetId(null)}
              />
            ) : null}
          </View>
        ) : null}

        <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold', marginTop: 4 }}>
          Course preview video (optional)
        </Text>
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
          MP4 or WebM. Signed-in visitors can watch it before enrolling.
          {previewAssetId ? ' (Preview ready)' : ''}
        </Text>
        {!locked ? (
          <View style={styles.uploadRow}>
            <AppButton
              title={uploadingPrev ? 'Uploading…' : previewAssetId ? 'Replace preview' : 'Upload preview'}
              variant="outline"
              icon={<Film size={14} color={palette.primary} />}
              loading={uploadingPrev}
              onPress={() => void pickPreviewVideo()}
              style={{ flex: 1 }}
            />
            {previewAssetId ? (
              <AppButton
                title="Remove"
                variant="outline"
                icon={<Trash2 size={14} color={palette.destructive} />}
                onPress={() => setPreviewAssetId(null)}
              />
            ) : null}
          </View>
        ) : null}

        <View style={styles.switchRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>Sequential access</Text>
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              Learners must complete lessons in order.
            </Text>
          </View>
          <Switch value={sequentialAccess} onValueChange={setSequentialAccess} disabled={locked} />
        </View>
      </Card>

      <Card>
        <TouchableOpacity onPress={() => setSeoOpen((v) => !v)} style={styles.seoToggle}>
          <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>
            Search engine settings
          </Text>
          {seoOpen ? (
            <ChevronDown size={18} color={palette.mutedForeground} />
          ) : (
            <ChevronRight size={18} color={palette.mutedForeground} />
          )}
        </TouchableOpacity>
        {seoOpen ? (
          <>
            <AppInput label="Meta title" value={metaTitle} onChangeText={setMetaTitle} helper="Up to 70 characters" />
            <AppInput label="Meta description" value={metaDesc} onChangeText={setMetaDesc} multiline helper="Up to 160 characters" />
            <AppInput label="Meta keywords" value={metaKeywords} onChangeText={setMetaKeywords} helper="Up to 200 characters" />
          </>
        ) : null}
      </Card>

      {!locked ? (
        <AppButton title="Save and continue" loading={saving} onPress={() => void save()} />
      ) : null}
    </View>
  );
}

function StringListCard({
  title,
  items,
  onChange,
  placeholder,
  editable,
}: {
  title: string;
  items: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  editable: boolean;
}) {
  const palette = usePalette();
  const [draft, setDraft] = useState('');

  const add = () => {
    if (!draft.trim()) return;
    onChange([...items, draft.trim()]);
    setDraft('');
  };

  return (
    <Card>
      <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>{title}</Text>
      {items.map((item, idx) => (
        <View key={idx} style={[styles.listItem, { backgroundColor: palette.muted, borderColor: palette.border }]}>
          <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, flex: 1 }}>{item}</Text>
          {editable ? (
            <TouchableOpacity onPress={() => onChange(items.filter((_, i) => i !== idx))} hitSlop={8}>
              <X size={15} color={palette.destructive} />
            </TouchableOpacity>
          ) : null}
        </View>
      ))}
      {editable ? (
        <View style={styles.addRow}>
          <View style={{ flex: 1 }}>
            <AppInput label="" value={draft} onChangeText={setDraft} placeholder={placeholder} autoCapitalize="sentences" />
          </View>
          <AppButton title="Add" variant="secondary" icon={<Plus size={14} color={palette.primary} />} onPress={add} />
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  uploadRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  label: { fontSize: 13, fontFamily: 'Inter_600SemiBold' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 7 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 4 },
  seoToggle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: radii.md, padding: 10 },
  addRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
});
