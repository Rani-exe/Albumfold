import { AlbumProject, FrameMode, Spread, spreadHeightUnits, spreadWidthUnits } from '../types/album';

const imageCache = new Map<string, HTMLImageElement>();
const inflightLoads = new Map<string, Promise<HTMLImageElement | null>>();

export function getCachedImage(url: string): HTMLImageElement | null {
  return imageCache.get(url) ?? null;
}

export function loadImageElement(url: string): Promise<HTMLImageElement | null> {
  const cached = imageCache.get(url);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }
  const existing = inflightLoads.get(url);
  if (existing) return existing;

  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageCache.set(url, img);
      inflightLoads.delete(url);
      resolve(img);
    };
    img.onerror = () => {
      inflightLoads.delete(url);
      resolve(null);
    };
    img.src = url;
  });

  inflightLoads.set(url, p);
  return p;
}

export function resolvePhotoUrl(
  framePath: string,
  photoUrlMap: Map<string, string>,
  filenameUrlMap: Map<string, string>
): string | null {
  if (photoUrlMap.has(framePath)) {
    return photoUrlMap.get(framePath)!;
  }
  const baseName = framePath.split(/[/\\]/).pop()?.toLowerCase();
  if (baseName && filenameUrlMap.has(baseName)) {
    return filenameUrlMap.get(baseName)!;
  }
  if (framePath.startsWith('/src/assets/') || framePath.startsWith('blob:') || framePath.startsWith('data:')) {
    return framePath;
  }
  return null;
}

export function paintPhotoToCtx(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  mode: FrameMode,
  fx: number,
  fy: number,
  cropRatio?: [number, number] | null
): void {
  const rawW = img.naturalWidth || img.width;
  const rawH = img.naturalHeight || img.height;
  if (rawW === 0 || rawH === 0 || rw <= 0 || rh <= 0) return;

  // Optional aspect crop (used by Layout Picker 1:1 / 3:2 tools)
  let sxOffset = 0;
  let syOffset = 0;
  let iw = rawW;
  let ih = rawH;
  if (cropRatio) {
    const targetRatio = cropRatio[0] / cropRatio[1];
    if (rawW / rawH > targetRatio) {
      iw = Math.round(rawH * targetRatio);
      sxOffset = Math.floor((rawW - iw) / 2);
    } else {
      ih = Math.round(rawW / targetRatio);
      syOffset = Math.floor((rawH - ih) / 2);
    }
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(rx, ry, rw, rh);
  ctx.clip();

  if (mode === 'fit') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(rx, ry, rw, rh);
    const sc = Math.min(rw / iw, rh / ih);
    const dw = iw * sc;
    const dh = ih * sc;
    const dx = rx + (rw - dw) / 2;
    const dy = ry + (rh - dh) / 2;
    ctx.drawImage(img, sxOffset, syOffset, iw, ih, dx, dy, dw, dh);
  } else {
    const sc = Math.max(rw / iw, rh / ih);
    const sw = rw / sc;
    const sh = rh / sc;
    const sx = sxOffset + (iw - sw) * fx;
    const sy = syOffset + (ih - sh) * fy;
    ctx.drawImage(img, sx, sy, sw, sh, rx, ry, rw, rh);
  }

  ctx.restore();
}

export async function renderSpreadToCanvas(
  album: AlbumProject,
  spread: Spread,
  outW: number,
  photoUrlMap: Map<string, string>,
  filenameUrlMap: Map<string, string>,
  cropRatio?: [number, number] | null
): Promise<HTMLCanvasElement> {
  const swUnits = spreadWidthUnits(album);
  const shUnits = spreadHeightUnits(album);
  const scale = outW / swUnits;
  const outH = Math.max(1, Math.round(shUnits * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);

  // Preload all frame images concurrently
  const loaded = await Promise.all(
    spread.frames.map(async (f) => {
      const url = resolvePhotoUrl(f.path, photoUrlMap, filenameUrlMap);
      if (!url) return null;
      return loadImageElement(url);
    })
  );

  spread.frames.forEach((f, idx) => {
    const img = loaded[idx];
    const x0 = Math.round(f.x * swUnits * scale);
    const y0 = Math.round(f.y * shUnits * scale);
    const x1 = Math.round((f.x + f.w) * swUnits * scale);
    const y1 = Math.round((f.y + f.h) * shUnits * scale);
    const rw = Math.max(1, x1 - x0);
    const rh = Math.max(1, y1 - y0);

    if (!img) {
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(x0, y0, rw, rh);
      return;
    }

    paintPhotoToCtx(ctx, img, x0, y0, rw, rh, f.mode, f.fx, f.fy, cropRatio);
  });

  return canvas;
}

export async function renderSpreadToDataUrl(
  album: AlbumProject,
  spread: Spread,
  outW: number,
  photoUrlMap: Map<string, string>,
  filenameUrlMap: Map<string, string>,
  quality = 0.85,
  cropRatio?: [number, number] | null
): Promise<string> {
  const canvas = await renderSpreadToCanvas(album, spread, outW, photoUrlMap, filenameUrlMap, cropRatio);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Injects JFIF APP0 DPI metadata (units=1 inch, xDensity=dpi, yDensity=dpi)
 * into a JPEG binary buffer so print labs and Photoshop read the exact DPI.
 */
function setJpegDpi(buffer: ArrayBuffer, dpi: number): Blob {
  const view = new Uint8Array(buffer);
  // Check JPEG SOI (0xFF 0xD8) and JFIF APP0 marker (0xFF 0xE0)
  if (
    view.length > 18 &&
    view[0] === 0xff &&
    view[1] === 0xd8 &&
    view[2] === 0xff &&
    view[3] === 0xe0 &&
    view[6] === 0x4a && // 'J'
    view[7] === 0x46 && // 'F'
    view[8] === 0x49 && // 'I'
    view[9] === 0x46    // 'F'
  ) {
    const copy = new Uint8Array(view);
    copy[13] = 1; // 1 = dots per inch
    copy[14] = (dpi >> 8) & 0xff;
    copy[15] = dpi & 0xff;
    copy[16] = (dpi >> 8) & 0xff;
    copy[17] = dpi & 0xff;
    return new Blob([copy], { type: 'image/jpeg' });
  }
  return new Blob([buffer], { type: 'image/jpeg' });
}

export async function renderSpreadToJpegBlob(
  album: AlbumProject,
  spread: Spread,
  outW: number,
  dpi: number,
  photoUrlMap: Map<string, string>,
  filenameUrlMap: Map<string, string>
): Promise<Blob> {
  const canvas = await renderSpreadToCanvas(album, spread, outW, photoUrlMap, filenameUrlMap);
  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode JPEG spread'))),
      'image/jpeg',
      0.95
    );
  });
  const buf = await rawBlob.arrayBuffer();
  return setJpegDpi(buf, dpi);
}
