import JSZip from 'jszip';
import { formatUnitPart } from './validation';

export interface ExportablePhotoItem {
  seq?: number;
  caption?: string;
  dataUrl: string;
}

export interface PhotoExportUnitGroup {
  siteName: string;
  workDate: string;
  dong: string;
  ho: string;
  photos: ExportablePhotoItem[];
}

function sanitizePathSegment(raw: string, fallback = '항목'): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/\.+$/g, '')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

function parseImageDataUrl(dataUrl: string): {
  base64: string;
  ext: string;
} | null {
  const match = /^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  const mimeSubtype = match[1].toLowerCase();
  const base64 = match[2];
  let ext = 'jpg';
  if (mimeSubtype === 'png') ext = 'png';
  else if (mimeSubtype === 'webp') ext = 'webp';
  else if (mimeSubtype === 'gif') ext = 'gif';
  else if (mimeSubtype === 'jpeg' || mimeSubtype === 'jpg') ext = 'jpg';
  return { base64, ext };
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 4000);
}

/**
 * Packages photos from one or more work reports / work orders into a single ZIP
 * archive organized cleanly by site/date/unit folder and triggers browser download.
 */
export async function exportPhotosToZip(params: {
  groups: PhotoExportUnitGroup[];
  zipFileName: string;
  singleUnitMode?: boolean;
  onZipStart?: () => void;
}): Promise<number> {
  const { groups, zipFileName, singleUnitMode = false, onZipStart } = params;
  const zip = new JSZip();

  const nonEmptyGroups = groups.filter((g) => g.photos.length > 0);
  if (nonEmptyGroups.length === 0) {
    throw new Error('다운로드할 사진이 없습니다.');
  }

  const uniqueSites = new Set(
    nonEmptyGroups.map((g) => g.siteName.trim()).filter(Boolean)
  );
  const groupBySiteFolder = !singleUnitMode && uniqueSites.size > 1;
  const usedFolderPaths = new Map<string, number>();

  let addedPhotoCount = 0;

  for (const group of nonEmptyGroups) {
    const safeSite = sanitizePathSegment(group.siteName, '현장');
    const safeDate = sanitizePathSegment(group.workDate, '날짜미상');
    const safeDong = sanitizePathSegment(formatUnitPart(group.dong, '동'), '동');
    const safeHo = sanitizePathSegment(formatUnitPart(group.ho, '호'), '호');
    const unitBase = `${safeDate}_${safeDong}_${safeHo}`;

    let targetFolder: JSZip = zip;
    if (!singleUnitMode) {
      const basePath = groupBySiteFolder ? `${safeSite}/${unitBase}` : unitBase;
      const prevCount = usedFolderPaths.get(basePath) ?? 0;
      usedFolderPaths.set(basePath, prevCount + 1);
      const finalPath = prevCount === 0 ? basePath : `${basePath}_${prevCount + 1}`;
      const folder = zip.folder(finalPath);
      if (folder) {
        targetFolder = folder;
      }
    }

    const usedFileNames = new Set<string>();

    group.photos.forEach((photo, idx) => {
      const parsed = parseImageDataUrl(photo.dataUrl);
      if (!parsed) return;

      const num = String(photo.seq ?? idx + 1).padStart(2, '0');
      const rawCaption = (photo.caption ?? '').trim();
      const safeCaption = rawCaption
        ? sanitizePathSegment(rawCaption.slice(0, 30), '')
        : '';

      const baseName = singleUnitMode
        ? safeCaption
          ? `${safeDong}_${safeHo}_${num}_${safeCaption}`
          : `${safeDong}_${safeHo}_${num}`
        : safeCaption
          ? `${num}_${safeCaption}`
          : `${num}`;

      let candidate = `${baseName}.${parsed.ext}`;
      let suffix = 2;
      while (usedFileNames.has(candidate)) {
        candidate = `${baseName}_${suffix}.${parsed.ext}`;
        suffix += 1;
      }
      usedFileNames.add(candidate);

      targetFolder.file(candidate, parsed.base64, {
        base64: true,
        compression: 'STORE',
      });
      addedPhotoCount += 1;
    });
  }

  if (addedPhotoCount === 0) {
    throw new Error('유효한 사진 파일이 없어 다운로드할 수 없습니다.');
  }

  onZipStart?.();

  const safeZipName = zipFileName.toLowerCase().endsWith('.zip')
    ? zipFileName
    : `${zipFileName}.zip`;

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
  });

  triggerBlobDownload(blob, safeZipName);
  return addedPhotoCount;
}
