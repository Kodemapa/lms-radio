import {
  LIVE_FORMATS,
  LIVE_LIMITS,
  LIVE_ZOOM_LINK_MAX,
  LiveClassInputSchema,
  parseZoomLink,
  type LiveClassSummary,
  type LiveFormat,
  type ZoomLinkInfo,
} from '@obgyn/types';
import { CheckCircle2, Link2, TriangleAlert, X } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { instructorApi } from '../../api/instructor-endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import { DateTimeField } from '../../components/DateTimeField';
import { SelectField } from '../../components/SelectField';
import { toast } from '../../components/Toast';
import { AppBackdrop, AppButton, AppInput } from '../../components/ui';
import { fonts, radii, spacing, typography, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';
import { FORMAT_HINT, FORMAT_LABEL, LINK_WARNINGS, LIVE, linkFound, liveErrorMessage, minutesLabel } from './liveText';
import { draftFrom, registrationInput, RegistrationSettingsFields } from './RegistrationSettingsFields';

const DURATIONS = [30, 45, 60, 90, 120, 180];

/** The next quarter hour at least 10 minutes away, for a new class (same as desktop). */
function defaultStart(): string {
  const d = new Date(Date.now() + 10 * 60_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  return d.toISOString();
}

export interface SchedulableCourse {
  id: string;
  title: string;
}

/**
 * Schedule a new live class or edit / reschedule one: the mobile version of the desktop
 * ScheduleDialog (apps/web/src/components/live/schedule-dialog.tsx). The instructor creates
 * the meeting or webinar in Zoom and pastes its link; "Check link" reads it from Zoom
 * (nothing in Zoom is changed) and fills in the title, time, length and type.
 */
export function ScheduleClassModal({
  courses,
  initialCourseId,
  existing,
  onClose,
  onSaved,
}: {
  /** Courses the person may schedule in (new classes only). */
  courses: SchedulableCourse[];
  initialCourseId?: string;
  existing: LiveClassSummary | null;
  onClose: () => void;
  onSaved: (saved: LiveClassSummary) => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [courseId, setCourseId] = useState(existing?.courseId ?? initialCourseId ?? courses[0]?.id ?? '');
  const [liveLessons, setLiveLessons] = useState<{ id: string; title: string }[]>([]);
  const [zoomLink, setZoomLink] = useState(existing?.zoomLink ?? '');
  const [linkInfo, setLinkInfo] = useState<ZoomLinkInfo | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [title, setTitle] = useState(existing?.title ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [startsAt, setStartsAt] = useState(() => existing?.startsAt ?? defaultStart());
  const [durationMin, setDurationMin] = useState(existing?.durationMin ?? 60);
  const [classFormat, setClassFormat] = useState<LiveFormat>(existing?.format ?? 'MEETING');
  const [lessonId, setLessonId] = useState(existing?.lessonId ?? '');
  const [completionText, setCompletionText] = useState(String(existing?.completionPercent ?? LIVE_LIMITS.defaultCompletionPercent));
  const [registration, setRegistration] = useState(() => draftFrom(existing));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const live = existing?.status === 'LIVE';
  const linkChanged = zoomLink.trim() !== (existing?.zoomLink ?? '');

  // The lesson picker needs the course's LIVE_CLASS lessons (as on desktop).
  useEffect(() => {
    if (!courseId) return;
    let active = true;
    setLiveLessons([]);
    void instructorApi
      .course(courseId)
      .then((course) => {
        if (!active) return;
        setLiveLessons(
          course.chapters.flatMap((c) =>
            c.lessons.filter((l) => l.kind === 'LIVE_CLASS').map((l) => ({ id: l.id, title: `${c.title} · ${l.title}` })),
          ),
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [courseId]);

  const changeCourse = (id: string) => {
    setCourseId(id);
    setLessonId('');
    setLinkInfo(null);
    setLinkError(null);
  };

  const changeZoomLink = (value: string) => {
    setZoomLink(value);
    setLinkInfo(null);
    setLinkError(null);
  };

  /** Reads the pasted link from Zoom and fills the form with what Zoom says. */
  const checkLink = async () => {
    setLinkError(null);
    setLinkInfo(null);
    if (!parseZoomLink(zoomLink)) {
      setLinkError(ZOOM_LINK_INVALID);
      return;
    }
    setChecking(true);
    try {
      const info = await instructorApi.checkZoomLink(courseId, zoomLink.trim());
      setLinkInfo(info);
      if (info.topic && !title.trim()) setTitle(info.topic.slice(0, LIVE_LIMITS.titleMax));
      if (!existing) setClassFormat(info.format);
      if (info.startsAt && new Date(info.startsAt).getTime() > Date.now() && !live) setStartsAt(info.startsAt);
      if (info.durationMin && info.durationMin >= LIVE_LIMITS.durationMinMin && info.durationMin <= LIVE_LIMITS.durationMinMax) {
        setDurationMin(info.durationMin);
      }
    } catch (err) {
      setLinkError(liveErrorMessage(err, 'Something went wrong. Try again.'));
    } finally {
      setChecking(false);
    }
  };

  const save = async () => {
    setError(null);
    if (!courseId) {
      setError('Select a course first.');
      return;
    }
    const completionPercent = Math.max(1, Math.min(100, Number(completionText) || 1));
    const parsed = LiveClassInputSchema.safeParse({
      // New classes always send the link; edits only when it changed.
      ...(zoomLink.trim() && (!existing || linkChanged) ? { zoomLink: zoomLink.trim() } : {}),
      title,
      description: description.trim() || null,
      startsAt,
      durationMin,
      // Meeting or webinar is chosen once, when scheduling (the host is booked for it).
      ...(existing ? {} : { format: classFormat }),
      lessonId: lessonId || null,
      completionPercent,
      ...registrationInput(registration),
    });
    if (!parsed.success) {
      const registrationIssue = parsed.error.issues.some((i) => String(i.path[0]).startsWith('registration'));
      const linkIssue = parsed.error.issues.some((i) => i.path[0] === 'zoomLink');
      setError(linkIssue ? ZOOM_LINK_INVALID : registrationIssue ? REGISTRATION_INVALID : LIVE.form.invalid);
      return;
    }
    setPending(true);
    try {
      const { registrationMode, registrationFields, registrationCapacity, registrationClosesAt } = parsed.data;
      // A live class keeps its start time and type.
      const body = live
        ? {
            ...(parsed.data.zoomLink ? { zoomLink: parsed.data.zoomLink } : {}),
            title: parsed.data.title,
            description: parsed.data.description,
            durationMin,
            lessonId: parsed.data.lessonId,
            completionPercent,
            registrationMode,
            registrationFields,
            registrationCapacity,
            registrationClosesAt,
          }
        : parsed.data;
      const saved = existing
        ? await instructorApi.updateLiveClass(existing.id, body)
        : await instructorApi.createLiveClass(courseId, parsed.data);
      toast.success(existing ? LIVE.toast.updated : LIVE.toast.scheduled);
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(liveErrorMessage(err, 'Something went wrong. Try again.'));
    } finally {
      setPending(false);
    }
  };

  const durations = [...new Set([...DURATIONS, durationMin])].sort((a, b) => a - b);
  const formatLocked = !!existing || (linkInfo !== null && !linkInfo.mock);
  const muted = { color: palette.mutedForeground };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={[styles.root, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
        <AppBackdrop />
        <View style={[styles.header, { borderBottomColor: palette.border }]}>
          <Text style={[styles.headerTitle, { color: palette.foreground }]} numberOfLines={1} accessibilityRole="header">
            {existing ? LIVE.form.editTitle : LIVE.form.newTitle}
          </Text>
          <TouchableOpacity onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
            <X size={20} color={palette.foreground} />
          </TouchableOpacity>
        </View>
        <AppScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={[styles.hint, muted]}>{LIVE.form.intro} Times are in Indian Standard Time (IST).</Text>

          {existing ? (
            <ReadOnlyField label={LIVE.form.course} value={existing.courseTitle} />
          ) : courses.length > 1 ? (
            <SelectField
              label={LIVE.form.course}
              value={courseId}
              options={courses.map((c) => ({ value: c.id, label: c.title }))}
              onSelect={changeCourse}
            />
          ) : courses[0] ? (
            <ReadOnlyField label={LIVE.form.course} value={courses[0].title} />
          ) : null}

          <AppInput
            label={LIVE.form.zoomLink}
            value={zoomLink}
            onChangeText={changeZoomLink}
            autoCapitalize="none"
            keyboardType="url"
            maxLength={LIVE_ZOOM_LINK_MAX}
            placeholder="https://us06web.zoom.us/j/…"
            helper={LIVE.form.zoomLinkHint}
            error={linkError}
          />
          {live ? null : (
            <AppButton
              title={checking ? LIVE.form.checkingLink : LIVE.form.checkLink}
              variant="outline"
              loading={checking}
              disabled={checking || !zoomLink.trim() || !courseId}
              icon={<Link2 size={14} color={palette.primary} />}
              onPress={() => void checkLink()}
            />
          )}
          {linkInfo ? (
            <View accessibilityLiveRegion="polite" style={[styles.linkInfo, { borderColor: palette.border, backgroundColor: palette.muted }]}>
              <View style={styles.row}>
                <CheckCircle2 size={16} color={palette.success} />
                <Text style={[styles.linkTitle, { color: palette.foreground }]}>{linkInfo.mock ? LIVE.form.linkMock : linkFound(linkInfo)}</Text>
              </View>
              {linkInfo.topic ? <Text style={[styles.hint, muted]}>{linkInfo.topic}</Text> : null}
              {linkInfo.startsAt ? <Text style={[styles.hint, muted]}>Zoom time: {formatDateTime(linkInfo.startsAt)}</Text> : null}
              {linkInfo.warnings.map((w) => (
                <View key={w} style={styles.row}>
                  <TriangleAlert size={14} color={palette.rating} />
                  <Text style={[styles.hint, { flex: 1, color: palette.rating }]}>{LINK_WARNINGS[w]}</Text>
                </View>
              ))}
            </View>
          ) : null}

          <AppInput label={LIVE.form.title} value={title} onChangeText={setTitle} autoCapitalize="sentences" maxLength={LIVE_LIMITS.titleMax} />
          <AppInput
            label={LIVE.form.description}
            value={description}
            onChangeText={setDescription}
            multiline
            autoCapitalize="sentences"
            maxLength={LIVE_LIMITS.descriptionMax}
          />

          {live ? (
            <ReadOnlyField label={LIVE.form.startsAt} value={formatDateTime(startsAt)} hint={LIVE.form.startFixedLive} />
          ) : (
            <DateTimeField label={LIVE.form.startsAt} value={startsAt} onChange={setStartsAt} minimumDate={new Date()} />
          )}

          <SelectField
            label={LIVE.form.duration}
            value={String(durationMin)}
            options={durations.map((m) => ({ value: String(m), label: minutesLabel(m) }))}
            onSelect={(v) => setDurationMin(Number(v))}
          />

          {formatLocked ? (
            <ReadOnlyField
              label={LIVE.form.format}
              value={FORMAT_LABEL[classFormat]}
              hint={existing ? LIVE.form.formatFixed : LIVE.form.formatFromZoom}
            />
          ) : (
            <View style={{ gap: 6 }}>
              <SelectField
                label={LIVE.form.format}
                value={classFormat}
                options={LIVE_FORMATS.map((f) => ({ value: f, label: FORMAT_LABEL[f] }))}
                onSelect={setClassFormat}
              />
              <Text style={[styles.hint, muted]}>{FORMAT_HINT[classFormat]}</Text>
            </View>
          )}

          <View style={{ gap: 6 }}>
            <SelectField
              label={LIVE.form.lesson}
              value={lessonId}
              options={[{ value: '', label: LIVE.form.noLesson }, ...liveLessons.map((l) => ({ value: l.id, label: l.title }))]}
              onSelect={setLessonId}
            />
            <Text style={[styles.hint, muted]}>{liveLessons.length ? LIVE.form.lessonHint : LIVE.form.noLiveLessons}</Text>
          </View>
          {lessonId ? (
            <AppInput
              label={LIVE.form.completion}
              value={completionText}
              onChangeText={(v) => setCompletionText(v.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              maxLength={3}
              helper={LIVE.form.completionHint}
            />
          ) : null}

          <RegistrationSettingsFields value={registration} onChange={setRegistration} />

          {error ? (
            <Text accessibilityRole="alert" style={[styles.error, { color: palette.destructive }]}>
              {error}
            </Text>
          ) : null}
          <View style={styles.footer}>
            <AppButton title={LIVE.form.cancel} variant="outline" onPress={onClose} style={{ flex: 1 }} />
            <AppButton
              title={existing ? LIVE.form.save : LIVE.form.schedule}
              loading={pending}
              disabled={pending}
              onPress={() => void save()}
              style={{ flex: 1 }}
            />
          </View>
        </AppScrollView>
      </View>
    </Modal>
  );
}

const ZOOM_LINK_INVALID = "That isn't a Zoom meeting or webinar link. Copy the invite link from Zoom (it looks like https://zoom.us/j/12345678901).";
const REGISTRATION_INVALID =
  'Check the registration settings: every question needs a label (at least 2 characters), choice questions need at least two different choices, and the seat limit must be a whole number.';

/** A field that can't be changed here, shown like an input. */
function ReadOnlyField({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const palette = usePalette();
  return (
    <View style={{ gap: 6 }}>
      <Text style={[styles.label, { color: palette.foreground }]}>{label}</Text>
      <View style={[styles.readOnly, { backgroundColor: palette.muted, borderColor: palette.border }]} accessible accessibilityLabel={`${label}: ${value}`}>
        <Text style={[styles.readOnlyText, { color: palette.foreground }]}>{value}</Text>
      </View>
      {hint ? <Text style={[styles.hint, { color: palette.mutedForeground }]}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { ...typography.heading, flex: 1 },
  close: { padding: 10 },
  body: { padding: 16, gap: 14, paddingBottom: 40 },
  hint: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  label: { fontFamily: fonts.semibold, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  linkInfo: { borderWidth: 1, borderRadius: radii.md, padding: 12, gap: 6 },
  linkTitle: { flex: 1, fontFamily: fonts.semibold, fontSize: 13 },
  readOnly: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 14, paddingVertical: 12 },
  readOnlyText: { fontFamily: fonts.regular, fontSize: 15 },
  error: { fontFamily: fonts.medium, fontSize: 13 },
  footer: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
});
