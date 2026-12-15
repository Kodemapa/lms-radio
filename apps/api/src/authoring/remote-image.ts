import { Injectable } from '@nestjs/common';
import { COURSE_IMPORT_LIMITS } from '@obgyn/types';
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

/** A thumbnail URL that can't be used; the message is shown to the instructor as-is. */
export class RemoteImageError extends Error {}

export type ImageMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface RemoteImage {
  bytes: Buffer;
  mimeType: ImageMimeType;
  /** Last path segment of the URL, for the asset's originalName. */
  fileName: string;
}

/**
 * Addresses the server must never connect to on a user's behalf (SSRF): private,
 * loopback, link-local (cloud metadata at 169.254.169.254), carrier-grade NAT,
 * documentation, multicast and reserved ranges, plus IPv6 forms that can wrap them.
 */
const BLOCKED = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) BLOCKED.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['::', 127], // :: and ::1
  // IPv4-mapped (::ffff:a.b.c.d) addresses are checked against the IPv4 ranges above by BlockList itself.
  ['64:ff9b::', 96], ['64:ff9b:1::', 48], // NAT64
  ['100::', 64], ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], // discard, IETF, docs, 6to4
  ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) BLOCKED.addSubnet(network, prefix, 'ipv6');

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  return !BLOCKED.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

/** The image type from its first bytes; a web page or anything else is null. */
export function sniffImageType(bytes: Uint8Array): ImageMimeType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return 'image/png';
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Checks the URL's form; throws RemoteImageError. Used for dry runs too (no network). */
export function checkImageUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new RemoteImageError('Not a valid web address');
  }
  if (url.protocol !== 'https:') throw new RemoteImageError('Thumbnail URL must start with https://');
  if (url.username || url.password) throw new RemoteImageError('Thumbnail URL must not contain a user name or password');
  if (url.port && url.port !== '443') throw new RemoteImageError('Thumbnail URL must use the standard https port');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new RemoteImageError('Thumbnail URL points to a private or local address');
  }
  if (isIP(host) && !isPublicAddress(host)) throw new RemoteImageError('Thumbnail URL points to a private or local address');
  return url;
}

/**
 * Downloads an instructor's thumbnail_url once, so learners only ever load our own
 * stored copy (no third-party URL is served, and the copy stays in India).
 */
@Injectable()
export class RemoteImageFetcher {
  async fetch(raw: string): Promise<RemoteImage> {
    const url = checkImageUrl(raw);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const address = await this.resolve(host);
    const bytes = await this.download(url, address);
    const mimeType = sniffImageType(bytes);
    if (!mimeType) {
      throw new RemoteImageError(
        "The address didn't return a JPEG, PNG or WebP image. Use the image's direct link (sharing pages such as Google Drive return a web page).",
      );
    }
    const fileName = decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) ?? 'thumbnail').slice(0, 200) || 'thumbnail';
    return { bytes, mimeType, fileName };
  }

  /** Every address the name resolves to must be public; the first one is used. */
  protected async resolve(host: string): Promise<{ address: string; family: 4 | 6 }> {
    if (isIP(host)) return { address: host, family: isIP(host) as 4 | 6 };
    let addresses: { address: string; family: number }[];
    try {
      addresses = await lookup(host, { all: true, verbatim: true });
    } catch {
      throw new RemoteImageError(`The server “${host}” could not be found`);
    }
    if (addresses.length === 0 || addresses.some((a) => !isPublicAddress(a.address))) {
      throw new RemoteImageError('Thumbnail URL points to a private or local address');
    }
    return { address: addresses[0]!.address, family: addresses[0]!.family as 4 | 6 };
  }

  /** Connects to the checked address only (no second DNS lookup), no redirects, size and time capped. */
  protected download(url: URL, pinned: { address: string; family: 4 | 6 }): Promise<Buffer> {
    const { thumbnailBytes: maxBytes, thumbnailTimeoutMs: timeoutMs } = COURSE_IMPORT_LIMITS;
    const pinnedLookup: LookupFunction = (_hostname, options, callback) => {
      if (options.all) (callback as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [pinned]);
      else callback(null, pinned.address, pinned.family);
    };
    return new Promise((resolve, reject) => {
      const fail = (message: string) => {
        clearTimeout(timer);
        req.destroy();
        reject(new RemoteImageError(message));
      };
      const timer = setTimeout(() => fail(`The image took longer than ${timeoutMs / 1000} seconds to download`), timeoutMs);
      const req = request(
        url,
        { method: 'GET', lookup: pinnedLookup, headers: { accept: 'image/jpeg,image/png,image/webp', 'user-agent': 'eLMS-thumbnail-import/1' } },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400) {
            res.resume();
            return fail("The address redirects elsewhere. Use the image's direct link.");
          }
          if (status !== 200) {
            res.resume();
            return fail(`The image server answered with error ${status}`);
          }
          if (Number(res.headers['content-length'] ?? 0) > maxBytes) {
            res.resume();
            return fail(`The image is larger than ${maxBytes / 1024 / 1024} MB`);
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBytes) return fail(`The image is larger than ${maxBytes / 1024 / 1024} MB`);
            chunks.push(chunk);
          });
          res.on('end', () => {
            clearTimeout(timer);
            resolve(Buffer.concat(chunks));
          });
          res.on('error', () => fail('The image download was interrupted'));
        },
      );
      req.on('error', () => fail('Could not connect to the image server'));
      req.end();
    });
  }
}
