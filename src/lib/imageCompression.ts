const MAX_DIMENSION = 1024;
const TARGET_MAX_CHARS = 260000;

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('사진 파일을 읽을 수 없습니다.'));
    };
    img.src = objectUrl;
  });
}

/**
 * Compresses a camera-captured or gallery photo into a compact JPEG data URL
 * guaranteed to fit cleanly within Firestore photo subcollection size limits (<= 300KB).
 */
export async function compressPhotoToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('이미지 파일만 첨부할 수 있습니다.');
  }

  const img = await loadImageFromFile(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  let width = srcWidth;
  let height = srcHeight;
  if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
    if (width >= height) {
      height = Math.round((height * MAX_DIMENSION) / width);
      width = MAX_DIMENSION;
    } else {
      width = Math.round((width * MAX_DIMENSION) / height);
      height = MAX_DIMENSION;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('브라우저에서 사진 처리를 지원하지 않습니다.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  // Step down JPEG quality / scale until strictly under TARGET_MAX_CHARS
  const qualities = [0.74, 0.62, 0.5, 0.38];
  for (const q of qualities) {
    const dataUrl = canvas.toDataURL('image/jpeg', q);
    if (dataUrl.length <= TARGET_MAX_CHARS) {
      return dataUrl;
    }
  }

  // Final fallback: resize down to 720px max
  const smallCanvas = document.createElement('canvas');
  const ratio = Math.min(720 / canvas.width, 720 / canvas.height, 1);
  smallCanvas.width = Math.max(1, Math.round(canvas.width * ratio));
  smallCanvas.height = Math.max(1, Math.round(canvas.height * ratio));
  const smallCtx = smallCanvas.getContext('2d');
  if (!smallCtx) {
    throw new Error('사진 압축 중 오류가 발생했습니다.');
  }
  smallCtx.fillStyle = '#ffffff';
  smallCtx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
  smallCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);

  const fallbackUrl = smallCanvas.toDataURL('image/jpeg', 0.55);
  if (fallbackUrl.length > 295000) {
    throw new Error('사진 용량이 너무 큽니다. 다른 사진으로 다시 시도해 주세요.');
  }
  return fallbackUrl;
}
