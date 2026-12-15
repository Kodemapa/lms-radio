import {
  COURSE_LEVELS,
  COURSE_SORTS,
  type CategoryNode,
  type CourseSort,
  type CourseSummary,
} from '@obgyn/types';
import { type RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RotateCcw, Search, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { catalogueApi, userApi } from '../../api/endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import { CourseCard } from '../../components/CourseCard';
import { Banner, EmptyState, LoadingView, Screen } from '../../components/ui';
import { type AppStackParamList, type MainTabParamList } from '../../navigation/types';
import { useResponsive } from '../../theme/responsive';
import { radii, usePalette } from '../../theme/tokens';

type Nav = NativeStackNavigationProp<AppStackParamList>;

const SORT_LABELS: Record<CourseSort, string> = {
  newest: 'Newest',
  popular: 'Popular',
  price_asc: 'Price ↑',
  price_desc: 'Price ↓',
  title: 'Title A–Z',
};

export function CatalogueScreen() {
  const palette = usePalette();
  const { scaleFont } = useResponsive();
  const navigation = useNavigation<Nav>();
  const route = useRoute<RouteProp<MainTabParamList, 'CoursesTab'>>();
  const [search, setSearch] = useState(route.params?.q ?? '');
  const [debounced, setDebounced] = useState(route.params?.q ?? '');
  const [categorySlug, setCategorySlug] = useState<string | undefined>(undefined);
  const [level, setLevel] = useState<string | undefined>(undefined);
  const [price, setPrice] = useState<'free' | 'paid' | undefined>(undefined);
  const [sort, setSort] = useState<CourseSort>('newest');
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
    } catch {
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

  if (loading) return <LoadingView label="Loading course catalogue…" />;

  return (
    <Screen edges={['top', 'left', 'right']} refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.titleRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.screenTitle, { color: palette.foreground, fontSize: scaleFont(22) }]}>
            Courses
          </Text>
          <Text style={{ color: palette.mutedForeground, fontSize: 12 }}>
            {total} {total === 1 ? 'course' : 'courses'} available
          </Text>
        </View>
        {hasFilters ? (
          <TouchableOpacity
            onPress={clearAll}
            style={[styles.clearAllBtn, { backgroundColor: palette.primaryLight, borderColor: palette.border }]}
          >
            <RotateCcw size={13} color={palette.primary} />
            <Text style={{ color: palette.primary, fontSize: 12, fontWeight: '700' }}>Reset</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={[styles.searchBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <Search size={18} color={palette.mutedForeground} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search fetal ultrasound, Doppler, biometry…"
          placeholderTextColor={palette.mutedForeground}
          style={[styles.searchInput, { color: palette.foreground }]}
        />
        {search.length > 0 ? (
          <TouchableOpacity onPress={() => setSearch('')} hitSlop={8}>
            <X size={16} color={palette.mutedForeground} />
          </TouchableOpacity>
        ) : null}
      </View>

      {categories.length > 0 ? (
        <AppScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipsScroll}
          contentContainerStyle={styles.chipsRow}
        >
          <FilterChip
            label="All topics"
            active={!categorySlug}
            onPress={() => setCategorySlug(undefined)}
          />
          {categories.map((cat) => (
            <FilterChip
              key={cat.id}
              label={`${cat.name} (${cat.courseCount})`}
              active={categorySlug === cat.slug}
              onPress={() => setCategorySlug(categorySlug === cat.slug ? undefined : cat.slug)}
            />
          ))}
        </AppScrollView>
      ) : null}

      <AppScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroll}
        contentContainerStyle={styles.chipsRow}
      >
        <FilterChip label="All levels" active={!level} onPress={() => setLevel(undefined)} />
        {COURSE_LEVELS.map((lvl) => (
          <FilterChip
            key={lvl}
            label={lvl}
            active={level === lvl}
            onPress={() => setLevel(level === lvl ? undefined : lvl)}
          />
        ))}
      </AppScrollView>

      {/* Price & Sort filter row matching desktop CourseFilterBar */}
      <AppScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroll}
        contentContainerStyle={styles.chipsRow}
      >
        <FilterChip label="All prices" active={!price} onPress={() => setPrice(undefined)} />
        <FilterChip
          label="Free"
          active={price === 'free'}
          onPress={() => setPrice(price === 'free' ? undefined : 'free')}
        />
        <FilterChip
          label="Paid"
          active={price === 'paid'}
          onPress={() => setPrice(price === 'paid' ? undefined : 'paid')}
        />
        {COURSE_SORTS.map((s) => (
          <FilterChip
            key={s}
            label={`Sort: ${SORT_LABELS[s]}`}
            active={sort === s}
            onPress={() => setSort(s)}
          />
        ))}
      </AppScrollView>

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

function FilterChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const palette = usePalette();
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: active ? palette.primary : palette.card,
          borderColor: active ? palette.primary : palette.border,
        },
      ]}
    >
      <Text
        style={{
          color: active ? palette.primaryForeground : palette.foreground,
          fontSize: 12,
          fontWeight: '700',
        }}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  screenTitle: { fontWeight: '800' },
  clearAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 14, paddingVertical: 4 },
  chipsScroll: { flexGrow: 0, flexShrink: 0 },
  chipsRow: { gap: 8, paddingVertical: 2 },
  chip: {
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
});
