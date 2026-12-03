import { MAX_BACKGROUND_BYTES } from '@pingsync/shared';
import { sha256Hex } from './hash';

/**
 * Build ordered candidate URLs for loading an external background image:
 * 1. Direct URL (fastest when open & HTTPS)
 * 2. wsrv.nl global CDN proxy (bypasses Referer 403 hotlinking, upgrades HTTP->HTTPS, preserves GIFs via n=-1)
 * 3. images.weserv.nl secondary CDN proxy
 */
export function buildImageCandidateUrls(rawUrl: string): string[] {
  const trimmed = rawUrl.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return [trimmed];
  }
  const encoded = encodeURIComponent(trimmed);
  return [
    trimmed,
    `https://wsrv.nl/?url=${encoded}&n=-1`,
    `https://images.weserv.nl/?url=${encoded}&n=-1`,
  ];
}

export async function getUrlRelayAssetHash(rawUrl: string): Promise<string> {
  return sha256Hex(`bgurl:${rawUrl.trim()}`);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Best-effort host-side fetch of an external image URL into a Data URL (<= 10MB)
 * so that if a teammate cannot reach the origin OR public image proxies,
 * the host can stream the image directly through the room WSS relay.
 */
export async function fetchExternalImageAsDataUrl(
  rawUrl: string,
  maxBytes = MAX_BACKGROUND_BYTES,
): Promise<{ dataUrl: string; mimeType: string } | null> {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return null;
  }

  const encoded = encodeURIComponent(trimmed);
  // Prefer CORS-enabled proxies first, then direct fetch
  const fetchTargets = [
    `https://wsrv.nl/?url=${encoded}&n=-1`,
    `https://images.weserv.nl/?url=${encoded}&n=-1`,
    trimmed,
  ];

  for (const target of fetchTargets) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const resp = await fetch(target, {
        mode: 'cors',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      if (!resp.ok) continue;
      const contentType = resp.headers.get('content-type') || '';
      if (contentType && !contentType.startsWith('image/')) continue;

      const blob = await resp.blob();
      if (blob.size === 0 || blob.size > maxBytes) continue;
      const dataUrl = await blobToDataUrl(blob);
      if (!dataUrl.startsWith('data:image/')) continue;
      return {
        dataUrl,
        mimeType: blob.type || contentType || 'image/*',
      };
    } catch {
      // try next candidate
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}
