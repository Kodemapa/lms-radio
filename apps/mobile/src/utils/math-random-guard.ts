/**
 * Guards against a broken `Math.random()`.
 *
 * On some Android x86_64 emulator images, Hermes' native `Math.random()`
 * returns huge numbers (e.g. 9.5e18) instead of values in [0, 1). Libraries
 * that index into an alphabet with it then produce `undefined` characters;
 * most visibly React Navigation's route keys become
 * `CourseDetail-undefinedundefined…`, so pushing the same screen twice
 * (Course → Instructor → Course → Instructor) triggers React's
 * "Encountered two children with the same key" error.
 *
 * This module must be imported before anything else in index.ts. It samples
 * the native implementation and, only if it is out of range, replaces it with
 * a xoshiro128** PRNG seeded from the OS CSPRNG (expo-crypto). Healthy devices
 * keep the native implementation untouched.
 */
import { getRandomBytes } from 'expo-crypto';

function isNativeRandomBroken(): boolean {
  for (let i = 0; i < 32; i += 1) {
    const v = Math.random();
    if (typeof v !== 'number' || !(v >= 0 && v < 1)) return true;
  }
  return false;
}

function seedWords(): Uint32Array {
  const seed = new Uint32Array(4);
  try {
    const bytes = getRandomBytes(16);
    for (let i = 0; i < 4; i += 1) {
      seed[i] =
        (bytes[i * 4]! | (bytes[i * 4 + 1]! << 8) | (bytes[i * 4 + 2]! << 16) | (bytes[i * 4 + 3]! << 24)) >>> 0;
    }
  } catch {
    // Fall back to time-based entropy; uniqueness (not secrecy) is what matters here.
    const t = Date.now();
    seed[0] = t >>> 0;
    seed[1] = (t / 0x100000000) >>> 0;
    seed[2] = 0x9e3779b9;
    seed[3] = (Number(globalThis.performance?.now?.() ?? 0) * 1000) >>> 0;
  }
  if ((seed[0]! | seed[1]! | seed[2]! | seed[3]!) === 0) seed[0] = 1; // all-zero state is invalid
  return seed;
}

/** xoshiro128** — fast, well-distributed, non-cryptographic. */
export function createXoshiro128(seed: Uint32Array): () => number {
  let [a, b, c, d] = [seed[0]! >>> 0, seed[1]! >>> 0, seed[2]! >>> 0, seed[3]! >>> 0];
  const rotl = (x: number, k: number) => ((x << k) | (x >>> (32 - k))) >>> 0;
  return () => {
    const result = rotl(Math.imul(b, 5) >>> 0, 7);
    const out = Math.imul(result, 9) >>> 0;
    const t = (b << 9) >>> 0;
    c ^= a;
    d ^= b;
    b ^= c;
    a ^= d;
    c ^= t;
    d = rotl(d, 11);
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    return out / 0x100000000; // [0, 1)
  };
}

if (isNativeRandomBroken()) {
  Math.random = createXoshiro128(seedWords());
  if (__DEV__) {
    console.info('[math-random-guard] Native Math.random() returned out-of-range values; using seeded fallback.');
  }
}
