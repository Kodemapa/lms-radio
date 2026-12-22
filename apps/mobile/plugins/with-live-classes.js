// @ts-check
/* global require, module */
/* eslint-disable @typescript-eslint/no-require-imports -- Expo loads config plugins as CommonJS */
/**
 * Expo config plugin for live classes (Zoom Meeting SDK for React Native).
 *
 * Android:
 *  - minSdkVersion 28: required by the Zoom Meeting SDK (us.zoom.meetingsdk:zoomsdk).
 *  - FLAG_SECURE on every activity, not only ours: Zoom's meeting screen is its own activity,
 *    which expo-screen-capture can't reach. CLAUDE.md rule 4 (capture blocking app-wide).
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
const { withDangerousMod, withGradleProperties, withMainApplication } = require('expo/config-plugins');

const MIN_SDK = '28';
const ZOOM_ARCHITECTURES = 'armeabi-v7a,arm64-v8a';
const MARKER = 'GIFS: FLAG_SECURE on every activity';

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

const KOTLIN = `
    // ${MARKER} (including Zoom's meeting screen).
    registerActivityLifecycleCallbacks(object : android.app.Application.ActivityLifecycleCallbacks {
      override fun onActivityCreated(activity: android.app.Activity, savedInstanceState: android.os.Bundle?) {
        activity.window.setFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE, android.view.WindowManager.LayoutParams.FLAG_SECURE)
      }
      override fun onActivityStarted(activity: android.app.Activity) {}
      override fun onActivityResumed(activity: android.app.Activity) {}
      override fun onActivityPaused(activity: android.app.Activity) {}
      override fun onActivityStopped(activity: android.app.Activity) {}
      override fun onActivitySaveInstanceState(activity: android.app.Activity, outState: android.os.Bundle) {}
      override fun onActivityDestroyed(activity: android.app.Activity) {}
    })`;

const JAVA = `
    // ${MARKER} (including Zoom's meeting screen).
    registerActivityLifecycleCallbacks(new android.app.Application.ActivityLifecycleCallbacks() {
      @Override public void onActivityCreated(android.app.Activity activity, android.os.Bundle savedInstanceState) {
        activity.getWindow().setFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE, android.view.WindowManager.LayoutParams.FLAG_SECURE);
      }
      @Override public void onActivityStarted(android.app.Activity activity) {}
      @Override public void onActivityResumed(android.app.Activity activity) {}
      @Override public void onActivityPaused(android.app.Activity activity) {}
      @Override public void onActivityStopped(android.app.Activity activity) {}
      @Override public void onActivitySaveInstanceState(android.app.Activity activity, android.os.Bundle outState) {}
      @Override public void onActivityDestroyed(android.app.Activity activity) {}
    });`;

/**
 * Inserts the callbacks right after `super.onCreate()` in MainApplication.
 * @param {string} source
 * @param {'kt' | 'java'} language
 */
function addSecureFlag(source, language) {
  if (source.includes(MARKER)) return source;
  const call = language === 'kt' ? /super\.onCreate\(\)\s*\n/ : /super\.onCreate\(\);\s*\n/;
  const match = source.match(call);
  if (!match || match.index === undefined) {
    throw new Error('with-live-classes: could not find super.onCreate() in MainApplication to add FLAG_SECURE');
  }
  const end = match.index + match[0].length;
  return `${source.slice(0, end)}${language === 'kt' ? KOTLIN : JAVA}\n${source.slice(end)}`;
}

/** @param {import('expo/config-plugins').ExportedConfig} config */
function withSecureActivities(config) {
  return withMainApplication(config, (mod) => {
    const language = mod.modResults.language === 'java' ? 'java' : 'kt';
    mod.modResults.contents = addSecureFlag(mod.modResults.contents, language);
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
  return withDebugCleartext(withSecureActivities(withZoomArchitectures(withMinSdk(config))));
};
module.exports.addSecureFlag = addSecureFlag;
