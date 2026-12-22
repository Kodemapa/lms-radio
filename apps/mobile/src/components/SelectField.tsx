import { Check, ChevronDown, X } from 'lucide-react-native';
import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts, radii, softShadowStyle, spacing, typography, usePalette } from '../theme/tokens';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

/**
 * A single-choice dropdown: a field that opens a bottom sheet of options and
 * closes as soon as one is picked. Styled like AppInput and the Courses filter
 * sheet so it matches the rest of the app in light and dark themes.
 */
export function SelectField<T extends string>({
  label,
  value,
  options,
  onSelect,
  placeholder = 'Select an option',
  style,
}: {
  label: string;
  value: T | null | undefined;
  options: ReadonlyArray<SelectOption<T>>;
  onSelect: (value: T) => void;
  placeholder?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const selected = options.find((opt) => opt.value === value);

  return (
    <View style={[styles.fieldGroup, style]}>
      <Text style={[styles.label, { color: palette.foreground }]}>{label}</Text>
      <TouchableOpacity
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected ? selected.label : placeholder}`}
        accessibilityHint="Opens a list of options"
        onPress={() => setOpen(true)}
        style={[styles.trigger, { backgroundColor: palette.card, borderColor: palette.border }]}
      >
        <Text
          numberOfLines={1}
          style={[
            styles.triggerText,
            { color: selected ? palette.foreground : palette.mutedForeground },
          ]}
        >
          {selected ? selected.label : placeholder}
        </Text>
        <ChevronDown size={18} color={palette.mutedForeground} />
      </TouchableOpacity>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setOpen(false)}
      >
        <Pressable
          style={[styles.backdrop, { paddingBottom: spacing.sm + insets.bottom }]}
          onPress={() => setOpen(false)}
          accessibilityLabel={`Close ${label} list`}
        >
          <Pressable
            onPress={() => undefined}
            style={[
              styles.sheet,
              softShadowStyle(palette, true),
              {
                backgroundColor: palette.card,
                borderColor: palette.border,
                maxHeight: Math.round(height * 0.65),
              },
            ]}
          >
            <View style={[styles.sheetHeader, { borderBottomColor: palette.border }]}>
              <Text style={[styles.sheetTitle, { color: palette.foreground }]}>{label}</Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Close ${label} list`}
                onPress={() => setOpen(false)}
                hitSlop={8}
                style={styles.closeBtn}
              >
                <X size={18} color={palette.mutedForeground} />
              </TouchableOpacity>
            </View>
            <ScrollView bounces={false} contentContainerStyle={styles.list}>
              {options.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => {
                      setOpen(false);
                      onSelect(opt.value);
                    }}
                    style={[
                      styles.option,
                      {
                        backgroundColor: isSelected ? palette.primaryLight : 'transparent',
                        borderColor: isSelected ? palette.primary : 'transparent',
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.optionText,
                        {
                          color: isSelected ? palette.primary : palette.foreground,
                          fontFamily: isSelected ? fonts.semibold : fonts.regular,
                        },
                      ]}
                    >
                      {opt.label}
                    </Text>
                    {isSelected ? <Check size={16} color={palette.primary} /> : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  fieldGroup: { gap: 6 },
  label: { ...typography.label },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: 46,
  },
  triggerText: { flex: 1, minWidth: 0, fontFamily: fonts.regular, fontSize: 15, lineHeight: 20 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(23, 18, 29, 0.45)',
    justifyContent: 'flex-end',
    padding: spacing.sm,
  },
  sheet: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  sheetTitle: { ...typography.subheading },
  closeBtn: { padding: 4 },
  list: { padding: spacing.sm, gap: 4 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  optionText: { flex: 1, fontSize: 14.5, lineHeight: 20 },
});
