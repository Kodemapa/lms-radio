// @ts-check
/* global require, module, __dirname, console */
/* eslint-disable @typescript-eslint/no-require-imports -- Expo loads config plugins as CommonJS */
/**
 * Expo config plugin: keeps expo-video (Media3) working alongside the Zoom Meeting SDK.
 *
 * Problem: us.zoom.meetingsdk:zoomsdk depends on com.google.android.exoplayer:exoplayer-ui:2.17.1,
 * which ships layouts with the same names as androidx.media3:media3-ui (exo_player_view,
 * exo_player_control_view). Android keeps one resource per name, and the ExoPlayer 2 copy wins,
 * so Media3's PlayerView inflates a layout full of com.google.android.exoplayer2.ui views:
 *
 *   ClassCastException: com.google.android.exoplayer2.ui.AspectRatioFrameLayout cannot be cast
 *   to androidx.media3.ui.AspectRatioFrameLayout
 *
 * expo-video surfaces this to JS as "java.lang.reflect.InvocationTargetException" and every lesson
 * video stays black.
 *
 * Fix (scoped, Zoom untouched): copy Media3's two layouts in under unique names and override
 * expo-video's own player layouts (app resources beat library resources) so its PlayerView points
 * at them through app:player_layout_id / app:controller_layout_id. The shared exo_* names stay as
 * they are, so Zoom's ExoPlayer 2 views keep their layouts.
 *
 * Runs on `expo prebuild`. `node plugins/with-media3-player-layouts.js` applies it to an existing
 * android/ folder without a full prebuild.
 */
// @ts-expect-error -- the app's tsconfig has no Node types; Expo runs this file in Node.
const fs = require('node:fs');
// @ts-expect-error -- as above.
const path = require('node:path');
const { withDangerousMod } = require('expo/config-plugins');

// @ts-expect-error -- Node global, as above.
const PLUGIN_DIR = __dirname;
const SOURCE_DIR = path.join(PLUGIN_DIR, 'media3-layouts');

/**
 * Copies the layout files into <android>/app/src/main/res/layout.
 * @param {string} androidRoot
 * @returns {string[]} the files written
 */
function writeMedia3Layouts(androidRoot) {
  const layoutDir = path.join(androidRoot, 'app', 'src', 'main', 'res', 'layout');
  fs.mkdirSync(layoutDir, { recursive: true });
  /** @type {string[]} */
  const files = fs.readdirSync(SOURCE_DIR).filter((/** @type {string} */ f) => f.endsWith('.xml'));
  for (const file of files) {
    fs.copyFileSync(path.join(SOURCE_DIR, file), path.join(layoutDir, file));
  }
  return files;
}

/** @param {import('expo/config-plugins').ExportedConfig} config */
function withMedia3PlayerLayouts(config) {
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      writeMedia3Layouts(mod.modRequest.platformProjectRoot);
      return mod;
    },
  ]);
}

module.exports = withMedia3PlayerLayouts;
module.exports.writeMedia3Layouts = writeMedia3Layouts;

// @ts-expect-error -- Node globals, as above.
if (require.main === module) {
  const written = writeMedia3Layouts(path.join(PLUGIN_DIR, '..', 'android'));
  console.log(`with-media3-player-layouts: wrote ${written.join(', ')}`);
}
