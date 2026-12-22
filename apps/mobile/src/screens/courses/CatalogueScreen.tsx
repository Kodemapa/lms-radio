import {
  COURSE_LEVELS,
  COURSE_SORTS,
  type CategoryNode,
  type CourseSort,
  type CourseSummary,
} from '@obgyn/types';
import { type RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Check, ChevronDown, RotateCcw, Search, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { catalogueApi, userApi } from '../../api/endpoints';
import { CourseCard } from '../../components/CourseCard';
import { Banner, EmptyState, LoadingView, Screen } from '../../components/ui';
import { MenuButton } from '../../navigation/AppDrawer';
import { type AppStackParamList, type MainTabParamList } from '../../navigation/types';
import { useResponsive } from '../../theme/responsive';
import { fonts, radii, softShadowStyle, spacing, typography, usePalette } from '../../theme/tokens';
import { toast } from '../../components/Toast';

type Nav = NativeStackNavigationProp<AppStackParamList>;
type PriceFilter = 'free' | 'paid';
type ActiveFilterMenu = 'topic' | 'level' | 'price' | 'sort' | null;

interface DropdownOption<T extends string> {
  value: T | undefined;
  label: string;
}

const LEVEL_LABELS: Record<(typeof COURSE_LEVELS)[number], string> = {
  BEGINNER: 'Beginner',
  INTERMEDIATE: 'Intermediate',
  ADVANCED: 'Advanced',
};

const SORT_LABELS: Record<CourseSort, string> = {
  newest: 'Newest',
  popular: 'Popular',
  price_asc: 'Price: Low to High',
  price_desc: 'Price: High to Low',
  title: 'Title A–Z',
};

function flattenCategoryOptions(
  nodes: CategoryNode[],
  depth = 0,
): DropdownOption<string>[] {
  return nodes.flatMap((cat) => [
    {
      value: cat.slug,
      label: `${depth > 0 ? `${'  '.repeat(depth)}↳ ` : ''}${cat.name} (${cat.courseCount})`,
    },
    ...flattenCategoryOptions(cat.children ?? [], depth + 1),
  ]);
}

export function CatalogueScreen() {
  const palette = usePalette();
  const { scaleFont, isCompact } = useResponsive();
  const navigation = useNavigation<Nav>();
  const route = useRoute<RouteProp<MainTabParamList, 'CoursesTab'>>();
  const [search, setSearch] = useState(route.params?.q ?? '');
  const [debounced, setDebounced] = useState(route.params?.q ?? '');
  const [categorySlug, setCategorySlug] = useState<string | undefined>(undefined);
  const [level, setLevel] = useState<string | undefined>(undefined);
  const [price, setPrice] = useState<PriceFilter | undefined>(undefined);
  const [sort, setSort] = useState<CourseSort>('newest');
  const [activeMenu, setActiveMenu] = useState<ActiveFilterMenu>(null);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [wishIds, setWishIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (route.params?.q !== undefined) {
      setSearch(route.params.q);
      setDebounced(route.params.q.trim());
    }
  }, [route.params?.q]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        setError(null);
        const [cats, list, wish] = await Promise.all([
          categories.length > 0 ? Promise.resolve(categories) : catalogueApi.categories(),
          catalogueApi.courses({
            search: debounced || undefined,
            category: categorySlug,
            level,
            price,
            sort,
            pageSize: 30,
          }),
          userApi.wishlistIds().catch(() => [] as string[]),
        ]);
        if (categories.length === 0) setCategories(cats);
        setCourses(list.items);
        setTotal(list.total);
        setWishIds(new Set(wish));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load courses.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [categories, categorySlug, debounced, level, price, sort],
  );

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load]),
  );

  const toggleWishlist = async (courseId: string) => {
    const currentlySaved = wishIds.has(courseId);
    setWishIds((prev) => {
      const next = new Set(prev);
      if (currentlySaved) next.delete(courseId);
      else next.add(courseId);
      return next;
    });
    try {
      if (currentlySaved) await userApi.removeFromWishlist(courseId);
      else await userApi.addToWishlist(courseId);
      if (currentlySaved) toast.success('Removed from your wishlist.');
      else toast.success('Added to your wishlist.');
    } catch {
      toast.error('Something went wrong. Please try again.');
      setWishIds((prev) => {
        const next = new Set(prev);
        if (currentlySaved) next.add(courseId);
        else next.delete(courseId);
        return next;
      });
    }
  };

  const hasFilters = Boolean(search.trim() || categorySlug || level || price || sort !== 'newest');

  const clearAll = () => {
    setSearch('');
    setDebounced('');
    setCategorySlug(undefined);
    setLevel(undefined);
    setPrice(undefined);
    setSort('newest');
  };

  const topicOptions = useMemo<DropdownOption<string>[]>(
    () => [{ value: undefined, label: 'All topics' }, ...flattenCategoryOptions(categories)],
    [categories],
  );

  const levelOptions = useMemo<DropdownOption<string>[]>(
    () => [
      { value: undefined, label: 'All levels' },
      ...COURSE_LEVELS.map((lvl) => ({ value: lvl, label: LEVEL_LABELS[lvl] })),
    ],
    [],
  );

  const priceOptions = useMemo<DropdownOption<PriceFilter>[]>(
    () => [
      { value: undefined, label: 'All prices' },
      { value: 'free', label: 'Free' },
      { value: 'paid', label: 'Paid' },
    ],
    [],
  );

  const sortOptions = useMemo<DropdownOption<CourseSort>[]>(
    () => COURSE_SORTS.map((s) => ({ value: s, label: SORT_LABELS[s] })),
    [],
  );

  const selectedTopicLabel =
    topicOptions.find((o) => o.value === categorySlug)?.label.trim() ?? 'All topics';
  const selectedLevelLabel =
    levelOptions.find((o) => o.value === level)?.label ?? 'All levels';
  const selectedPriceLabel =
    priceOptions.find((o) => o.value === price)?.label ?? 'All prices';
  const selectedSortLabel = SORT_LABELS[sort];

  if (loading) return <LoadingView label="Loading course catalogue…" />;

  return (
    <Screen edges={['top', 'left', 'right']} refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.titleRow}>
        <MenuButton />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.screenTitle, { color: palette.foreground, fontFamily: 'Inter_700Bold', fontSize: scaleFont(22) }]}>
            Courses
          </Text>
          <Text style={[styles.screenSubtitle, { color: palette.mutedForeground }]}>
            {total} {total === 1 ? 'course' : 'courses'} available
          </Text>
        </View>
        {hasFilters ? (
          <TouchableOpacity
            onPress={clearAll}
            style={[styles.clearAllBtn, { backgroundColor: palette.primaryLight, borderColor: palette.border }]}
          >
            <RotateCcw size={13} color={palette.primary} />
            <Text style={{ color: palette.primary, fontFamily: fonts.semibold, fontSize: 12.5 }}>Reset</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={[styles.searchBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <Search size={18} color={palette.mutedForeground} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search courses"
          returnKeyType="search"
          accessibilityLabel="Search courses"
          placeholderTextColor={palette.mutedForeground}
          style={[styles.searchInput, { color: palette.foreground }]}
        />
        {search.length > 0 ? (
          <TouchableOpacity onPress={() => setSearch('')} hitSlop={8}>
            <X size={16} color={palette.mutedForeground} />
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={[styles.filtersGrid, { gap: isCompact ? 8 : spacing.sm }]}>
        <View style={[styles.filterRow, { gap: isCompact ? 8 : spacing.sm }]}>
          <FilterDropdown
            label="Topics"
            displayValue={selectedTopicLabel}
            active={Boolean(categorySlug)}
            isOpen={activeMenu === 'topic'}
            options={topicOptions}
            selectedValue={categorySlug}
            onOpen={() => setActiveMenu('topic')}
            onClose={() => setActiveMenu(null)}
            onSelect={(val) => setCategorySlug(val)}
          />
          <FilterDropdown
            label="Levels"
            displayValue={selectedLevelLabel}
            active={Boolean(level)}
            isOpen={activeMenu === 'level'}
            options={levelOptions}
            selectedValue={level}
            onOpen={() => setActiveMenu('level')}
            onClose={() => setActiveMenu(null)}
            onSelect={(val) => setLevel(val)}
          />
        </View>
        <View style={[styles.filterRow, { gap: isCompact ? 8 : spacing.sm }]}>
          <FilterDropdown
            label="Prices"
            displayValue={selectedPriceLabel}
            active={Boolean(price)}
            isOpen={activeMenu === 'price'}
            options={priceOptions}
            selectedValue={price}
            onOpen={() => setActiveMenu('price')}
            onClose={() => setActiveMenu(null)}
            onSelect={(val) => setPrice(val)}
          />
          <FilterDropdown
            label="Sort"
            displayValue={selectedSortLabel}
            active={sort !== 'newest'}
            isOpen={activeMenu === 'sort'}
            options={sortOptions}
            selectedValue={sort}
            onOpen={() => setActiveMenu('sort')}
            onClose={() => setActiveMenu(null)}
            onSelect={(val) => {
              if (val) setSort(val);
            }}
          />
        </View>
      </View>

      {error ? <Banner message={error} /> : null}

      {courses.length === 0 ? (
        <EmptyState
          title="No matching courses"
          subtitle="Try clearing your search or filter selections."
        />
      ) : (
        courses.map((course) => (
          <CourseCard
            key={course.id}
            course={course}
            wishlisted={wishIds.has(course.id)}
            onToggleWishlist={() => void toggleWishlist(course.id)}
            onPress={() => navigation.navigate('CourseDetail', { slug: course.slug })}
          />
        ))
      )}
    </Screen>
  );
}

function FilterDropdown<T extends string>({
  label,
  displayValue,
  active,
  isOpen,
  options,
  selectedValue,
  onOpen,
  onClose,
  onSelect,
}: {
  label: string;
  displayValue: string;
  active: boolean;
  isOpen: boolean;
  options: DropdownOption<T>[];
  selectedValue: T | undefined;
  onOpen: () => void;
  onClose: () => void;
  onSelect: (value: T | undefined) => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { isCompact, scaleFont, height } = useResponsive();

  return (
    <>
      <TouchableOpacity
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${displayValue}`}
        onPress={onOpen}
        style={[
          styles.dropdownTrigger,
          softShadowStyle(palette, false),
          {
            backgroundColor: active ? palette.primaryLight : palette.card,
            borderColor: active ? palette.primary : palette.border,
            paddingHorizontal: isCompact ? 10 : 12,
            paddingVertical: isCompact ? 8 : 10,
          },
        ]}
      >
        <View style={styles.dropdownTextWrap}>
          <Text
            style={[
              styles.dropdownLabel,
              { color: active ? palette.primary : palette.mutedForeground },
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>
          <Text
            style={[
              styles.dropdownValue,
              {
                color: active ? palette.primary : palette.foreground,
                fontFamily: 'Inter_700Bold', fontSize: scaleFont(13),
              },
            ]}
            numberOfLines={1}
          >
            {displayValue}
          </Text>
        </View>
        <ChevronDown
          size={16}
          color={active ? palette.primary : palette.mutedForeground}
        />
      </TouchableOpacity>

      <Modal
        visible={isOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={onClose}
      >
        <Pressable style={styles.modalBackdrop} onPress={onClose}>
          <Pressable
            onPress={() => undefined}
            style={[
              styles.modalSheet,
              softShadowStyle(palette, true),
              {
                backgroundColor: palette.card,
                borderColor: palette.border,
                paddingBottom: Math.max(insets.bottom, spacing.md),
                maxHeight: Math.round(height * 0.65),
              },
            ]}
          >
            <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
              <Text style={[styles.modalTitle, { color: palette.foreground }]}>
                Select {label}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Close ${label} menu`}
                onPress={onClose}
                hitSlop={8}
                style={styles.modalCloseBtn}
              >
                <X size={18} color={palette.mutedForeground} />
              </TouchableOpacity>
            </View>

            <ScrollView
              bounces={false}
              showsVerticalScrollIndicator
              contentContainerStyle={styles.modalList}
            >
              {options.map((opt) => {
                const selected = opt.value === selectedValue;
                return (
                  <TouchableOpacity
                    key={opt.value ?? '__all__'}
                    activeOpacity={0.75}
                    onPress={() => {
                      onSelect(opt.value);
                      onClose();
                    }}
                    style={[
                      styles.modalOption,
                      {
                        backgroundColor: selected ? palette.primaryLight : 'transparent',
                        borderColor: selected ? palette.primary : 'transparent',
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.modalOptionText,
                        {
                          color: selected ? palette.primary : palette.foreground,
                          fontFamily: selected ? fonts.semibold : fonts.regular,
                        },
                      ]}
                    >
                      {opt.label}
                    </Text>
                    {selected ? <Check size={16} color={palette.primary} /> : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  screenTitle: { ...typography.pageTitle },
  screenSubtitle: { ...typography.bodyMuted, marginTop: 2 },
  clearAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    minHeight: 46,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.regular,
    fontSize: 14.5,
    paddingVertical: 8,
  },
  filtersGrid: { width: '100%' },
  filterRow: { flexDirection: 'row', width: '100%' },
  dropdownTrigger: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: radii.md,
  },
  dropdownTextWrap: { flex: 1, minWidth: 0, gap: 2 },
  dropdownLabel: { fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 15 },
  dropdownValue: { fontFamily: fonts.semibold, lineHeight: 19 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(23, 18, 29, 0.45)',
    justifyContent: 'flex-end',
    padding: spacing.sm,
  },
  modalSheet: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  modalTitle: { ...typography.subheading },
  modalCloseBtn: { padding: 4 },
  modalList: { padding: spacing.sm, gap: 4 },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  modalOptionText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 14.5, lineHeight: 20 },
});
