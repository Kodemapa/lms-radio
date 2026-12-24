// @ts-check
/* global require, module, __dirname */
/* eslint-disable @typescript-eslint/no-require-imports -- Expo loads config plugins as CommonJS */
/**
 * Expo config plugin for live classes (Zoom Meeting SDK for React Native).
 *
 * Android:
 *  - minSdkVersion 28: required by the Zoom Meeting SDK (us.zoom.meetingsdk:zoomsdk).
 *  - Capture blocking everywhere (CLAUDE.md rule 4): GifsSecureWindows (plugins/native) puts
 *    FLAG_SECURE on every activity, including Zoom's meeting screens, which expo-screen-capture
 *    can't reach, and on the dialogs shown over them (Zoom's chat, Q&A, participant sheets).
 *  - AppTheme on a Material Components theme: Zoom's meeting activities have no theme of their
 *    own, and its chat input uses Material widgets that crash on an AppCompat-only theme.
 *  - Debug builds only: replace Zoom's network security config so cleartext HTTP to Metro and
 *    the local API works (see withDebugCleartext).
 * iOS: camera and microphone usage strings are in app.json; nothing else is needed.
 *
 * Runs on `expo prebuild` (see the mobile README).
 */
// @ts-expect-error -- the app's tsconfig has no Node types; Expo runs this file in Node.
const fs = require('node:fs');
// @ts-expect-error -- as above.
const path = require('node:path');
const { withAndroidStyles, withDangerousMod, withGradleProperties, withMainApplication } = require('expo/config-plugins');

const MIN_SDK = '28';
const ZOOM_ARCHITECTURES = 'armeabi-v7a,arm64-v8a';

/** @param {import('expo/config-plugins').ExportedConfig} config */
function withZoomArchitectures(config) {
  return withGradleProperties(config, (mod) => {
    const upsert = (key, value) => {
      const current = mod.modResults.find((item) => item.type === 'property' && item.key === key);
      if (current && current.type === 'property') {
        current.value = value;
      } else {
        mod.modResults.push({ type: 'property', key, value });
      }
    };
    upsert('reactNativeArchitectures', ZOOM_ARCHITECTURES);
    // Extract native libs on install so React Native's SoLoader loads arm64-v8a libs
    // cleanly on x86_64 emulators running libndk_translation (DirectApkSoSource otherwise
    // looks in base.apk!/lib/x86_64). Also keeps APK size manageable with the Zoom SDK.
    upsert('expo.useLegacyPackaging', 'true');
    // The default 2 GB runs out of memory while merging dex files with the Zoom SDK included;
    // two workers keep the build within an 8 GB computer.
    upsert('org.gradle.jvmargs', '-Xmx3072m -XX:MaxMetaspaceSize=512m');
    upsert('org.gradle.workers.max', '2');
    return mod;
  });
}

/** @param {import('expo/config-plugins').ExportedConfig} config */
function withMinSdk(config) {
  return withGradleProperties(config, (mod) => {
    const current = mod.modResults.find((item) => item.type === 'property' && item.key === 'android.minSdkVersion');
    if (current && current.type === 'property') {
      if (Number(current.value) < Number(MIN_SDK)) current.value = MIN_SDK;
    } else {
      mod.modResults.push({ type: 'property', key: 'android.minSdkVersion', value: MIN_SDK });
    }
    return mod;
  });
}

const SECURE_CLASS = 'GifsSecureWindows';
const SECURE_CALL_MARKER = 'GIFS: capture blocking on every window';
/** The inline FLAG_SECURE callback earlier versions of this plugin wrote into MainApplication. */
const LEGACY_KOTLIN_BLOCK =
  /\n?[ \t]*\/\/ GIFS: FLAG_SECURE on every activity[^\n]*\n[ \t]*registerActivityLifecycleCallbacks\(object : android\.app\.Application\.ActivityLifecycleCallbacks \{[\s\S]*?\n[ \t]*\}\)\n/;
const LEGACY_JAVA_BLOCK =
  /\n?[ \t]*\/\/ GIFS: FLAG_SECURE on every activity[^\n]*\n[ \t]*registerActivityLifecycleCallbacks\(new android\.app\.Application\.ActivityLifecycleCallbacks\(\) \{[\s\S]*?\n[ \t]*\}\);\n/;

/**
 * Calls GifsSecureWindows.install(this) right after `super.onCreate()` in MainApplication,
 * replacing the inline callback older versions of this plugin added.
 * @param {string} source
 * @param {'kt' | 'java'} language
 */
function addSecureFlag(source, language) {
  let out = source.replace(language === 'kt' ? LEGACY_KOTLIN_BLOCK : LEGACY_JAVA_BLOCK, '');
  if (out.includes(SECURE_CALL_MARKER)) return out;
  const call = language === 'kt' ? /super\.onCreate\(\)\s*\n/ : /super\.onCreate\(\);\s*\n/;
  const match = out.match(call);
  if (!match || match.index === undefined) {
    throw new Error('with-live-classes: could not find super.onCreate() in MainApplication to add FLAG_SECURE');
  }
  const end = match.index + match[0].length;
  const line = `\n    // ${SECURE_CALL_MARKER} (activities, Zoom's meeting screens and their dialogs).\n    ${SECURE_CLASS}.install(this)${language === 'kt' ? '' : ';'}\n`;
  return `${out.slice(0, end)}${line}${out.slice(end)}`;
}

/** @param {import('expo/config-plugins').ExportedConfig} config */
function withSecureActivities(config) {
  config = withMainApplication(config, (mod) => {
    const language = mod.modResults.language === 'java' ? 'java' : 'kt';
    mod.modResults.contents = addSecureFlag(mod.modResults.contents, language);
    return mod;
  });
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const pkg = mod.android?.package;
      if (!pkg) throw new Error('with-live-classes: android.package is required to add GifsSecureWindows');
      writeSecureWindows(mod.modRequest.platformProjectRoot, pkg);
      return mod;
    },
  ]);
}

/**
 * Copies plugins/native/GifsSecureWindows.kt into the app's source set under its package.
 * @param {string} androidRoot
 * @param {string} pkg
 */
function writeSecureWindows(androidRoot, pkg) {
  // @ts-expect-error -- Node global; the app's tsconfig has no Node types.
  const template = fs.readFileSync(path.join(__dirname, 'native', `${SECURE_CLASS}.kt`), 'utf8');
  const dir = path.join(androidRoot, 'app', 'src', 'main', 'java', ...pkg.split('.'));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${SECURE_CLASS}.kt`), template.replace('__PACKAGE__', pkg));
}

/**
 * Zoom's meeting activities declare no theme, so they run on the app theme. Its chat input
 * (zm_chat_input → us.zoom.prism.checkbox.ZMPrismCheckBox) is a Material widget and throws
 * "requires your app theme to be Theme.MaterialComponents" on an AppCompat theme, which closed
 * the app as soon as a learner opened the chat. The Bridge variant passes Material's check while
 * keeping AppCompat's widget styles, so the app's own native widgets look the same.
 */
const APP_THEME_PARENT = 'Theme.MaterialComponents.DayNight.NoActionBar.Bridge';

/** @param {import('expo/config-plugins').ExportedConfig} config */
function withMaterialAppTheme(config) {
  return withAndroidStyles(config, (mod) => {
    const styles = mod.modResults.resources.style ?? [];
    const appTheme = styles.find((style) => style.$.name === 'AppTheme');
    if (!appTheme) throw new Error('with-live-classes: AppTheme not found in styles.xml');
    appTheme.$.parent = APP_THEME_PARENT;
    return mod;
  });
}

/**
 * Debug builds only: allow cleartext HTTP.
 *
 * The Zoom SDK's manifest sets android:networkSecurityConfig to its own file, which allows
 * cleartext only to a few certificate-revocation hosts. On Android 7+ that config wins over
 * android:usesCleartextTraffic, so a debug build can't reach Metro or the local API over
 * http:// (java.net.UnknownServiceException: CLEARTEXT communication ... not permitted).
 * The debug manifest replaces it with a config that allows cleartext. Release builds keep
 * Zoom's config.
 */
const DEBUG_NSC_NAME = 'debug_network_security_config';
const DEBUG_NSC_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generated by plugins/with-live-classes.js. Debug builds only. -->
<network-security-config>
  <base-config cleartextTrafficPermitted="true">
    <trust-anchors>
      <certificates src="system" />
    </trust-anchors>
  </base-config>
</network-security-config>
`;
const DEBUG_MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">

    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW"/>

    <!-- Generated by plugins/with-live-classes.js: replaces the Zoom SDK's network security config so Metro and the local API work over http. -->
    <application android:usesCleartextTraffic="true" android:networkSecurityConfig="@xml/${DEBUG_NSC_NAME}" tools:targetApi="28" tools:ignore="GoogleAppIndexingWarning" tools:replace="android:usesCleartextTraffic,android:networkSecurityConfig" />
</manifest>
`;

/** @param {import('expo/config-plugins').ExportedConfig} config */
function withDebugCleartext(config) {
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const debugDir = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'debug');
      const xmlDir = path.join(debugDir, 'res', 'xml');
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, `${DEBUG_NSC_NAME}.xml`), DEBUG_NSC_XML);
      fs.writeFileSync(path.join(debugDir, 'AndroidManifest.xml'), DEBUG_MANIFEST);
      return mod;
    },
  ]);
}

/** @param {import('expo/config-plugins').ExportedConfig} config */
module.exports = function withLiveClasses(config) {
  return withDebugCleartext(withMaterialAppTheme(withSecureActivities(withZoomArchitectures(withMinSdk(config)))));
};
module.exports.addSecureFlag = addSecureFlag;
module.exports.writeSecureWindows = writeSecureWindows;
module.exports.APP_THEME_PARENT = APP_THEME_PARENT;
