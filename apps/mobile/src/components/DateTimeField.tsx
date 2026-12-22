import type * as PickerModule from '@react-native-community/datetimepicker';
import type { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { CalendarClock, X } from 'lucide-react-native';
import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { fonts, radii, typography, usePalette } from '../theme/tokens';
import { IST_TIME_ZONE, formatDateTime } from '../utils/format';
import { AppInput } from './ui';

type PickerLib = typeof PickerModule;

/**
 * The picker is a native module. An app binary built before it was added doesn't
 * contain it, and a static import would then crash the whole app at start-up
 * ("TurboModuleRegistry.getEnforcing: 'RNCDatePicker' could not be found").
 * Loading it here lets the field fall back to typed IST input until the app is rebuilt.
 */
const pickerLib: PickerLib | null = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@react-native-community/datetimepicker') as PickerLib;
  } catch {
    if (__DEV__) {
      console.warn(
        '[DateTimeField] Native date picker missing from this build; rebuild the app (pnpm --filter @obgyn/mobile android).',
      );
    }
    return null;
  }
})();

/**
 * Date + time field that always picks and shows Indian Standard Time, whatever the
 * phone's own time zone. `value` and `onChange` use ISO-8601 UTC strings (what the API
 * expects); an empty string means "not set".
 *
 * Android: the native date dialog, then the time dialog. iOS: an inline calendar and
 * time wheel that expand under the field (the field often sits inside a Modal already).
 */
interface DateTimeFieldProps {
  label: string;
  value: string;
  onChange: (iso: string) => void;
  /** Shows a clear button so the field can go back to "not set". */
  optional?: boolean;
  minimumDate?: Date;
  helper?: string;
  error?: string | null;
}

export function DateTimeField(props: DateTimeFieldProps) {
  return pickerLib ? <PickerField {...props} lib={pickerLib} /> : <TypedIstField {...props} />;
}

function PickerField({
  label,
  value,
  onChange,
  optional = false,
  minimumDate,
  helper = 'Indian Standard Time (IST)',
  error,
  lib,
}: DateTimeFieldProps & { lib: PickerLib }) {
  const { default: DateTimePicker, DateTimePickerAndroid } = lib;
  const palette = usePalette();
  const [iosOpen, setIosOpen] = useState(false);

  const parsed = value ? new Date(value) : null;
  const current = parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
  // Seed the picker with the current value, or the next whole hour.
  const seed = current ?? nextWholeHour();

  const commit = (date: Date) => {
    const clean = new Date(date);
    clean.setSeconds(0, 0);
    onChange(clean.toISOString());
  };

  const openAndroid = () => {
    DateTimePickerAndroid.open({
      value: seed,
      mode: 'date',
      timeZoneName: IST_TIME_ZONE,
      minimumDate,
      onChange: (event: DateTimePickerEvent, pickedDate?: Date) => {
        if (event.type !== 'set' || !pickedDate) return;
        DateTimePickerAndroid.open({
          value: pickedDate,
          mode: 'time',
          is24Hour: false,
          timeZoneName: IST_TIME_ZONE,
          onChange: (timeEvent: DateTimePickerEvent, pickedTime?: Date) => {
            if (timeEvent.type === 'set' && pickedTime) commit(pickedTime);
          },
        });
      },
    });
  };

  const onPress = () => {
    if (Platform.OS === 'android') openAndroid();
    else setIosOpen((open) => !open);
  };

  const borderColor = error ? palette.destructive : iosOpen ? palette.primary : palette.border;

  return (
    <View style={styles.group}>
      <Text style={[styles.label, { color: palette.foreground }]}>{label}</Text>
      <View style={styles.row}>
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${current ? formatDateTime(current) : 'not set'}`}
          accessibilityHint="Opens a date and time picker in Indian Standard Time"
          style={[styles.field, { backgroundColor: palette.card, borderColor }]}
        >
          <CalendarClock size={18} color={palette.primary} />
          <Text
            style={[
              styles.value,
              { color: current ? palette.foreground : palette.mutedForeground },
            ]}
            numberOfLines={1}
          >
            {current ? formatDateTime(current) : 'Select date and time'}
          </Text>
        </Pressable>
        {optional && current ? (
          <Pressable
            onPress={() => {
              setIosOpen(false);
              onChange('');
            }}
            accessibilityRole="button"
            accessibilityLabel={`Clear ${label}`}
            hitSlop={8}
            style={[styles.clear, { borderColor: palette.border, backgroundColor: palette.card }]}
          >
            <X size={16} color={palette.mutedForeground} />
          </Pressable>
        ) : null}
      </View>

      {Platform.OS === 'ios' && iosOpen ? (
        <View
          style={[styles.iosPanel, { backgroundColor: palette.card, borderColor: palette.border }]}
        >
          <DateTimePicker
            value={seed}
            mode="datetime"
            display="inline"
            timeZoneName={IST_TIME_ZONE}
            minimumDate={minimumDate}
            accentColor={palette.primary}
            themeVariant={palette.dark ? 'dark' : 'light'}
            onChange={(_event, date) => {
              if (date) commit(date);
            }}
          />
          <Pressable
            onPress={() => {
              if (!current) commit(seed);
              setIosOpen(false);
            }}
            accessibilityRole="button"
            style={[styles.done, { backgroundColor: palette.primary }]}
          >
            <Text style={[styles.doneText, { color: palette.primaryForeground }]}>Done</Text>
          </Pressable>
        </View>
      ) : null}

      {error ? (
        <Text style={[styles.helper, { color: palette.destructive }]}>{error}</Text>
      ) : helper ? (
        <Text style={[styles.helper, { color: palette.mutedForeground }]}>{helper}</Text>
      ) : null}
    </View>
  );
}

const IST_OFFSET_MS = 330 * 60 * 1000;
const TYPED_PATTERN = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})$/;

/** ISO (UTC) -> "2026-12-20 15:00" as IST wall-clock time. */
function toTypedIst(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())} ${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`;
}

/** "2026-12-20 15:00" read as IST -> ISO (UTC), or null if it isn't a real date and time. */
function fromTypedIst(text: string): string | null {
  const m = TYPED_PATTERN.exec(text.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const utc = Date.UTC(y, mo - 1, d, h, mi) - IST_OFFSET_MS;
  // Reject days that roll over into the next month (e.g. 31 Feb).
  const check = new Date(utc + IST_OFFSET_MS);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return new Date(utc).toISOString();
}

/** Fallback for builds without the native picker: type the date and time in IST. */
function TypedIstField({ label, value, onChange, optional = false, error }: DateTimeFieldProps) {
  const [text, setText] = useState(() => toTypedIst(value));
  const [touched, setTouched] = useState(false);
  const iso = fromTypedIst(text);
  const invalid = touched && text.trim() !== '' && !iso;
  return (
    <AppInput
      label={label}
      value={text}
      onChangeText={(next) => {
        setText(next);
        setTouched(true);
        const parsed = fromTypedIst(next);
        if (parsed) onChange(parsed);
        else if (optional && next.trim() === '') onChange('');
      }}
      placeholder="2026-12-20 15:00"
      keyboardType="numbers-and-punctuation"
      helper="Indian Standard Time (IST), 24-hour: YYYY-MM-DD HH:MM"
      error={error ?? (invalid ? 'Use YYYY-MM-DD HH:MM, e.g. 2026-12-20 15:00' : null)}
    />
  );
}

function nextWholeHour(): Date {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  return d;
}

const styles = StyleSheet.create({
  group: { gap: 6 },
  label: { ...typography.label },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: 46,
  },
  value: { flex: 1, fontFamily: fonts.regular, fontSize: 15, lineHeight: 20 },
  clear: {
    width: 46,
    height: 46,
    borderWidth: 1,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iosPanel: { borderWidth: 1, borderRadius: radii.lg, padding: 8, gap: 8 },
  done: {
    alignSelf: 'flex-end',
    borderRadius: radii.pill,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  doneText: { fontFamily: fonts.semibold, fontSize: 14 },
  helper: { ...typography.caption },
});
