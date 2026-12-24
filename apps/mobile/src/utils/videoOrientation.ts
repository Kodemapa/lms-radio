import { requireOptionalNativeModule } from 'expo';

/**
 * Turns the screen sideways while a landscape video is full screen, so the video fills it even
 * when the phone's auto-rotate is off. Builds made before expo-screen-orientation was added
 * don't have the native module: there, full screen follows the phone's own rotation.
 */
const hasNative = requireOptionalNativeModule('ExpoScreenOrientation') !== null;

/** Lock and unlock run in order, so a quick enter/exit never leaves the app stuck sideways. */
let queue: Promise<void> = Promise.resolve();

function run(action: 'lock' | 'unlock'): void {
  if (!hasNative) return;
  queue = queue
    .then(async () => {
      const ScreenOrientation = await import('expo-screen-orientation');
      if (action === 'lock') {
        await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
      } else {
        await ScreenOrientation.unlockAsync();
      }
    })
    .catch(() => {
      // Not supported here (some tablets): the video still fits the screen as it is.
    });
}

/** Returns the function that gives rotation back to the phone. */
export function holdLandscape(): () => void {
  run('lock');
  return () => run('unlock');
}
