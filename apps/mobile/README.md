# @obgyn/mobile

React Native via Expo SDK 54 with a **dev client** (Expo Go can't load our native
modules). `expo-screen-capture` enables capture blocking app-wide.

```bash
pnpm --filter @obgyn/mobile prebuild   # generate android/ and ios/
pnpm --filter @obgyn/mobile android    # or: ios
```

## Local Android development

```bash
pnpm --filter @obgyn/api dev           # terminal 1: the API on port 4000
pnpm --filter @obgyn/mobile start      # terminal 2: Metro, for an installed dev client
```

`start` and `android` go through `scripts/dev-android.mjs`. It warns if the API isn't
running, then uses `adb reverse` to forward the API port from every connected emulator
or USB device, re-checking every 5 seconds so devices that start late or reboot are
covered. The port comes from `EXPO_PUBLIC_API_URL` (default `http://localhost:4000`);
for a non-local URL nothing is forwarded.

Bundle ids are placeholders (`com.example.obgynelms`). The starter code for native
capture blocking that CLAUDE.md mentions (`reference/`) isn't in the repo yet.

## Live classes (Zoom)

Real Zoom meetings and webinars open in Zoom's native meeting screen inside the app, using
`@zoom/meetingsdk-react-native` (`src/screens/live/NativeZoomSession.tsx`). Without Zoom
credentials on the API, classes are development mock meetings and nothing Zoom-related loads.

`plugins/with-live-classes.js` (registered in `app.json`) runs on prebuild. It raises Android
`minSdkVersion` to 28, which the Zoom SDK requires. It also sets FLAG_SECURE on every Android
activity, so screenshots are blocked in Zoom's meeting screen too. In debug builds it also
allows cleartext HTTP (the Zoom SDK's network security config would otherwise block Metro).

`modules/live-watermark` is a local Expo module (autolinked) that draws the sliding user
watermark natively over Zoom's meeting screen while a class is open; the React Native
watermark sits underneath Zoom's screen and can't be seen there. Changing it needs a native
rebuild (`pnpm android`). Setup: `docs/ZOOM-SETUP.md`.
