/** Base URL for @obgyn/api (no trailing slash). */
const rawApiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';

export const API_URL = rawApiUrl.replace(/\/$/, '');

/** The web app's address (no trailing slash), printed on certificates as the place to verify them. */
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? 'http://localhost:3000').replace(/\/$/, '');

/** Public asset URL for thumbnails and avatars (matches GET /files/:id). */
export function publicFileUrl(assetId: string): string {
  return `${API_URL}/files/${encodeURIComponent(assetId)}`;
}

export function optionalFileUrl(assetId: string | null | undefined): string | null {
  return assetId ? publicFileUrl(assetId) : null;
}
