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
 * iOS: camera and microphone usage strings are in app.json; nothing else is needed.
 *
 * Runs on `expo prebuild` (see the mobile README).
 */
const { withGradleProperties, withMainApplication } = require('expo/config-plugins');

const MIN_SDK = '28';
const MARKER = 'GIFS: FLAG_SECURE on every activity';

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

/** @param {import('expo/config-plugins').ExportedConfig} config */
module.exports = function withLiveClasses(config) {
  return withSecureActivities(withMinSdk(config));
};
module.exports.addSecureFlag = addSecureFlag;
