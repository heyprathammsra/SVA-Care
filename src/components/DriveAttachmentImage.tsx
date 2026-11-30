import React, { useEffect, useState } from 'react';
import { Image as ImageIcon, Loader2 } from 'lucide-react';
import type { OpdImageAttachment } from '../utils/nurseLogic';

export function isSafeAttachmentImageSrc(url: string | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    /^https:\/\/[^\s]+$/i.test(trimmed) ||
    /^blob:/i.test(trimmed) ||
    /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(trimmed)
  );
}

export function isSafeHttpsLink(url: string | undefined): boolean {
  if (!url) return false;
  return /^https:\/\/[^\s]+$/i.test(url.trim());
}

export function extractDriveFileId(
  attachment: Pick<OpdImageAttachment, 'drive_file_id' | 'image_url'> | undefined
): string | undefined {
  const directId = attachment?.drive_file_id?.trim();
  if (directId && /^[a-zA-Z0-9_-]{10,120}$/.test(directId)) return directId;
  const url = attachment?.image_url?.trim();
  if (!url) return undefined;
  const queryMatch = url.match(/[?&]id=([a-zA-Z0-9_-]{10,120})/);
  if (queryMatch) return queryMatch[1];
  const pathMatch = url.match(/\/file\/d\/([a-zA-Z0-9_-]{10,120})/);
  if (pathMatch) return pathMatch[1];
  return undefined;
}

export function hasRenderableAttachment(
  attachment: OpdImageAttachment | undefined
): boolean {
  if (!attachment) return false;
  return (
    isSafeAttachmentImageSrc(attachment.image_data_url) ||
    isSafeAttachmentImageSrc(attachment.image_url) ||
    Boolean(extractDriveFileId(attachment))
  );
}

export function buildDriveViewLink(
  attachment: Pick<OpdImageAttachment, 'drive_file_id' | 'image_url'> | undefined
): string | undefined {
  if (!attachment) return undefined;
  if (isSafeHttpsLink(attachment.image_url)) return attachment.image_url!.trim();
  const driveId = extractDriveFileId(attachment);
  return driveId
    ? `https://drive.google.com/file/d/${encodeURIComponent(driveId)}/view`
    : undefined;
}

export interface DriveAttachmentImageProps {
  attachment: OpdImageAttachment | undefined;
  authToken?: string | null;
  alt: string;
  className?: string;
  fallbackIconClassName?: string;
  loadingContainerClassName?: string;
  fallbackContainerClassName?: string;
}

/**
 * Renders a clinical attachment image (Medical Report, Bill Receipt, or OPD Slip) reliably inside the app:
 * 1) Uses local compressed `image_data_url` immediately when available.
 * 2) Otherwise fetches through the authenticated `/api/drive-image/:fileId` proxy
 *    so Google Drive cookie policies never break `<img>` rendering across devices/sessions.
 * 3) Falls back sequentially to Google Drive thumbnail and direct HTTPS URL if needed.
 */
export const DriveAttachmentImage: React.FC<DriveAttachmentImageProps> = ({
  attachment,
  authToken,
  alt,
  className = 'w-full h-full object-cover',
  fallbackIconClassName = 'w-5 h-5 text-zinc-400',
  loadingContainerClassName = 'w-full h-full flex items-center justify-center bg-zinc-50 text-zinc-400',
  fallbackContainerClassName = 'w-full h-full flex items-center justify-center bg-zinc-100 text-zinc-400',
}) => {
  const [proxiedUrl, setProxiedUrl] = useState<string | null>(null);
  const [proxyFailed, setProxyFailed] = useState(false);
  const [fallbackTier, setFallbackTier] = useState<number>(0);

  const directDataUrl =
    attachment?.image_data_url && isSafeAttachmentImageSrc(attachment.image_data_url)
      ? attachment.image_data_url
      : undefined;
  const driveId = extractDriveFileId(attachment);
  const driveThumbFallback = driveId
    ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveId)}&sz=w1600`
    : undefined;
  const safeDirectUrl =
    attachment?.image_url && isSafeAttachmentImageSrc(attachment.image_url)
      ? attachment.image_url
      : undefined;

  useEffect(() => {
    setProxyFailed(false);
    setProxiedUrl(null);
    setFallbackTier(0);
    if (directDataUrl || !driveId || !authToken) {
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;
    const controller = new AbortController();

    (async () => {
      try {
        const res = await fetch(`/api/drive-image/${encodeURIComponent(driveId)}`, {
          headers: { Authorization: `Bearer ${authToken}` },
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Image fetch failed');
        const blob = await res.blob();
        if (cancelled) return;
        createdObjectUrl = URL.createObjectURL(blob);
        setProxiedUrl(createdObjectUrl);
      } catch {
        if (!cancelled) {
          setProxyFailed(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [directDataUrl, driveId, authToken]);

  const fallbackCandidates = [driveThumbFallback, safeDirectUrl].filter(
    (u): u is string => Boolean(u)
  );

  let resolvedSrc: string | undefined;
  if (directDataUrl && fallbackTier === 0) {
    resolvedSrc = directDataUrl;
  } else if (proxiedUrl && fallbackTier === 0) {
    resolvedSrc = proxiedUrl;
  } else if (proxyFailed || !authToken || fallbackTier > 0) {
    const idx = directDataUrl || proxiedUrl ? fallbackTier - 1 : fallbackTier;
    resolvedSrc = fallbackCandidates[idx];
  }

  if (!resolvedSrc) {
    if (!directDataUrl && driveId && authToken && !proxyFailed && fallbackTier === 0) {
      return (
        <div className={loadingContainerClassName}>
          <Loader2 className="w-4 h-4 animate-spin" />
        </div>
      );
    }
    return (
      <div className={fallbackContainerClassName}>
        <ImageIcon className={fallbackIconClassName} />
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      className={className}
      onError={() => setFallbackTier((t) => t + 1)}
    />
  );
};
