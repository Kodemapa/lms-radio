import { type SignedMediaUrl } from '@obgyn/types';
import { CheckCircle2, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import Pdf, { type PdfRef } from 'react-native-pdf';
import { learningApi, mediaApi } from '../../api/endpoints';
import { NestedScrollArea } from '../../components/AppScrollView';
import { ProtectedSurface } from '../../components/ProtectedSurface';
import { AppButton, Badge, Banner, LoadingView } from '../../components/ui';
import { spacing, usePalette } from '../../theme/tokens';

interface Props {
  lessonId: string;
  assetId: string;
  enrolled: boolean;
  completed: boolean;
  onCompletedChange: (completed: boolean) => void;
}

export function PdfViewerView({
  lessonId,
  assetId,
  enrolled,
  completed,
  onCompletedChange,
}: Props) {
  const palette = usePalette();
  const { height } = useWindowDimensions();
  const pdfHeight = Math.min(540, Math.max(300, Math.round(height * 0.54)));
  const pdfRef = useRef<PdfRef | null>(null);
  const tempPathRef = useRef<string | null>(null);

  const [signed, setSigned] = useState<SignedMediaUrl | null>(null);
  const [localUri, setLocalUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [completing, setCompleting] = useState(false);

  const cleanupTemp = useCallback(async () => {
    const path = tempPathRef.current;
    tempPathRef.current = null;
    if (!path) return;
    try {
      const exists = await ReactNativeBlobUtil.fs.exists(path);
      if (exists) await ReactNativeBlobUtil.fs.unlink(path);
    } catch {
      // Best-effort cleanup of app-private cache file
    }
  }, []);

  const loadPdf = useCallback(async () => {
    setLoading(true);
    setError(null);
    await cleanupTemp();
    try {
      const urlData = await mediaApi.signedUrl(assetId);
      setSigned(urlData);
      const targetPath = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/elms-${assetId}-${Date.now()}.pdf`;
      const res = await ReactNativeBlobUtil.config({
        fileCache: true,
        path: targetPath,
      }).fetch('GET', urlData.url);
      const savedPath = res.path();
      tempPathRef.current = savedPath;
      setLocalUri(`file://${savedPath}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load protected PDF document.');
    } finally {
      setLoading(false);
    }
  }, [assetId, cleanupTemp]);

  useEffect(() => {
    void loadPdf();
    return () => {
      void cleanupTemp();
    };
  }, [cleanupTemp, loadPdf]);

  const markComplete = useCallback(async () => {
    if (!enrolled || completed || completing) return;
    setCompleting(true);
    try {
      await learningApi.updateProgress(lessonId, { completed: true });
      onCompletedChange(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update lesson completion.');
    } finally {
      setCompleting(false);
    }
  }, [completed, completing, enrolled, lessonId, onCompletedChange]);

  const goToPage = (nextPage: number) => {
    if (totalPages <= 0) return;
    const bounded = Math.max(1, Math.min(totalPages, nextPage));
    setPage(bounded);
    pdfRef.current?.setPage(bounded);
  };

  if (loading) {
    return <LoadingView label="Downloading protected PDF to secure cache..." />;
  }

  return (
    <View style={{ gap: spacing.md }}>
      {error ? <Banner message={error} tone="destructive" /> : null}

      <View style={styles.toolbar}>
        <Badge
          label={totalPages > 0 ? `Page ${page} of ${totalPages}` : 'Protected PDF'}
          tone="primary"
        />
        <View style={styles.pageControls}>
          <TouchableOpacity
            onPress={() => goToPage(page - 1)}
            disabled={page <= 1}
            style={[styles.iconBtn, { borderColor: palette.border, opacity: page <= 1 ? 0.45 : 1 }]}
          >
            <ChevronLeft size={18} color={palette.foreground} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => goToPage(page + 1)}
            disabled={totalPages === 0 || page >= totalPages}
            style={[
              styles.iconBtn,
              {
                borderColor: palette.border,
                opacity: totalPages === 0 || page >= totalPages ? 0.45 : 1,
              },
            ]}
          >
            <ChevronRight size={18} color={palette.foreground} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => void loadPdf()}
            style={[styles.iconBtn, { borderColor: palette.border }]}
          >
            <RefreshCw size={16} color={palette.primary} />
          </TouchableOpacity>
        </View>
      </View>

      {localUri ? (
        <ProtectedSurface watermark={signed?.watermark} style={[styles.pdfBox, { height: pdfHeight }]}>
          <NestedScrollArea style={styles.pdf}>
            <Pdf
              ref={pdfRef}
              source={{ uri: localUri, cache: false }}
              style={[styles.pdf, { backgroundColor: palette.muted }]}
              enableAntialiasing
              fitPolicy={0}
              onLoadComplete={(pages) => {
                setTotalPages(pages);
                if (pages === 1 && enrolled && !completed) {
                  void markComplete();
                }
              }}
              onPageChanged={(current, count) => {
                setPage(current);
                setTotalPages(count);
                if (count > 0 && current >= count && enrolled && !completed) {
                  void markComplete();
                }
              }}
              onError={(pdfErr) => {
                setError(pdfErr instanceof Error ? pdfErr.message : 'PDF rendering error.');
              }}
            />
          </NestedScrollArea>
        </ProtectedSurface>
      ) : null}

      {enrolled ? (
        <AppButton
          title={completed ? 'Lesson Completed' : 'Mark Document Complete'}
          variant={completed ? 'secondary' : 'primary'}
          disabled={completed}
          loading={completing}
          onPress={() => void markComplete()}
          icon={
            <CheckCircle2
              size={16}
              color={completed ? palette.success : palette.primaryForeground}
            />
          }
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  pageControls: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfBox: {
    borderRadius: 12,
  },
  pdf: {
    flex: 1,
    width: '100%',
  },
});
