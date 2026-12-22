/**
 * Runs an Expo command for local Android development with the API port forwarded.
 *
 * The app calls http://localhost:4000 by default, and on an emulator or USB device
 * `localhost` is the device itself, so `adb reverse` has to point that port at this
 * computer. Forwarding is lost when the device restarts, and the emulator often starts
 * after Metro, so it is re-checked for as long as Expo runs.
 *
 * Nothing here stops Expo from starting: problems are printed as warnings.
 *
 * Usage: node scripts/dev-android.mjs <expo arguments>
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MOBILE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RECHECK_MS = 5_000;
const API_TIMEOUT_MS = 4_000;

const info = (message) => console.log(`[dev-android] ${message}`);
const warn = (message) => console.warn(`\x1b[33m[dev-android] ${message}\x1b[0m`);

/** The same API URL the app will use (src/config/env.ts); Expo reads these files too. */
function apiUrl() {
  for (const name of ['.env.development.local', '.env.local', '.env.development', '.env']) {
    const file = join(MOBILE_DIR, name);
    if (existsSync(file)) process.loadEnvFile(file); // never overrides values already set
  }
  return new URL(process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000');
}

function findAdb() {
  const exe = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const sdks = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
    join(homedir(), 'Library', 'Android', 'sdk'),
    join(homedir(), 'Android', 'Sdk'),
  ];
  const found = sdks
    .filter(Boolean)
    .map((sdk) => join(sdk, 'platform-tools', exe))
    .find((path) => existsSync(path));
  if (found) return found;
  return spawnSync('adb', ['version'], { windowsHide: true }).status === 0 ? 'adb' : null;
}

async function checkApi(url) {
  const base = url.href.replace(/\/$/, '');
  try {
    const res = await fetch(`${base}/health/ready`, {
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    if (res.ok) {
      info(`Backend is running at ${url.origin}.`);
    } else {
      warn(`Backend at ${url.origin} answered but is not ready (HTTP ${res.status}).`);
      warn('Check its terminal and that PostgreSQL is running.');
    }
  } catch {
    warn(`Backend is NOT running at ${url.origin}. Sign-up and login will fail in the app.`);
    warn('Start it in another terminal:  pnpm --filter @obgyn/api dev');
    warn('If it crashes on start, first run:  pnpm --filter "@obgyn/api^..." build');
  }
}

/** Forwards `port` on every connected device; prints only when something changed. */
function createForwarder(adb, port) {
  const run = (...args) =>
    spawnSync(adb, args, { encoding: 'utf8', timeout: 10_000, windowsHide: true });
  let lastProblem = null;
  const problem = (message) => {
    if (message !== lastProblem) warn(message);
    lastProblem = message;
  };

  return () => {
    const listed = run('devices');
    if (listed.status !== 0) {
      problem('adb is not responding. Try:  adb kill-server');
      return;
    }
    const devices = listed.stdout
      .split(/\r?\n/)
      .map((line) => line.split('\t'))
      .filter((columns) => columns.length === 2)
      .map(([serial, state]) => ({ serial, state: state.trim() }));
    const ready = devices.filter((device) => device.state === 'device');

    if (ready.length === 0) {
      const waiting = devices.map(({ serial, state }) => `${serial} is ${state}`).join(', ');
      problem(
        waiting
          ? `Android device not ready (${waiting}). Port ${port} will be forwarded once it is.`
          : `No emulator or device connected. Port ${port} will be forwarded once one is.`,
      );
      return;
    }

    let failure = null;
    for (const { serial } of ready) {
      const current = run('-s', serial, 'reverse', '--list');
      const mapped = (current.stdout ?? '')
        .split(/\r?\n/)
        .some((line) => line.trim().endsWith(` tcp:${port} tcp:${port}`));
      if (mapped) continue;
      const result = run('-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`);
      if (result.status === 0) {
        info(`Forwarded port ${port} from ${serial} to this computer.`);
      } else {
        const reason = (result.stderr || 'adb timed out').trim();
        failure = `Could not forward port ${port} on ${serial}: ${reason}`;
      }
    }
    if (failure) problem(failure);
    else lastProblem = null;
  };
}

/**
 * Zoom Meeting SDK 7.2.5 ships ARM native libraries only (arm64-v8a, armeabi-v7a).
 * Expo CLI's `run:android` otherwise passes `-PreactNativeArchitectures=x86_64` on
 * x86_64 emulators, omitting `libzReflection.so` and crashing when joining a class.
 * Passing `--all-arch` makes Gradle use `reactNativeArchitectures` from gradle.properties
 * (`armeabi-v7a,arm64-v8a`) whenever connected devices support ARM (including Pixel 8
 * x86_64 emulators with `libndk_translation`).
 */
function resolveRunAndroidArgs(args, adb) {
  if (!args.includes('run:android')) return args;
  if (args.includes('--all-arch')) return args;

  const variantIdx = args.indexOf('--variant');
  const variant = variantIdx >= 0 ? args[variantIdx + 1] : '';
  if (typeof variant === 'string' && variant.toLowerCase().includes('release')) return args;

  if (!adb) return args;

  const run = (...cmd) =>
    spawnSync(adb, cmd, { encoding: 'utf8', timeout: 10_000, windowsHide: true });
  const listed = run('devices');
  if (listed.status !== 0) return args;

  const ready = listed.stdout
    .split(/\r?\n/)
    .map((line) => line.split('\t'))
    .filter((cols) => cols.length === 2 && cols[1].trim() === 'device')
    .map(([serial]) => serial);

  if (ready.length === 0) return [...args, '--all-arch'];

  let anyArmSupported = false;
  let anyArmUnsupported = false;
  for (const serial of ready) {
    const abilist = (run('-s', serial, 'shell', 'getprop', 'ro.product.cpu.abilist').stdout ?? '').trim();
    const primary = (run('-s', serial, 'shell', 'getprop', 'ro.product.cpu.abi').stdout ?? '').trim();
    const abis = abilist ? abilist.split(',').map((s) => s.trim()) : primary ? [primary] : [];
    const supportsArm = abis.includes('arm64-v8a') || abis.includes('armeabi-v7a');
    if (supportsArm) {
      anyArmSupported = true;
      if (primary === 'x86_64' || primary === 'x86') {
        info(
          `${serial} reports primary ABI ${primary} with ARM support (${abilist}). Building ARM architectures (--all-arch) so the Zoom SDK loads cleanly.`,
        );
      }
    } else {
      anyArmUnsupported = true;
      warn(
        `${serial} reports ABIs [${abis.join(', ')}] with NO ARM support. Zoom Meeting SDK 7.2.5 requires arm64-v8a or armeabi-v7a; live classes will show a compatibility notice instead of crashing.`,
      );
    }
  }

  if (anyArmSupported && !anyArmUnsupported) {
    return [...args, '--all-arch'];
  }
  return args;
}

const url = apiUrl();
await checkApi(url);

const adb = findAdb();
if (['localhost', '127.0.0.1'].includes(url.hostname)) {
  if (adb) {
    const forward = createForwarder(adb, url.port || '80');
    forward();
    setInterval(forward, RECHECK_MS).unref();
  } else {
    warn('adb was not found, so the API port is not forwarded.');
    warn('Install Android SDK Platform-Tools or set ANDROID_HOME.');
  }
} else {
  info(`The app uses ${url.origin}, so no port forwarding is needed.`);
}

const expoArgs = resolveRunAndroidArgs(process.argv.slice(2), adb);
const expoCli = createRequire(import.meta.url).resolve('expo/bin/cli');
const expo = spawn(process.execPath, [expoCli, ...expoArgs], {
  cwd: MOBILE_DIR,
  stdio: 'inherit',
});
// Ctrl+C reaches Expo directly; stay alive until it has shut down.
process.on('SIGINT', () => { });
process.on('SIGTERM', () => expo.kill('SIGTERM'));
expo.on('exit', (code) => process.exit(code ?? 1));
