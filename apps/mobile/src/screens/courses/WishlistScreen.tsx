import { type CourseSummary } from '@obgyn/types';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { type NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useCallback, useState } from 'react';
import { userApi } from '../../api/endpoints';
import { CourseCard } from '../../components/CourseCard';
import { Banner, EmptyState, LoadingView, Screen } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { toast } from '../../components/Toast';

type Nav = NativeStackNavigationProp<AppStackParamList>;

export function WishlistScreen() {
  const navigation = useNavigation<Nav>();
  const [items, setItems] = useState<CourseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      setItems(await userApi.wishlist());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load wishlist.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load]),
  );

  const removeItem = async (courseId: string) => {
    const previous = items;
    setItems((prev) => prev.filter((c) => c.id !== courseId));
    try {
      await userApi.removeFromWishlist(courseId);
      toast.success('Removed from your wishlist.');
    } catch {
      setItems(previous);
      toast.error('Something went wrong. Please try again.');
    }
  };

  if (loading) return <LoadingView label="Loading wishlist…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      {error ? <Banner message={error} /> : null}
      {items.length === 0 ? (
        <EmptyState
          title="Wishlist is empty"
          subtitle="Tap the heart icon on any course to save it here."
        />
      ) : (
        items.map((course) => (
          <CourseCard
            key={course.id}
            course={course}
            wishlisted
            onToggleWishlist={() => void removeItem(course.id)}
            onPress={() => navigation.navigate('CourseDetail', { slug: course.slug })}
          />
        ))
      )}
    </Screen>
  );
}
