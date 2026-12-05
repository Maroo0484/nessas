export type PrintOrientation = 'portrait' | 'landscape';

const PRINT_CONTAINER_ID = 'ness-print-container';
const PRINT_STYLE_ID = 'ness-print-page-style';
const BODY_PRINT_CLASS = 'ness-printing-active';

let activeCleanup: (() => void) | null = null;

function cleanupPrintArtifacts(): void {
  if (activeCleanup) {
    const fn = activeCleanup;
    activeCleanup = null;
    fn();
    return;
  }
  document.body.classList.remove(BODY_PRINT_CLASS);
  document.getElementById(PRINT_CONTAINER_ID)?.remove();
  document.getElementById(PRINT_STYLE_ID)?.remove();
}

/**
 * Prints ONLY the specified DOM element cleanly without modal overlays, toolbars,
 * or underlying app backgrounds. Supports multi-page documents and portrait/landscape A4.
 */
export function printDocumentElement(
  sourceEl: HTMLElement | null,
  options: { orientation?: PrintOrientation; title?: string } = {}
): void {
  if (!sourceEl) {
    window.print();
    return;
  }

  cleanupPrintArtifacts();

  const { orientation = 'portrait', title } = options;
  const previousTitle = document.title;

  // Inject page orientation style dynamically so landscape reports print in landscape
  const styleEl = document.createElement('style');
  styleEl.id = PRINT_STYLE_ID;
  styleEl.textContent = `@media print { @page { size: A4 ${orientation}; margin: 10mm; } }`;
  document.head.appendChild(styleEl);

  // Clone the document node into a dedicated top-level print container
  const container = document.createElement('div');
  container.id = PRINT_CONTAINER_ID;
  container.setAttribute('data-orientation', orientation);

  const cloned = sourceEl.cloneNode(true) as HTMLElement;
  container.appendChild(cloned);
  document.body.appendChild(container);
  document.body.classList.add(BODY_PRINT_CLASS);

  if (title) {
    document.title = title;
  }

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.removeEventListener('afterprint', cleanup);
    document.body.classList.remove(BODY_PRINT_CLASS);
    container.remove();
    styleEl.remove();
    if (title) {
      document.title = previousTitle;
    }
    if (activeCleanup === cleanup) {
      activeCleanup = null;
    }
  };

  activeCleanup = cleanup;
  window.addEventListener('afterprint', cleanup);

  // Wait for cloned images (if any aren't loaded yet) and a layout frame before printing
  const imgs = Array.from(container.querySelectorAll('img'));
  const waitForImages = Promise.all(
    imgs.map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
          })
    )
  );

  void waitForImages.then(() => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
      });
    });
  });
}

const PX_PER_MM = 96 / 25.4;

function runPrintWithContainer(params: {
  container: HTMLElement;
  pageCss: string;
  title?: string;
}): void {
  const { container, pageCss, title } = params;
  const previousTitle = document.title;

  const styleEl = document.createElement('style');
  styleEl.id = PRINT_STYLE_ID;
  styleEl.textContent = pageCss;
  document.head.appendChild(styleEl);

  document.body.appendChild(container);
  document.body.classList.add(BODY_PRINT_CLASS);

  if (title) {
    document.title = title;
  }

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.removeEventListener('afterprint', cleanup);
    document.body.classList.remove(BODY_PRINT_CLASS);
    container.remove();
    styleEl.remove();
    if (title) {
      document.title = previousTitle;
    }
    if (activeCleanup === cleanup) {
      activeCleanup = null;
    }
  };

  activeCleanup = cleanup;
  window.addEventListener('afterprint', cleanup);

  const imgs = Array.from(container.querySelectorAll('img'));
  const waitForImages = Promise.all(
    imgs.map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
          })
    )
  );

  void waitForImages.then(() => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
      });
    });
  });
}

/**
 * Prints an array of rendered A4 document page elements either:
 * - twoUpLandscape = true: 2 pages side-by-side (left & right) on each A4 landscape sheet
 * - twoUpLandscape = false: 1 page per A4 portrait sheet
 */
export function printDocumentPages(
  pageElements: HTMLElement[],
  options: { twoUpLandscape?: boolean; title?: string } = {}
): void {
  if (pageElements.length === 0) return;

  cleanupPrintArtifacts();

  const { twoUpLandscape = true, title } = options;

  const container = document.createElement('div');
  container.id = PRINT_CONTAINER_ID;
  container.setAttribute(
    'data-orientation',
    twoUpLandscape ? 'landscape' : 'portrait'
  );

  if (!twoUpLandscape) {
    const slotWPx = 190 * PX_PER_MM;
    const slotHPx = 277 * PX_PER_MM;

    pageElements.forEach((el, idx) => {
      const sheet = document.createElement('div');
      sheet.className =
        idx < pageElements.length - 1
          ? 'ness-single-sheet print-page-break'
          : 'ness-single-sheet';

      const sourceW = Math.max(1, el.scrollWidth || el.offsetWidth || 794);
      const sourceH = Math.max(1, el.scrollHeight || el.offsetHeight || 1122);
      const scale = Math.min(slotWPx / sourceW, slotHPx / sourceH, 1);

      const scaler = document.createElement('div');
      scaler.style.width = `${sourceW}px`;
      scaler.style.transform = `scale(${scale})`;
      scaler.style.transformOrigin = 'top left';
      scaler.style.marginLeft = `${Math.max(0, (slotWPx - sourceW * scale) / 2)}px`;
      scaler.appendChild(el.cloneNode(true));

      sheet.appendChild(scaler);
      container.appendChild(sheet);
    });

    runPrintWithContainer({
      container,
      pageCss: '@media print { @page { size: A4 portrait; margin: 10mm; } }',
      title,
    });
    return;
  }

  // 2-up A4 Landscape (297mm x 210mm, 6mm margin -> 285mm x 198mm printable, 7mm center gap -> 2 x 139mm slots)
  const slotWPx = 139 * PX_PER_MM;
  const slotHPx = 196 * PX_PER_MM;

  for (let i = 0; i < pageElements.length; i += 2) {
    const isLastSheet = i + 2 >= pageElements.length;
    const sheet = document.createElement('div');
    sheet.className = isLastSheet
      ? 'ness-two-up-sheet'
      : 'ness-two-up-sheet print-page-break';

    const divider = document.createElement('div');
    divider.className = 'ness-two-up-divider';
    sheet.appendChild(divider);

    const pair = [pageElements[i], pageElements[i + 1] ?? null];
    for (const el of pair) {
      const slot = document.createElement('div');
      slot.className = 'ness-two-up-slot';

      if (el) {
        const sourceW = Math.max(1, el.scrollWidth || el.offsetWidth || 794);
        const sourceH = Math.max(1, el.scrollHeight || el.offsetHeight || 1122);
        const scale = Math.min(slotWPx / sourceW, slotHPx / sourceH, 1);
        const scaledW = sourceW * scale;

        const scaler = document.createElement('div');
        scaler.className = 'ness-two-up-scaler';
        scaler.style.width = `${sourceW}px`;
        scaler.style.transform = `scale(${scale})`;
        scaler.style.transformOrigin = 'top left';
        scaler.style.marginLeft = `${Math.max(0, (slotWPx - scaledW) / 2)}px`;
        scaler.appendChild(el.cloneNode(true));
        slot.appendChild(scaler);
      }

      sheet.appendChild(slot);
    }

    container.appendChild(sheet);
  }

  runPrintWithContainer({
    container,
    pageCss: '@media print { @page { size: A4 landscape; margin: 6mm; } }',
    title,
  });
}
