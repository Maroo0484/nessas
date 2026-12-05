import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';

/**
 * Waits for all <img> elements inside a container to finish loading/decoding
 * so signature PNGs are guaranteed to be painted before html2canvas capture.
 */
async function waitForImages(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
      });
    })
  );
}

export type PdfPageLayout = 'single-portrait' | 'two-up-landscape';

/**
 * Captures one or more rendered A4 document page elements and downloads them
 * as a single multi-page PDF file.
 * Supports:
 * - single portrait/landscape page per element
 * - twoUpLandscape: places 2 elements side-by-side (left & right) on each A4 landscape sheet
 */
export async function generatePdfFromElements(params: {
  pageElements: HTMLElement[];
  fileName: string;
  orientation?: 'portrait' | 'landscape';
  twoUpLandscape?: boolean;
  onProgress?: (current: number, total: number) => void;
}): Promise<void> {
  const {
    pageElements,
    fileName,
    orientation = 'portrait',
    twoUpLandscape = false,
    onProgress,
  } = params;
  if (pageElements.length === 0) return;

  const effectiveOrientation: 'portrait' | 'landscape' = twoUpLandscape
    ? 'landscape'
    : orientation;

  const pdf = new jsPDF({
    orientation: effectiveOrientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  if (twoUpLandscape) {
    const pageWidthMm = 297;
    const pageHeightMm = 210;
    const marginMm = 6;
    const gutterMm = 7;
    const slotWidthMm = (pageWidthMm - marginMm * 2 - gutterMm) / 2; // 139mm
    const slotHeightMm = pageHeightMm - marginMm * 2; // 198mm
    const centerXMm = pageWidthMm / 2; // 148.5mm

    for (let i = 0; i < pageElements.length; i += 2) {
      if (i > 0) {
        pdf.addPage('a4', 'landscape');
      }

      const pair = [pageElements[i], pageElements[i + 1] ?? null];

      // Draw subtle vertical dashed fold/cut guide line between left & right documents
      pdf.setDrawColor(203, 213, 225);
      pdf.setLineWidth(0.25);
      pdf.setLineDashPattern([2, 2], 0);
      pdf.line(centerXMm, marginMm, centerXMm, pageHeightMm - marginMm);
      pdf.setLineDashPattern([], 0);

      for (let slotIdx = 0; slotIdx < 2; slotIdx += 1) {
        const el = pair[slotIdx];
        if (!el) continue;

        onProgress?.(i + slotIdx + 1, pageElements.length);
        await waitForImages(el);

        const canvas = await html2canvas(el, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
          scrollX: 0,
          scrollY: 0,
          windowWidth: el.scrollWidth || 794,
        });

        const imgData = canvas.toDataURL('image/png');
        const imgWidthPx = canvas.width;
        const imgHeightPx = canvas.height;

        let renderWidthMm = slotWidthMm;
        let renderHeightMm = (imgHeightPx * renderWidthMm) / imgWidthPx;

        if (renderHeightMm > slotHeightMm) {
          renderHeightMm = slotHeightMm;
          renderWidthMm = (imgWidthPx * renderHeightMm) / imgHeightPx;
        }

        const slotStartXMm =
          slotIdx === 0 ? marginMm : marginMm + slotWidthMm + gutterMm;
        const xOffsetMm = slotStartXMm + (slotWidthMm - renderWidthMm) / 2;
        const yOffsetMm = marginMm;

        pdf.addImage(
          imgData,
          'PNG',
          xOffsetMm,
          yOffsetMm,
          renderWidthMm,
          renderHeightMm,
          undefined,
          'FAST'
        );
      }
    }

    pdf.save(fileName);
    return;
  }

  const pageWidthMm = effectiveOrientation === 'landscape' ? 297 : 210;
  const pageHeightMm = effectiveOrientation === 'landscape' ? 210 : 297;
  const marginMm = 10;
  const maxContentWidthMm = pageWidthMm - marginMm * 2;
  const maxContentHeightMm = pageHeightMm - marginMm * 2;

  for (let i = 0; i < pageElements.length; i += 1) {
    const el = pageElements[i];
    onProgress?.(i + 1, pageElements.length);

    await waitForImages(el);

    const canvas = await html2canvas(el, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      scrollX: 0,
      scrollY: 0,
      windowWidth:
        el.scrollWidth || (effectiveOrientation === 'landscape' ? 1122 : 794),
    });

    const imgData = canvas.toDataURL('image/png');
    const imgWidthPx = canvas.width;
    const imgHeightPx = canvas.height;

    let renderWidthMm = maxContentWidthMm;
    let renderHeightMm = (imgHeightPx * renderWidthMm) / imgWidthPx;

    if (renderHeightMm > maxContentHeightMm) {
      renderHeightMm = maxContentHeightMm;
      renderWidthMm = (imgWidthPx * renderHeightMm) / imgHeightPx;
    }

    const xOffsetMm = (pageWidthMm - renderWidthMm) / 2;
    const yOffsetMm = marginMm;

    if (i > 0) {
      pdf.addPage('a4', effectiveOrientation);
    }

    pdf.addImage(
      imgData,
      'PNG',
      xOffsetMm,
      yOffsetMm,
      renderWidthMm,
      renderHeightMm,
      undefined,
      'FAST'
    );
  }

  pdf.save(fileName);
}
