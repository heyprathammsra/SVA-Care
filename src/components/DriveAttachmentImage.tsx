import React, { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
} from 'lucide-react';
import {
  getAttachmentDisplayName,
  getAttachmentExtension,
  getAttachmentKind,
  getAttachmentMimeType,
  inferMimeTypeFromFileName,
  type AttachmentKind,
  type OpdImageAttachment,
} from '../utils/nurseLogic';

export const CLINICAL_FILE_ACCEPT =
  'image/*,application/pdf,.pdf,.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const MAX_CLINICAL_DOC_BYTES = Math.floor(7.5 * 1024 * 1024); // ~7.5 MB binary -> <= 10.1 MB base64 Data URL

export function isSafeAttachmentImageSrc(url: string | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    /^https:\/\/[^\s]+$/i.test(trimmed) ||
    /^blob:/i.test(trimmed) ||
    /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(trimmed)
  );
}

export function isSafeClinicalDataUrl(url: string | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return /^data:(image\/(?:jpeg|jpg|png|webp)|application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document);base64,/i.test(
    trimmed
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
    isSafeClinicalDataUrl(attachment.image_data_url) ||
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

function resolveBrowserFileMime(file: File): string | null {
  const rawType = (file.type || '').trim().toLowerCase();
  if (
    rawType === 'application/pdf' ||
    rawType === 'application/x-pdf' ||
    rawType === 'application/acrobat' ||
    rawType === 'applications/vnd.pdf' ||
    rawType === 'text/pdf'
  ) {
    return 'application/pdf';
  }
  if (
    rawType === 'application/msword' ||
    rawType === 'application/x-msword' ||
    rawType === 'application/vnd.ms-word'
  ) {
    return 'application/msword';
  }
  if (
    rawType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return rawType;
  }
  const byExt = inferMimeTypeFromFileName(file.name);
  if (
    byExt === 'application/pdf' ||
    byExt === 'application/msword' ||
    byExt === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return byExt;
  }
  if (rawType.startsWith('image/')) {
    return rawType;
  }
  if (byExt && byExt.startsWith('image/')) {
    return byExt;
  }
  return null;
}

async function sniffClinicalMimeFromBytes(file: File): Promise<string | null> {
  try {
    const headerBuf = await file.slice(0, 16).arrayBuffer();
    const bytes = new Uint8Array(headerBuf);
    if (bytes.length < 4) return null;
    // %PDF-
    if (
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    ) {
      return 'application/pdf';
    }
    // OLE2 Compound Document (.doc)
    if (
      bytes.length >= 8 &&
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0 &&
      bytes[4] === 0xa1 &&
      bytes[5] === 0xb1 &&
      bytes[6] === 0x1a &&
      bytes[7] === 0xe1
    ) {
      return 'application/msword';
    }
    // OOXML ZIP (.docx)
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
      const lowerName = file.name.trim().toLowerCase();
      if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.pptx') && !lowerName.endsWith('.zip')) {
        return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function isSupportedClinicalUploadFile(file: File): boolean {
  if (resolveBrowserFileMime(file) !== null) return true;
  // Allow generic octet-stream or extensionless files (common in WhatsApp exports) to be sniffed during preparation
  const rawType = (file.type || '').trim().toLowerCase();
  const hasKnownBadExt = /\.(exe|bat|cmd|sh|js|html?|zip|rar|7z|mp4|mp3|wav)$/i.test(file.name);
  if (!hasKnownBadExt && (rawType === '' || rawType === 'application/octet-stream' || rawType === 'application/download')) {
    return true;
  }
  return false;
}

/**
 * Compresses images (JPG/PNG/WebP -> crisp JPEG up to 1400px) and safely encodes
 * PDF / Word (.doc, .docx) documents into normalized Data URLs up to 7.5 MB.
 */
export async function prepareClinicalUploadFile(
  file: File,
  maxImageDim = 1400,
  jpegQuality = 0.8
): Promise<{
  dataUrl: string;
  sizeKb: number;
  mimeType: string;
  fileName: string;
  label: string;
}> {
  const detectedMime = resolveBrowserFileMime(file) || (await sniffClinicalMimeFromBytes(file));
  if (!detectedMime) {
    throw new Error(
      `"${file.name}" is not supported. Please upload JPG, PNG, WebP, PDF, or Word (.doc/.docx) files.`
    );
  }

  const rawTrimmedName =
    file.name.trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 110) || 'clinical_file';
  const expectedExt =
    detectedMime === 'application/pdf'
      ? 'pdf'
      : detectedMime === 'application/msword'
        ? 'doc'
        : detectedMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          ? 'docx'
          : null;
  const cleanFileName =
    expectedExt && !rawTrimmedName.toLowerCase().endsWith(`.${expectedExt}`)
      ? `${rawTrimmedName.replace(/\.[^.]+$/, '')}.${expectedExt}`
      : rawTrimmedName;
  const cleanLabel = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 75) || cleanFileName;

  if (detectedMime.startsWith('image/')) {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`Could not read image "${file.name}".`));
        el.src = objectUrl;
      });
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;
      if (width > maxImageDim || height > maxImageDim) {
        if (width >= height) {
          height = Math.round((height * maxImageDim) / width);
          width = maxImageDim;
        } else {
          width = Math.round((width * maxImageDim) / height);
          height = maxImageDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Unable to process image preview.');
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
      const approxBytes = Math.round((dataUrl.length * 3) / 4);
      const jpegFileName = cleanFileName.replace(/\.[^.]+$/, '') + '.jpg';
      return {
        dataUrl,
        sizeKb: Math.max(1, Math.round(approxBytes / 1024)),
        mimeType: 'image/jpeg',
        fileName: jpegFileName,
        label: cleanLabel,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  // PDF or Word document (.pdf, .doc, .docx)
  if (file.size === 0) {
    throw new Error(`"${file.name}" is empty (0 bytes).`);
  }
  if (file.size > MAX_CLINICAL_DOC_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    throw new Error(
      `"${file.name}" is ${mb} MB. Please keep PDF/Word documents under 7.5 MB.`
    );
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error(`Unable to read "${file.name}".`));
      }
    };
    reader.onerror = () => reject(new Error(`Unable to read "${file.name}".`));
    reader.readAsDataURL(file);
  });

  const commaIdx = rawDataUrl.indexOf(',');
  const base64Body = commaIdx >= 0 ? rawDataUrl.slice(commaIdx + 1).trim() : '';
  if (!base64Body) {
    throw new Error(`Unable to encode "${file.name}".`);
  }
  const normalizedDataUrl = `data:${detectedMime};base64,${base64Body}`;

  return {
    dataUrl: normalizedDataUrl,
    sizeKb: Math.max(1, Math.round(file.size / 1024)),
    mimeType: detectedMime,
    fileName: cleanFileName,
    label: cleanLabel,
  };
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(0, commaIdx);
  const mimeMatch = header.match(/^data:([^;]+);base64/i);
  if (!mimeMatch) return null;
  const mime = mimeMatch[1].toLowerCase();
  const base64 = dataUrl.slice(commaIdx + 1);
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

function sanitizeDownloadFilename(
  attachment: Partial<OpdImageAttachment> | undefined,
  detectedKind: AttachmentKind
): string {
  const baseRaw =
    attachment?.file_name?.trim() ||
    attachment?.label?.trim() ||
    (detectedKind === 'pdf'
      ? 'medical_report'
      : detectedKind === 'word'
        ? 'medical_document'
        : 'medical_attachment');
  const sanitized = baseRaw.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'document';
  const ext = getAttachmentExtension({
    ...attachment,
    mime_type:
      attachment?.mime_type ||
      (detectedKind === 'pdf'
        ? 'application/pdf'
        : detectedKind === 'word'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : undefined),
  });
  if (sanitized.toLowerCase().endsWith(`.${ext}`)) {
    return sanitized;
  }
  const hasKnownExt = /\.(pdf|docx?|png|webp|jpe?g)$/i.test(sanitized);
  return hasKnownExt ? sanitized : `${sanitized}.${ext}`;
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
 * Renders a thumbnail/card for any clinical attachment (Image, PDF, or Word document):
 * - For PDF/Word: shows a clean typographic clinical file badge tile (or Drive page-1 preview when available).
 * - For Images: renders local compressed `image_data_url` or authenticated `/api/drive-image/:fileId`.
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
  const [fetchedKind, setFetchedKind] = useState<AttachmentKind | null>(null);
  const [proxyFailed, setProxyFailed] = useState(false);
  const [fallbackTier, setFallbackTier] = useState<number>(0);

  const staticKind = getAttachmentKind(attachment);
  const directDataUrl =
    attachment?.image_data_url && isSafeAttachmentImageSrc(attachment.image_data_url)
      ? attachment.image_data_url
      : undefined;
  const driveId = extractDriveFileId(attachment);
  const driveThumbFallback =
    staticKind === 'image' && driveId
      ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveId)}&sz=w1600`
      : undefined;
  const safeDirectUrl =
    staticKind === 'image' &&
    attachment?.image_url &&
    isSafeAttachmentImageSrc(attachment.image_url)
      ? attachment.image_url
      : undefined;

  useEffect(() => {
    setProxyFailed(false);
    setProxiedUrl(null);
    setFetchedKind(null);
    setFallbackTier(0);

    if (staticKind !== 'image' || directDataUrl || !driveId || !authToken) {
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
        if (!res.ok) throw new Error('Attachment fetch failed');
        const cType = String(res.headers.get('content-type') || '').toLowerCase();
        if (cType.includes('pdf')) {
          if (!cancelled) setFetchedKind('pdf');
          return;
        }
        if (cType.includes('msword') || cType.includes('wordprocessingml')) {
          if (!cancelled) setFetchedKind('word');
          return;
        }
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
  }, [staticKind, directDataUrl, driveId, authToken]);

  const effectiveKind: AttachmentKind = fetchedKind || staticKind;

  if (effectiveKind === 'pdf') {
    const extLabel = 'PDF';
    const shortName = getAttachmentDisplayName(attachment);
    return (
      <div
        className="w-full h-full flex flex-col items-center justify-center bg-rose-50/70 text-rose-800 px-1.5 py-1 text-center select-none"
        title={shortName}
      >
        <FileText className="w-5 h-5 text-rose-700 shrink-0" />
        <span className="mt-0.5 text-[10px] font-bold tracking-wider uppercase">{extLabel}</span>
      </div>
    );
  }

  if (effectiveKind === 'word') {
    const ext = getAttachmentExtension(attachment).toUpperCase();
    const shortName = getAttachmentDisplayName(attachment);
    return (
      <div
        className="w-full h-full flex flex-col items-center justify-center bg-blue-50/75 text-blue-800 px-1.5 py-1 text-center select-none"
        title={shortName}
      >
        <FileSpreadsheet className="w-5 h-5 text-blue-700 shrink-0" />
        <span className="mt-0.5 text-[10px] font-bold tracking-wider uppercase">
          {ext === 'DOC' || ext === 'DOCX' ? ext : 'DOC'}
        </span>
      </div>
    );
  }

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

export interface ClinicalAttachmentViewerProps {
  attachment: OpdImageAttachment | undefined;
  authToken?: string | null;
  alt: string;
  imageClassName?: string;
}

/**
 * Full-size viewer for Lightbox & Medical Report Viewer modals:
 * - Images: zooms cleanly via `DriveAttachmentImage`
 * - PDFs: renders inline PDF frame (`blob:` URL) + 1-click Download PDF button
 * - Word docs (.doc/.docx): displays document summary card + 1-click Download Word Document button
 */
export const ClinicalAttachmentViewer: React.FC<ClinicalAttachmentViewerProps> = ({
  attachment,
  authToken,
  alt,
  imageClassName = 'max-h-[56vh] w-auto object-contain',
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [resolvedKind, setResolvedKind] = useState<AttachmentKind>(() =>
    getAttachmentKind(attachment)
  );
  const [resolvedFilename, setResolvedFilename] = useState<string>(() =>
    sanitizeDownloadFilename(attachment, getAttachmentKind(attachment))
  );
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [docError, setDocError] = useState('');

  const staticKind = getAttachmentKind(attachment);
  const driveId = extractDriveFileId(attachment);
  const driveLink = buildDriveViewLink(attachment);
  const directDataUrl =
    attachment?.image_data_url && isSafeClinicalDataUrl(attachment.image_data_url)
      ? attachment.image_data_url
      : undefined;

  useEffect(() => {
    setBlobUrl(null);
    setDocError('');
    setResolvedKind(staticKind);
    setResolvedFilename(sanitizeDownloadFilename(attachment, staticKind));

    if (!attachment) return;

    let cancelled = false;
    let createdUrl: string | null = null;
    const controller = new AbortController();

    // If local Data URL exists for PDF/Word (or even image), create a clean Blob URL for preview/download
    if (directDataUrl) {
      const dataKind = getAttachmentKind({
        ...attachment,
        mime_type: getAttachmentMimeType(attachment),
      });
      setResolvedKind(dataKind);
      setResolvedFilename(sanitizeDownloadFilename(attachment, dataKind));
      if (dataKind !== 'image') {
        const blob = dataUrlToBlob(directDataUrl);
        if (blob) {
          createdUrl = URL.createObjectURL(blob);
          setBlobUrl(createdUrl);
        } else {
          setDocError('Unable to decode local document preview.');
        }
      }
      return () => {
        if (createdUrl) URL.revokeObjectURL(createdUrl);
      };
    }

    // No local data URL — fetch raw file from authenticated proxy (?raw=1 bypasses Drive image thumbnail)
    if (!driveId || !authToken) {
      return;
    }

    setLoadingDoc(true);
    (async () => {
      try {
        const res = await fetch(`/api/drive-image/${encodeURIComponent(driveId)}?raw=1`, {
          headers: { Authorization: `Bearer ${authToken}` },
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Unable to load attachment.');
        const cType = String(res.headers.get('content-type') || '').toLowerCase();
        const disp = String(res.headers.get('content-disposition') || '');
        const fnameMatch = disp.match(/filename="?([^";]+)"?/i);

        let actualKind: AttachmentKind = staticKind;
        if (cType.includes('pdf')) actualKind = 'pdf';
        else if (cType.includes('msword') || cType.includes('wordprocessingml')) actualKind = 'word';
        else if (cType.startsWith('image/')) actualKind = 'image';

        const blob = await res.blob();
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setResolvedKind(actualKind);
        setResolvedFilename(
          fnameMatch?.[1]?.trim() || sanitizeDownloadFilename(attachment, actualKind)
        );
        setBlobUrl(createdUrl);
      } catch {
        if (!cancelled) {
          setDocError('Preview unavailable right now. Try opening in Google Drive.');
        }
      } finally {
        if (!cancelled) {
          setLoadingDoc(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [attachment, authToken, directDataUrl, driveId, staticKind]);

  if (!attachment) {
    return (
      <div className="py-12 text-center text-zinc-400 text-xs flex flex-col items-center gap-2">
        <ImageIcon className="w-8 h-8" />
        <span>Preview unavailable</span>
      </div>
    );
  }

  if (resolvedKind === 'image') {
    return (
      <DriveAttachmentImage
        attachment={attachment}
        authToken={authToken}
        alt={alt}
        className={imageClassName}
        fallbackIconClassName="w-8 h-8 text-zinc-400"
        loadingContainerClassName="w-full py-16 flex items-center justify-center text-zinc-400"
        fallbackContainerClassName="w-full py-16 flex items-center justify-center text-zinc-400"
      />
    );
  }

  if (loadingDoc) {
    return (
      <div className="w-full py-16 flex flex-col items-center justify-center gap-2 text-zinc-500 text-xs">
        <Loader2 className="w-5 h-5 animate-spin text-teal-700" />
        <span>Loading document...</span>
      </div>
    );
  }

  if (resolvedKind === 'pdf') {
    return (
      <div className="w-full flex flex-col bg-white">
        <div className="px-3.5 py-2.5 bg-zinc-50 border-b border-zinc-200/80 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-rose-700 shrink-0" />
            <span className="text-xs font-semibold text-zinc-800 truncate">{resolvedFilename}</span>
            <span className="text-[11px] text-zinc-500 shrink-0">· PDF Document</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {blobUrl && (
              <a
                href={blobUrl}
                download={resolvedFilename}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download PDF</span>
              </a>
            )}
          </div>
        </div>
        {blobUrl ? (
          <iframe
            src={blobUrl}
            title={resolvedFilename}
            className="w-full h-[50vh] min-h-[300px] bg-zinc-100 border-0"
          />
        ) : (
          <div className="py-12 px-4 text-center text-xs text-zinc-500 space-y-2">
            <p>{docError || 'Inline PDF preview unavailable.'}</p>
            {driveLink && (
              <a
                href={driveLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 bg-white text-zinc-800 font-medium hover:bg-zinc-50"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open PDF in Google Drive</span>
              </a>
            )}
          </div>
        )}
      </div>
    );
  }

  // Word document (.doc / .docx)
  const extUpper = getAttachmentExtension(attachment).toUpperCase();
  return (
    <div className="w-full py-10 px-6 flex flex-col items-center justify-center text-center bg-white">
      <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-200/80 flex items-center justify-center text-blue-700 mb-3">
        <FileSpreadsheet className="w-7 h-7" />
      </div>
      <h4 className="text-sm font-semibold text-zinc-950 break-all max-w-md">{resolvedFilename}</h4>
      <p className="text-xs text-zinc-500 mt-1 max-w-sm">
        Microsoft Word Document ({extUpper}) — download to open in Word or view directly in Google Drive.
      </p>
      {docError && <p className="text-xs text-amber-700 mt-2">{docError}</p>}
      <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
        {blobUrl && (
          <a
            href={blobUrl}
            download={resolvedFilename}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Word Document</span>
          </a>
        )}
        {driveLink && (
          <a
            href={driveLink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-white border border-zinc-200/90 text-zinc-700 hover:bg-zinc-50 text-xs font-medium"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open in Google Drive</span>
          </a>
        )}
      </div>
    </div>
  );
};
