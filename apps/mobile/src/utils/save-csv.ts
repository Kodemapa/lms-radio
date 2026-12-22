import { PermissionsAndroid, Platform } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';

export interface SavedCsv {
  /** File name actually written, e.g. `courses-20261222-111203.csv`. */
  fileName: string;
  /** Human-readable location shown in the confirmation message. */
  location: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Builds a unique, filesystem-safe CSV name: `<base>-YYYYMMDD-HHmmss.csv`.
 * The timestamp keeps successive downloads from overwriting each other.
 */
export function csvFileName(base: string, now = new Date()): string {
  const safe = base.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'export';
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${safe}-${stamp}.csv`;
}

async function ensureLegacyWritePermission(): Promise<void> {
  const perm = PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE;
  if (await PermissionsAndroid.check(perm)) return;
  const result = await PermissionsAndroid.request(perm, {
    title: 'Allow saving to Downloads',
    message: 'GIFS e-LMS needs storage access to save the CSV file in your Downloads folder.',
    buttonPositive: 'Allow',
    buttonNegative: 'Cancel',
  });
  if (result !== PermissionsAndroid.RESULTS.GRANTED) {
    throw new Error('Storage permission denied. The CSV could not be saved.');
  }
}

/**
 * Saves CSV text as a real `.csv` file without opening any share sheet.
 *
 * - Android 10+: inserted into the public Downloads collection via MediaStore
 *   (scoped storage, no permission needed).
 * - Android 9: written to the legacy Downloads folder after asking for
 *   WRITE_EXTERNAL_STORAGE, then media-scanned so file managers see it.
 * - iOS: written to the app's Documents folder, which is exposed in the Files
 *   app ("On My iPhone › GIFS e-LMS") via UIFileSharingEnabled.
 */
export async function saveCsvFile(baseName: string, csv: string): Promise<SavedCsv> {
  const fileName = csvFileName(baseName);
  // A UTF-8 BOM makes Excel/Sheets detect the encoding (names in Hindi etc.).
  const content = csv.startsWith('\uFEFF') ? csv : `\uFEFF${csv}`;
  const { fs } = ReactNativeBlobUtil;

  if (Platform.OS === 'android') {
    if (Number(Platform.Version) >= 29) {
      const tmpPath = `${fs.dirs.CacheDir}/${fileName}`;
      await fs.writeFile(tmpPath, content, 'utf8');
      try {
        await ReactNativeBlobUtil.MediaCollection.copyToMediaStore(
          { name: fileName, parentFolder: '', mimeType: 'text/csv' },
          'Download',
          tmpPath,
        );
      } finally {
        await fs.unlink(tmpPath).catch(() => undefined);
      }
    } else {
      await ensureLegacyWritePermission();
      const dest = `${fs.dirs.LegacyDownloadDir}/${fileName}`;
      await fs.writeFile(dest, content, 'utf8');
      await fs.scanFile([{ path: dest, mime: 'text/csv' }]).catch(() => undefined);
    }
    return { fileName, location: 'Downloads' };
  }

  const dest = `${fs.dirs.DocumentDir}/${fileName}`;
  await fs.writeFile(dest, content, 'utf8');
  return { fileName, location: 'Files › On My iPhone › GIFS e-LMS' };
}
