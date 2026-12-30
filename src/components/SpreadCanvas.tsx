import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Contrast,
  Maximize2,
  Minimize2,
  Move,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  ZoomIn,
} from 'lucide-react';
import {
  AlbumProject,
  BLEED,
  FrameData,
  MIN_FRAME,
  OverlaySettings,
  SAFE_INNER,
  SAFE_OUTER,
  SNAP_PX,
  Spread,
  clamp,
  spreadHeightUnits,
  spreadWidthUnits,
} from '../types/album';
import {
  computeFrameDrawLayout,
  getCachedImage,
  loadImageElement,
  paintPhotoToCtx,
  resolvePhotoUrl,
} from '../lib/render';

export type FrameDropZone = 'replace' | 'top' | 'bottom' | 'left' | 'right';

export interface FrameDropTarget {
  frameId: string;
  zone: FrameDropZone;
}

export interface SpreadCanvasHandle {
  fitToWindow: () => void;
  zoomBy: (factor: number) => void;
}

interface SpreadCanvasProps {
  album: AlbumProject;
  spread?: Spread | null;
  frames: FrameData[];
  selectedIds: string[];
  overlay: OverlaySettings;
  photoUrlMap: Map<string, string>;
  filenameUrlMap: Map<string, string>;
  onSelectIds: (ids: string[]) => void;
  onEditStart: () => void;
  onFramesPreview: (frames: FrameData[]) => void;
  onFramesCommit: (frames: FrameData[]) => void;
  onDropLibraryPhotos: (paths: string[], dropTarget: FrameDropTarget | null) => void;
  onDropExternalFiles: (files: File[], dropTarget: FrameDropTarget | null) => void;
  onRelocateFrame: (sourceId: string, targetId: string, zone: FrameDropZone) => void;
  onToggleFrameMode: (frameId: string) => void;
  onNudge: (dx: number, dy: number) => void;
  onRemoveSelected: () => void;
  onZoomChange?: (zoomPercent: number) => void;
}

const HANDLE_PX = 12;
const SCENE_MARGIN = 60;

function snapAxis(
  values: number[],
  targets: number[],
  thr: number
): { dist: number; delta: number; target: number } | null {
  let best: { dist: number; delta: number; target: number } | null = null;
  for (const v of values) {
    for (const t of targets) {
      const d = t - v;
      const ad = Math.abs(d);
      if (ad <= thr && (!best || ad < best.dist)) {
        best = { dist: ad, delta: d, target: t };
      }
    }
  }
  return best;
}

type OpState =
  | {
      type: 'move';
      startSceneX: number;
      startSceneY: number;
      initialFrames: FrameData[];
      moved: boolean;
    }
  | {
      type: 'resize';
      frameId: string;
      hx: -1 | 0 | 1;
      hy: -1 | 0 | 1;
      startSceneX: number;
      startSceneY: number;
      startRect: { x: number; y: number; w: number; h: number };
      initialFrames: FrameData[];
    }
  | {
      type: 'pan';
      frameId: string;
      startSceneX: number;
      startSceneY: number;
      startFx: number;
      startFy: number;
      initialFrames: FrameData[];
      moved: boolean;
    }
  | {
      type: 'swap';
      sourceId: string;
      curSceneX: number;
      curSceneY: number;
      targetId: string | null;
      zone: FrameDropZone;
    }
  | {
      type: 'marquee';
      startSceneX: number;
      startSceneY: number;
      curSceneX: number;
      curSceneY: number;
      additive: boolean;
      baseSelected: string[];
    }
  | {
      type: 'viewpan';
      startClientX: number;
      startClientY: number;
      startPanX: number;
      startPanY: number;
    };

export const SpreadCanvas = React.forwardRef<SpreadCanvasHandle, SpreadCanvasProps>(
  (
    {
      album,
      spread,
      frames,
      selectedIds,
      overlay,
      photoUrlMap,
      filenameUrlMap,
      onSelectIds,
      onEditStart,
      onFramesPreview,
      onFramesCommit,
      onDropLibraryPhotos,
      onDropExternalFiles,
      onRelocateFrame,
      onToggleFrameMode,
      onNudge,
      onRemoveSelected,
      onZoomChange,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    const sw = spreadWidthUnits(album, spread);
    const sh = spreadHeightUnits(album, spread);

    // Viewport transform: screenX = sceneX * scale + panX
    const transformRef = useRef({ scale: 0.4, panX: 40, panY: 40, autoFit: true });
    const opRef = useRef<OpState | null>(null);
    const snapLinesRef = useRef<{ x: number | null; y: number | null }>({ x: null, y: null });
    const dropTargetRef = useRef<FrameDropTarget | null>(null);
    const [cursor, setCursor] = useState<string>('default');
    const [spaceDown, setSpaceDown] = useState(false);
    const [viewTick, setViewTick] = useState(0);
    const [isInteracting, setIsInteracting] = useState(false);
    const [showAdjustments, setShowAdjustments] = useState(true);
    const sliderUndoActiveRef = useRef(false);

    // Keep latest props in refs for smooth RAF / event access
    const framesRef = useRef(frames);
    framesRef.current = frames;
    const selectedRef = useRef(selectedIds);
    selectedRef.current = selectedIds;
    const overlayRef = useRef(overlay);
    overlayRef.current = overlay;

    const getSnapTargets = useCallback(
      (excludeId: string, curFrames: FrameData[]) => {
        const xs = [
          0,
          sw,
          sw / 2,
          sw / 4,
          (3 * sw) / 4,
          SAFE_OUTER,
          sw / 2 - SAFE_INNER,
          sw / 2 + SAFE_INNER,
          sw - SAFE_OUTER,
        ];
        const ys = [0, sh, sh / 2, SAFE_OUTER, sh - SAFE_OUTER];
        for (const f of curFrames) {
          if (f.id === excludeId) continue;
          const fx = f.x * sw;
          const fy = f.y * sh;
          const fw = f.w * sw;
          const fh = f.h * sh;
          xs.push(fx, fx + fw / 2, fx + fw);
          ys.push(fy, fy + fh / 2, fy + fh);
        }
        return { xs, ys };
      },
      [sw, sh]
    );

    const drawDropBadge = (
      ctx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      label: string,
      scale: number
    ) => {
      ctx.save();
      const fontSize = 12 / scale;
      ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
      const textW = ctx.measureText(label).width;
      const padX = 10 / scale;
      const padY = 5 / scale;
      const boxW = textW + padX * 2;
      const boxH = fontSize + padY * 2;
      const bx = cx - boxW / 2;
      const by = cy - boxH / 2;

      ctx.fillStyle = 'rgba(20, 21, 24, 0.92)';
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 5 / scale);
      ctx.fill();

      ctx.strokeStyle = '#ffd400';
      ctx.lineWidth = 1.5 / scale;
      ctx.stroke();

      ctx.fillStyle = '#ffd400';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, cy + 0.5 / scale);
      ctx.restore();
    };

    const drawZoneOverlay = (
      ctx: CanvasRenderingContext2D,
      target: FrameData,
      zone: FrameDropZone,
      centerLabel: string,
      scale: number
    ) => {
      const fx = target.x * sw;
      const fy = target.y * sh;
      const fw = target.w * sw;
      const fh = target.h * sh;
      const barThick = 7 / scale;

      if (zone === 'replace') {
        ctx.fillStyle = 'rgba(255, 212, 0, 0.24)';
        ctx.fillRect(fx, fy, fw, fh);
        ctx.strokeStyle = '#ffd400';
        ctx.lineWidth = 3.5 / scale;
        ctx.strokeRect(fx, fy, fw, fh);
        drawDropBadge(ctx, fx + fw / 2, fy + fh / 2, centerLabel, scale);
      } else if (zone === 'top') {
        ctx.fillStyle = 'rgba(255, 212, 0, 0.22)';
        ctx.fillRect(fx, fy, fw, fh * 0.5);
        ctx.fillStyle = '#ffd400';
        ctx.fillRect(fx, fy, fw, barThick);
        drawDropBadge(ctx, fx + fw / 2, fy + Math.min(fh * 0.25, 36 / scale), 'Snap Above', scale);
      } else if (zone === 'bottom') {
        ctx.fillStyle = 'rgba(255, 212, 0, 0.22)';
        ctx.fillRect(fx, fy + fh * 0.5, fw, fh * 0.5);
        ctx.fillStyle = '#ffd400';
        ctx.fillRect(fx, fy + fh - barThick, fw, barThick);
        drawDropBadge(ctx, fx + fw / 2, fy + fh - Math.min(fh * 0.25, 36 / scale), 'Snap Below', scale);
      } else if (zone === 'left') {
        ctx.fillStyle = 'rgba(255, 212, 0, 0.22)';
        ctx.fillRect(fx, fy, fw * 0.5, fh);
        ctx.fillStyle = '#ffd400';
        ctx.fillRect(fx, fy, barThick, fh);
        drawDropBadge(ctx, fx + Math.min(fw * 0.25, 58 / scale), fy + fh / 2, 'Snap Left', scale);
      } else if (zone === 'right') {
        ctx.fillStyle = 'rgba(255, 212, 0, 0.22)';
        ctx.fillRect(fx + fw * 0.5, fy, fw * 0.5, fh);
        ctx.fillStyle = '#ffd400';
        ctx.fillRect(fx + fw - barThick, fy, barThick, fh);
        drawDropBadge(ctx, fx + fw - Math.min(fw * 0.25, 58 / scale), fy + fh / 2, 'Snap Right', scale);
      }
    };

    const redraw = useCallback(() => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const { scale, panX, panY } = transformRef.current;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Darkroom workspace background
      ctx.fillStyle = '#25272c';
      ctx.fillRect(0, 0, rect.width, rect.height);

      ctx.save();
      ctx.translate(panX, panY);
      ctx.scale(scale, scale);

      // Drop shadow under spread page
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 24 / scale;
      ctx.shadowOffsetY = 6 / scale;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sw, sh);
      ctx.restore();

      // White spread surface
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sw, sh);

      // Draw photo frames in order
      const curFrames = framesRef.current;
      const curSelected = new Set(selectedRef.current);

      for (const f of curFrames) {
        const fx = f.x * sw;
        const fy = f.y * sh;
        const fw = f.w * sw;
        const fh = f.h * sh;

        const url = resolvePhotoUrl(f.path, photoUrlMap, filenameUrlMap);
        const img = url ? getCachedImage(url) : null;

        if (img && img.complete && img.naturalWidth > 0) {
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          paintPhotoToCtx(ctx, img, fx, fy, fw, fh, f.mode, f.fx, f.fy, {
            opacity: f.opacity,
            zoom: f.zoom,
            rotation: f.rotation,
          });
          ctx.restore();
        } else {
          ctx.fillStyle = '#3f434c';
          ctx.fillRect(fx, fy, fw, fh);
          if (url) {
            loadImageElement(url).then((loaded) => {
              if (loaded) redraw();
            });
          }
        }
      }

      // Overlay (Cut, Safe, Fold, Guides)
      const ov = overlayRef.current;
      if (ov.showCut) {
        ctx.fillStyle = 'rgba(255, 70, 70, 0.35)';
        ctx.fillRect(0, 0, sw, BLEED);
        ctx.fillRect(0, sh - BLEED, sw, BLEED);
        ctx.fillRect(0, BLEED, BLEED, sh - 2 * BLEED);
        ctx.fillRect(sw - BLEED, BLEED, BLEED, sh - 2 * BLEED);
      }

      // Center fold line
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.lineWidth = 1 / scale;
      ctx.beginPath();
      ctx.moveTo(sw / 2, 0);
      ctx.lineTo(sw / 2, sh);
      ctx.stroke();

      if (ov.showSafe) {
        ctx.strokeStyle = '#3cdcaa';
        ctx.lineWidth = 1.2 / scale;
        const pw = sw / 2 - SAFE_OUTER - SAFE_INNER;
        const ph = sh - 2 * SAFE_OUTER;
        ctx.strokeRect(SAFE_OUTER, SAFE_OUTER, pw, ph);
        ctx.strokeRect(sw / 2 + SAFE_INNER, SAFE_OUTER, pw, ph);
      }

      if (ov.showGuides) {
        ctx.strokeStyle = '#2bb0ff';
        ctx.lineWidth = 1 / scale;
        ctx.beginPath();
        for (const gx of [sw / 4, sw / 2, (3 * sw) / 4]) {
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, sh);
        }
        ctx.moveTo(0, sh / 2);
        ctx.lineTo(sw, sh / 2);
        ctx.stroke();
      }

      // Selection outlines & handles drawn above overlay
      for (const f of curFrames) {
        if (!curSelected.has(f.id)) continue;
        const fx = f.x * sw;
        const fy = f.y * sh;
        const fw = f.w * sw;
        const fh = f.h * sh;

        ctx.strokeStyle = '#ffd400';
        ctx.lineWidth = 2 / scale;
        ctx.strokeRect(fx, fy, fw, fh);

        const hs = 4 / scale;
        ctx.fillStyle = '#ffd400';
        for (const hx of [fx, fx + fw / 2, fx + fw]) {
          for (const hy of [fy, fy + fh / 2, fy + fh]) {
            if (hx !== fx + fw / 2 || hy !== fy + fh / 2) {
              ctx.fillRect(hx - hs, hy - hs, 2 * hs, 2 * hs);
            }
          }
        }
      }

      // Active smart snap lines
      const { x: sx, y: sy } = snapLinesRef.current;
      if (sx !== null || sy !== null) {
        ctx.strokeStyle = '#ff3cdc';
        ctx.lineWidth = 1.5 / scale;
        ctx.beginPath();
        if (sx !== null) {
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, sh);
        }
        if (sy !== null) {
          ctx.moveTo(0, sy);
          ctx.lineTo(sw, sy);
        }
        ctx.stroke();
      }

      // Drag & Drop zone indicator (Replace center or Split top/bottom/left/right)
      const dt = dropTargetRef.current;
      if (dt) {
        const target = curFrames.find((f) => f.id === dt.frameId);
        if (target) {
          drawZoneOverlay(ctx, target, dt.zone, 'Replace Photo', scale);
        }
      }

      // Live in-spread Swap / Snap drag indicator
      if (opRef.current?.type === 'swap') {
        const swapOp = opRef.current;
        const srcFrame = curFrames.find((f) => f.id === swapOp.sourceId);
        if (srcFrame) {
          ctx.strokeStyle = 'rgba(255, 212, 0, 0.8)';
          ctx.lineWidth = 2 / scale;
          ctx.setLineDash([6 / scale, 4 / scale]);
          ctx.beginPath();
          ctx.moveTo((srcFrame.x + srcFrame.w / 2) * sw, (srcFrame.y + srcFrame.h / 2) * sh);
          ctx.lineTo(swapOp.curSceneX, swapOp.curSceneY);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (swapOp.targetId) {
          const tgt = curFrames.find((f) => f.id === swapOp.targetId);
          if (tgt) {
            drawZoneOverlay(ctx, tgt, swapOp.zone, 'Swap Photos', scale);
          }
        }
      }

      // Rubber-band marquee
      if (opRef.current?.type === 'marquee') {
        const m = opRef.current;
        const rx = Math.min(m.startSceneX, m.curSceneX);
        const ry = Math.min(m.startSceneY, m.curSceneY);
        const rw = Math.abs(m.curSceneX - m.startSceneX);
        const rh = Math.abs(m.curSceneY - m.startSceneY);
        ctx.fillStyle = 'rgba(42, 130, 218, 0.16)';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = '#2a82da';
        ctx.lineWidth = 1.2 / scale;
        ctx.strokeRect(rx, ry, rw, rh);
      }

      ctx.restore();
      ctx.restore();
    }, [sw, sh, photoUrlMap, filenameUrlMap]);

    const fitToWindow = useCallback(() => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const totalW = sw + SCENE_MARGIN * 2;
      const totalH = sh + SCENE_MARGIN * 2;
      const scale = Math.min(rect.width / totalW, rect.height / totalH);
      const panX = (rect.width - sw * scale) / 2;
      const panY = (rect.height - sh * scale) / 2;
      transformRef.current = { scale, panX, panY, autoFit: true };
      onZoomChange?.(Math.round(scale * 100));
      setViewTick((t) => t + 1);
      redraw();
    }, [sw, sh, redraw, onZoomChange]);

    const zoomBy = useCallback(
      (factor: number, anchorClientX?: number, anchorClientY?: number) => {
        const container = containerRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const ax = anchorClientX !== undefined ? anchorClientX - rect.left : rect.width / 2;
        const ay = anchorClientY !== undefined ? anchorClientY - rect.top : rect.height / 2;

        const prev = transformRef.current;
        const nextScale = clamp(prev.scale * factor, 0.08, 6.0);
        const sceneX = (ax - prev.panX) / prev.scale;
        const sceneY = (ay - prev.panY) / prev.scale;
        const nextPanX = ax - sceneX * nextScale;
        const nextPanY = ay - sceneY * nextScale;

        transformRef.current = { scale: nextScale, panX: nextPanX, panY: nextPanY, autoFit: false };
        onZoomChange?.(Math.round(nextScale * 100));
        setViewTick((t) => t + 1);
        redraw();
      },
      [redraw, onZoomChange]
    );

    useImperativeHandle(ref, () => ({ fitToWindow, zoomBy: (f) => zoomBy(f) }), [fitToWindow, zoomBy]);

    useEffect(() => {
      fitToWindow();
    }, [album.id, sw, sh, fitToWindow]);

    useEffect(() => {
      redraw();
    }, [frames, selectedIds, overlay, redraw]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;
      const ro = new ResizeObserver(() => {
        if (transformRef.current.autoFit) {
          fitToWindow();
        } else {
          redraw();
        }
      });
      ro.observe(container);
      return () => ro.disconnect();
    }, [fitToWindow, redraw]);

    // Preload images for current spread frames
    useEffect(() => {
      for (const f of frames) {
        const url = resolvePhotoUrl(f.path, photoUrlMap, filenameUrlMap);
        if (url) {
          loadImageElement(url).then((img) => {
            if (img) redraw();
          });
        }
      }
    }, [frames, photoUrlMap, filenameUrlMap, redraw]);

    // Spacebar pan modifier
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.code === 'Space' && document.activeElement === containerRef.current) {
          setSpaceDown(true);
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.code === 'Space') {
          setSpaceDown(false);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
      };
    }, []);

    const clientToScene = (clientX: number, clientY: number) => {
      const rect = containerRef.current!.getBoundingClientRect();
      const { scale, panX, panY } = transformRef.current;
      return {
        x: (clientX - rect.left - panX) / scale,
        y: (clientY - rect.top - panY) / scale,
      };
    };

    const getResizeZone = (frame: FrameData, sx: number, sy: number): [-1 | 0 | 1, -1 | 0 | 1] => {
      const fx = frame.x * sw;
      const fy = frame.y * sh;
      const fw = frame.w * sw;
      const fh = frame.h * sh;
      const lx = sx - fx;
      const ly = sy - fy;
      const m = Math.min(HANDLE_PX / transformRef.current.scale, fw / 3, fh / 3);
      const hx: -1 | 0 | 1 = lx <= m ? -1 : lx >= fw - m ? 1 : 0;
      const hy: -1 | 0 | 1 = ly <= m ? -1 : ly >= fh - m ? 1 : 0;
      return [hx, hy];
    };

    const hitTestFrame = (sx: number, sy: number, excludeId?: string): FrameData | null => {
      const pad = 5 / transformRef.current.scale;
      const cur = framesRef.current;
      for (let i = cur.length - 1; i >= 0; i--) {
        const f = cur[i];
        if (excludeId && f.id === excludeId) continue;
        const fx = f.x * sw;
        const fy = f.y * sh;
        const fw = f.w * sw;
        const fh = f.h * sh;
        if (sx >= fx - pad && sx <= fx + fw + pad && sy >= fy - pad && sy <= fy + fh + pad) {
          return f;
        }
      }
      return null;
    };

    const hasCropOverflow = (frame: FrameData): boolean => {
      const url = resolvePhotoUrl(frame.path, photoUrlMap, filenameUrlMap);
      const img = url ? getCachedImage(url) : null;
      if (!img || img.naturalWidth === 0 || img.naturalHeight === 0) {
        return frame.mode === 'fill' || (frame.zoom ?? 1) > 1.001;
      }
      const layout = computeFrameDrawLayout(
        img.naturalWidth,
        img.naturalHeight,
        frame.w * sw,
        frame.h * sh,
        frame.mode,
        frame.zoom ?? 1,
        frame.rotation ?? 0
      );
      return layout.ox > 0.5 || layout.oy > 0.5;
    };

    const updateHoverCursor = (sx: number, sy: number, ctrlOrMeta: boolean) => {
      if (spaceDown) {
        setCursor('grab');
        return;
      }
      const hit = hitTestFrame(sx, sy);
      if (!hit) {
        setCursor('default');
        return;
      }
      const isSel = selectedRef.current.includes(hit.id);
      if (isSel) {
        const [hx, hy] = getResizeZone(hit, sx, sy);
        if (hx !== 0 && hy !== 0) {
          setCursor(hx === hy ? 'nwse-resize' : 'nesw-resize');
          return;
        }
        if (hx !== 0) {
          setCursor('ew-resize');
          return;
        }
        if (hy !== 0) {
          setCursor('ns-resize');
          return;
        }
      }
      if (ctrlOrMeta) {
        setCursor('move');
        return;
      }
      if (hasCropOverflow(hit)) {
        setCursor('grab');
        return;
      }
      setCursor('move');
    };

    const computeFrameZone = (sx: number, sy: number, hit: FrameData): FrameDropZone => {
      const fx = hit.x * sw;
      const fy = hit.y * sh;
      const fw = hit.w * sw;
      const fh = hit.h * sh;
      const { scale } = transformRef.current;

      const rx = (sx - fx) / fw;
      const ry = (sy - fy) / fh;

      const edgeFracX = clamp(28 / (fw * scale), 0.14, 0.25);
      const edgeFracY = clamp(28 / (fh * scale), 0.14, 0.25);

      const candidates: Array<{ zone: FrameDropZone; pxDist: number }> = [];
      if (rx < edgeFracX) candidates.push({ zone: 'left', pxDist: (sx - fx) * scale });
      if (1 - rx < edgeFracX) candidates.push({ zone: 'right', pxDist: (fx + fw - sx) * scale });
      if (ry < edgeFracY) candidates.push({ zone: 'top', pxDist: (sy - fy) * scale });
      if (1 - ry < edgeFracY) candidates.push({ zone: 'bottom', pxDist: (fy + fh - sy) * scale });

      if (candidates.length > 0) {
        candidates.sort((a, b) => a.pxDist - b.pxDist);
        return candidates[0].zone;
      }
      return 'replace';
    };

    const windowMoveHandlerRef = useRef<(e: PointerEvent) => void>(() => {});
    const windowUpHandlerRef = useRef<(e: PointerEvent) => void>(() => {});
    const windowListeningRef = useRef(false);

    const onWinPointerMove = useCallback((e: PointerEvent) => {
      windowMoveHandlerRef.current(e);
    }, []);

    const onWinPointerUp = useCallback((e: PointerEvent) => {
      windowUpHandlerRef.current(e);
    }, []);

    const attachWindowListeners = useCallback(() => {
      if (windowListeningRef.current) return;
      windowListeningRef.current = true;
      window.addEventListener('pointermove', onWinPointerMove);
      window.addEventListener('pointerup', onWinPointerUp);
      window.addEventListener('pointercancel', onWinPointerUp);
    }, [onWinPointerMove, onWinPointerUp]);

    const detachWindowListeners = useCallback(() => {
      if (!windowListeningRef.current) return;
      windowListeningRef.current = false;
      window.removeEventListener('pointermove', onWinPointerMove);
      window.removeEventListener('pointerup', onWinPointerUp);
      window.removeEventListener('pointercancel', onWinPointerUp);
    }, [onWinPointerMove, onWinPointerUp]);

    useEffect(() => {
      return () => detachWindowListeners();
    }, [detachWindowListeners]);

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      containerRef.current?.focus();

      // Middle click or Space+Left click -> Pan viewport
      if (e.button === 1 || (e.button === 0 && spaceDown)) {
        opRef.current = {
          type: 'viewpan',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPanX: transformRef.current.panX,
          startPanY: transformRef.current.panY,
        };
        setIsInteracting(true);
        attachWindowListeners();
        setCursor('grabbing');
        return;
      }

      if (e.button !== 0) return;

      const { x: sx, y: sy } = clientToScene(e.clientX, e.clientY);
      const hit = hitTestFrame(sx, sy);

      if (!hit) {
        if (!e.shiftKey) {
          onSelectIds([]);
        }
        opRef.current = {
          type: 'marquee',
          startSceneX: sx,
          startSceneY: sy,
          curSceneX: sx,
          curSceneY: sy,
          additive: e.shiftKey,
          baseSelected: [...selectedRef.current],
        };
        setIsInteracting(true);
        attachWindowListeners();
        redraw();
        return;
      }

      const wasSelected = selectedRef.current.includes(hit.id);
      const zone = wasSelected ? getResizeZone(hit, sx, sy) : ([0, 0] as [0, 0]);

      // Resize handle on already selected frame
      if (wasSelected && (zone[0] !== 0 || zone[1] !== 0)) {
        onEditStart();
        opRef.current = {
          type: 'resize',
          frameId: hit.id,
          hx: zone[0],
          hy: zone[1],
          startSceneX: sx,
          startSceneY: sy,
          startRect: {
            x: hit.x * sw,
            y: hit.y * sh,
            w: hit.w * sw,
            h: hit.h * sh,
          },
          initialFrames: framesRef.current.map((f) => ({ ...f })),
        };
        setIsInteracting(true);
        attachWindowListeners();
        return;
      }

      // Select / multi-select
      let nextSelected: string[];
      if (e.shiftKey) {
        nextSelected = wasSelected
          ? selectedRef.current.filter((id) => id !== hit.id)
          : [...selectedRef.current, hit.id];
        onSelectIds(nextSelected);
        if (!nextSelected.includes(hit.id)) return;
      } else {
        nextSelected =
          wasSelected && selectedRef.current.length > 1 ? selectedRef.current : [hit.id];
        onSelectIds(nextSelected);
      }

      // Ctrl/Cmd/Alt + Drag OR multi-selected OR no crop overflow -> move frame container
      const forceMoveFrame = e.ctrlKey || e.metaKey || e.altKey || nextSelected.length > 1;
      if (!forceMoveFrame && hasCropOverflow(hit)) {
        onEditStart();
        opRef.current = {
          type: 'pan',
          frameId: hit.id,
          startSceneX: sx,
          startSceneY: sy,
          startFx: hit.fx,
          startFy: hit.fy,
          initialFrames: framesRef.current.map((f) => ({ ...f })),
          moved: false,
        };
        setIsInteracting(true);
        attachWindowListeners();
        setCursor('grabbing');
        return;
      }

      onEditStart();
      opRef.current = {
        type: 'move',
        startSceneX: sx,
        startSceneY: sy,
        initialFrames: framesRef.current.map((f) => ({ ...f })),
        moved: false,
      };
      setIsInteracting(true);
      attachWindowListeners();
      setCursor('move');
    };

    windowMoveHandlerRef.current = (e: PointerEvent) => {
      const op = opRef.current;
      if (!op) return;

      if (op.type === 'viewpan') {
        transformRef.current = {
          ...transformRef.current,
          panX: op.startPanX + (e.clientX - op.startClientX),
          panY: op.startPanY + (e.clientY - op.startClientY),
          autoFit: false,
        };
        setViewTick((t) => t + 1);
        redraw();
        return;
      }

      const { x: sx, y: sy } = clientToScene(e.clientX, e.clientY);

      if (op.type === 'swap') {
        const target = hitTestFrame(sx, sy, op.sourceId);
        op.curSceneX = sx;
        op.curSceneY = sy;
        op.targetId = target ? target.id : null;
        op.zone = target ? computeFrameZone(sx, sy, target) : 'replace';
        redraw();
        return;
      }

      if (op.type === 'marquee') {
        op.curSceneX = sx;
        op.curSceneY = sy;
        const rx = Math.min(op.startSceneX, sx);
        const ry = Math.min(op.startSceneY, sy);
        const rw = Math.abs(sx - op.startSceneX);
        const rh = Math.abs(sy - op.startSceneY);

        const hitIds = framesRef.current
          .filter((f) => {
            const fx = f.x * sw;
            const fy = f.y * sh;
            const fw = f.w * sw;
            const fh = f.h * sh;
            return fx < rx + rw && fx + fw > rx && fy < ry + rh && fy + fh > ry;
          })
          .map((f) => f.id);

        const combined = op.additive
          ? Array.from(new Set([...op.baseSelected, ...hitIds]))
          : hitIds;
        onSelectIds(combined);
        redraw();
        return;
      }

      if (op.type === 'move') {
        const dx = sx - op.startSceneX;
        const dy = sy - op.startSceneY;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          op.moved = true;
        }

        const selSet = new Set(selectedRef.current);
        let snapX: number | null = null;
        let snapY: number | null = null;
        let snapDx = dx;
        let snapDy = dy;

        if (overlayRef.current.snapEnabled && selSet.size === 1) {
          const targetFrame = op.initialFrames.find((f) => selSet.has(f.id));
          if (targetFrame) {
            const thr = SNAP_PX / transformRef.current.scale;
            const { xs, ys } = getSnapTargets(targetFrame.id, op.initialFrames);
            const rawX = targetFrame.x * sw + dx;
            const rawY = targetFrame.y * sh + dy;
            const fw = targetFrame.w * sw;
            const fh = targetFrame.h * sh;

            const bx = snapAxis([rawX, rawX + fw / 2, rawX + fw], xs, thr);
            const by = snapAxis([rawY, rawY + fh / 2, rawY + fh], ys, thr);
            if (bx) {
              snapDx += bx.delta;
              snapX = bx.target;
            }
            if (by) {
              snapDy += by.delta;
              snapY = by.target;
            }
          }
        }

        snapLinesRef.current = { x: snapX, y: snapY };
        const next = op.initialFrames.map((f) =>
          selSet.has(f.id)
            ? {
                ...f,
                x: (f.x * sw + snapDx) / sw,
                y: (f.y * sh + snapDy) / sh,
              }
            : f
        );
        onFramesPreview(next);
        return;
      }

      if (op.type === 'resize') {
        const dx = sx - op.startSceneX;
        const dy = sy - op.startSceneY;
        const r0 = op.startRect;
        let l = r0.x;
        let t = r0.y;
        let r = r0.x + r0.w;
        let b = r0.y + r0.h;

        if (op.hx < 0) l += dx;
        else if (op.hx > 0) r += dx;
        if (op.hy < 0) t += dy;
        else if (op.hy > 0) b += dy;

        let snapX: number | null = null;
        let snapY: number | null = null;

        if (overlayRef.current.snapEnabled) {
          const thr = SNAP_PX / transformRef.current.scale;
          const { xs, ys } = getSnapTargets(op.frameId, op.initialFrames);
          if (op.hx !== 0) {
            const best = snapAxis([op.hx < 0 ? l : r], xs, thr);
            if (best) {
              if (op.hx < 0) l += best.delta;
              else r += best.delta;
              snapX = best.target;
            }
          }
          if (op.hy !== 0) {
            const best = snapAxis([op.hy < 0 ? t : b], ys, thr);
            if (best) {
              if (op.hy < 0) t += best.delta;
              else b += best.delta;
              snapY = best.target;
            }
          }
        }

        if (e.shiftKey && op.hx !== 0 && op.hy !== 0) {
          const ar = r0.w / r0.h;
          const w2 = Math.max(r - l, (b - t) * ar);
          const h2 = w2 / ar;
          if (op.hx < 0) l = r - w2;
          else r = l + w2;
          if (op.hy < 0) t = b - h2;
          else b = t + h2;
        }

        if (r - l < MIN_FRAME) {
          if (op.hx < 0) l = r - MIN_FRAME;
          else r = l + MIN_FRAME;
        }
        if (b - t < MIN_FRAME) {
          if (op.hy < 0) t = b - MIN_FRAME;
          else b = t + MIN_FRAME;
        }

        snapLinesRef.current = { x: snapX, y: snapY };
        const next = op.initialFrames.map((f) =>
          f.id === op.frameId
            ? {
                ...f,
                x: l / sw,
                y: t / sh,
                w: (r - l) / sw,
                h: (b - t) / sh,
              }
            : f
        );
        onFramesPreview(next);
        return;
      }

      if (op.type === 'pan') {
        const target = op.initialFrames.find((f) => f.id === op.frameId);
        if (!target) return;
        const url = resolvePhotoUrl(target.path, photoUrlMap, filenameUrlMap);
        const img = url ? getCachedImage(url) : null;
        if (!img || img.naturalWidth === 0 || img.naturalHeight === 0) return;

        const dx = sx - op.startSceneX;
        const dy = sy - op.startSceneY;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          op.moved = true;
        }

        const fw = target.w * sw;
        const fh = target.h * sh;
        const layout = computeFrameDrawLayout(
          img.naturalWidth,
          img.naturalHeight,
          fw,
          fh,
          target.mode,
          target.zoom ?? 1,
          target.rotation ?? 0
        );

        const cos = Math.cos(layout.rad);
        const sin = Math.sin(layout.rad);
        const ldx = dx * cos + dy * sin;
        const ldy = -dx * sin + dy * cos;

        const nextFx = layout.ox > 0.01 ? clamp(op.startFx - ldx / layout.ox, 0, 1) : op.startFx;
        const nextFy = layout.oy > 0.01 ? clamp(op.startFy - ldy / layout.oy, 0, 1) : op.startFy;

        const next = op.initialFrames.map((f) =>
          f.id === op.frameId ? { ...f, fx: nextFx, fy: nextFy } : f
        );
        onFramesPreview(next);
      }
    };

    windowUpHandlerRef.current = () => {
      const op = opRef.current;
      opRef.current = null;
      snapLinesRef.current = { x: null, y: null };
      detachWindowListeners();
      setIsInteracting(false);

      if (!op) return;

      if (op.type === 'viewpan' || op.type === 'marquee') {
        setCursor(spaceDown ? 'grab' : 'default');
        redraw();
        return;
      }

      if (op.type === 'swap') {
        setCursor('default');
        if (op.targetId && op.targetId !== op.sourceId) {
          onRelocateFrame(op.sourceId, op.targetId, op.zone);
        }
        redraw();
        return;
      }

      if ((op.type === 'move' || op.type === 'pan') && !op.moved) {
        setCursor('default');
        redraw();
        return;
      }

      setCursor('default');
      onFramesCommit(framesRef.current);
    };

    const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (opRef.current) return;
      const { x: sx, y: sy } = clientToScene(e.clientX, e.clientY);
      updateHoverCursor(sx, sy, e.ctrlKey || e.metaKey || e.altKey);
    };

    // Start Move or Swap/Snap directly from the selected frame micro-toolbar
    const startHandleDrag = (e: React.PointerEvent, mode: 'move' | 'swap', frame: FrameData) => {
      e.stopPropagation();
      e.preventDefault();

      const { x: sx, y: sy } = clientToScene(e.clientX, e.clientY);
      setIsInteracting(true);

      if (mode === 'move') {
        onEditStart();
        opRef.current = {
          type: 'move',
          startSceneX: sx,
          startSceneY: sy,
          initialFrames: framesRef.current.map((f) => ({ ...f })),
          moved: false,
        };
        setCursor('move');
      } else {
        opRef.current = {
          type: 'swap',
          sourceId: frame.id,
          curSceneX: sx,
          curSceneY: sy,
          targetId: null,
          zone: 'replace',
        };
        setCursor('grabbing');
      }

      attachWindowListeners();
      redraw();
    };

    const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = Math.pow(1.12, -e.deltaY / 100);
        zoomBy(factor, e.clientX, e.clientY);
      } else {
        transformRef.current = {
          ...transformRef.current,
          panX: transformRef.current.panX - e.deltaX,
          panY: transformRef.current.panY - e.deltaY,
          autoFit: false,
        };
        setViewTick((t) => t + 1);
        redraw();
      }
    };

    const computeDropTarget = (clientX: number, clientY: number): FrameDropTarget | null => {
      const { x: sx, y: sy } = clientToScene(clientX, clientY);
      const hit = hitTestFrame(sx, sy);
      if (!hit) {
        dropTargetRef.current = null;
        return null;
      }

      const target: FrameDropTarget = { frameId: hit.id, zone: computeFrameZone(sx, sy, hit) };
      dropTargetRef.current = target;
      return target;
    };

    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
      const types = Array.from(e.dataTransfer.types);
      if (
        types.includes('application/x-albumcraft-photos') ||
        types.includes('Files')
      ) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        computeDropTarget(e.clientX, e.clientY);
        redraw();
      }
    };

    const handleDragLeave = () => {
      dropTargetRef.current = null;
      redraw();
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const target = computeDropTarget(e.clientX, e.clientY);
      dropTargetRef.current = null;
      redraw();

      const raw = e.dataTransfer.getData('application/x-albumcraft-photos');
      if (raw) {
        try {
          const paths = JSON.parse(raw) as string[];
          if (Array.isArray(paths) && paths.length > 0) {
            onDropLibraryPhotos(paths, target);
          }
        } catch {
          // ignore
        }
        return;
      }

      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        onDropExternalFiles(Array.from(e.dataTransfer.files), target);
      }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        onNudge(dx, dy);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onRemoveSelected();
      }
    };

    // Slider adjustment helpers (push a single undo snapshot per drag/keyboard edit)
    const beginSliderEdit = () => {
      if (!sliderUndoActiveRef.current) {
        sliderUndoActiveRef.current = true;
        onEditStart();
      }
    };

    const previewFramePatch = (frameId: string, patch: Partial<FrameData>) => {
      beginSliderEdit();
      const next = framesRef.current.map((f) => (f.id === frameId ? { ...f, ...patch } : f));
      onFramesPreview(next);
    };

    const commitSliderEdit = () => {
      if (!sliderUndoActiveRef.current) return;
      sliderUndoActiveRef.current = false;
      onFramesCommit(framesRef.current);
    };

    const commitFramePatch = (frameId: string, patch: Partial<FrameData>) => {
      sliderUndoActiveRef.current = false;
      onEditStart();
      const next = framesRef.current.map((f) => (f.id === frameId ? { ...f, ...patch } : f));
      onFramesCommit(next);
    };

    // Compute floating micro-toolbar and adjustment panel positions for single selected frame
    const singleSelectedFrame =
      !isInteracting && selectedIds.length === 1
        ? frames.find((f) => f.id === selectedIds[0]) || null
        : null;

    const selOpacity = clamp(singleSelectedFrame?.opacity ?? 1, 0, 1);
    const selZoom = clamp(singleSelectedFrame?.zoom ?? 1, 1, 4);
    const selRotation = clamp(singleSelectedFrame?.rotation ?? 0, -180, 180);
    const hasAdjustments =
      Math.abs(selOpacity - 1) > 0.005 ||
      Math.abs(selZoom - 1) > 0.005 ||
      Math.abs(selRotation) > 0.2;

    let toolbarStyle: React.CSSProperties | null = null;
    let adjustPanelStyle: React.CSSProperties | null = null;
    if (singleSelectedFrame && containerRef.current) {
      void viewTick;
      const { scale, panX, panY } = transformRef.current;
      const leftPx = singleSelectedFrame.x * sw * scale + panX;
      const topPx = singleSelectedFrame.y * sh * scale + panY;
      const widthPx = singleSelectedFrame.w * sw * scale;
      const heightPx = singleSelectedFrame.h * sh * scale;
      const containerW = containerRef.current.clientWidth;
      const containerH = containerRef.current.clientHeight;

      const centerX = clamp(leftPx + widthPx / 2, 145, Math.max(145, containerW - 145));
      const barTop = topPx > 44 ? topPx - 38 : topPx + 8;

      toolbarStyle = {
        left: `${centerX}px`,
        top: `${barTop}px`,
        transform: 'translateX(-50%)',
      };

      const panelH = hasAdjustments ? 124 : 102;
      const belowTop = topPx + heightPx + 10;
      const panelCenterX = clamp(leftPx + widthPx / 2, 138, Math.max(138, containerW - 138));
      const maxTop = Math.max(52, containerH - panelH - 12);
      const panelTop = belowTop + panelH <= containerH - 10 ? Math.max(52, belowTop) : maxTop;

      adjustPanelStyle = {
        left: `${panelCenterX}px`,
        top: `${panelTop}px`,
        transform: 'translateX(-50%)',
      };
    }

    return (
      <div
        ref={containerRef}
        tabIndex={0}
        onWheel={handleWheel}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onKeyDown={handleKeyDown}
        className="relative flex-1 min-w-0 min-h-0 overflow-hidden bg-[#25272c] outline-none"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handleCanvasPointerMove}
          style={{ cursor }}
          className="block w-full h-full touch-none"
        />

        {/* Selected Frame Micro-Toolbar (Move container, Swap/Snap, Fill/Fit, Adjustments, Remove) */}
        {singleSelectedFrame && toolbarStyle && (
          <div
            style={toolbarStyle}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute z-20 flex items-center gap-0.5 px-1.5 py-1 rounded-md bg-[#141518]/95 border border-zinc-700/90 shadow-xl text-zinc-200 select-none backdrop-blur-sm"
          >
            <button
              type="button"
              onPointerDown={(e) => startHandleDrag(e, 'move', singleSelectedFrame)}
              title="Drag to move frame position"
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium hover:bg-zinc-800 cursor-move whitespace-nowrap"
            >
              <Move className="w-3.5 h-3.5 text-yellow-400" />
              <span>Move</span>
            </button>
            <button
              type="button"
              onPointerDown={(e) => startHandleDrag(e, 'swap', singleSelectedFrame)}
              title="Drag onto center of another frame to swap, or onto an edge to snap above/below/left/right"
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium hover:bg-zinc-800 cursor-grab whitespace-nowrap"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-blue-400" />
              <span>Swap / Snap</span>
            </button>
            <div className="w-px h-3.5 bg-zinc-700 mx-0.5" />
            <button
              type="button"
              onClick={() => onToggleFrameMode(singleSelectedFrame.id)}
              title={singleSelectedFrame.mode === 'fill' ? 'Switch to Fit' : 'Switch to Fill'}
              className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white transition-colors"
            >
              {singleSelectedFrame.mode === 'fill' ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowAdjustments((v) => !v)}
              title={showAdjustments ? 'Hide image adjustments' : 'Show image adjustments'}
              className={`relative p-1 rounded transition-colors ${
                showAdjustments
                  ? 'bg-zinc-700/90 text-yellow-400'
                  : 'hover:bg-zinc-800 text-zinc-300 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {hasAdjustments && !showAdjustments && (
                <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-yellow-400" />
              )}
            </button>
            <button
              type="button"
              onClick={onRemoveSelected}
              title="Remove photo from spread"
              className="p-1 rounded hover:bg-red-500/20 text-zinc-300 hover:text-red-400 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Selected Frame Image Adjustments Panel (Opacity, Zoom/Magnification, Rotate) */}
        {singleSelectedFrame && showAdjustments && adjustPanelStyle && (
          <div
            style={adjustPanelStyle}
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            className="absolute z-20 w-[256px] px-3 py-2.5 rounded-lg bg-[#141518]/95 border border-zinc-700/90 shadow-2xl text-zinc-200 select-none backdrop-blur-sm"
          >
            <div className="flex flex-col gap-2.5">
              {/* Opacity */}
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => commitFramePatch(singleSelectedFrame.id, { opacity: 1 })}
                  title="Reset opacity to 100%"
                  className="text-zinc-400 hover:text-white transition-colors shrink-0"
                >
                  <Contrast className="w-3.5 h-3.5" />
                </button>
                <input
                  type="range"
                  aria-label="Opacity"
                  min={0}
                  max={1}
                  step={0.01}
                  value={selOpacity}
                  onPointerDown={beginSliderEdit}
                  onChange={(e) =>
                    previewFramePatch(singleSelectedFrame.id, {
                      opacity: parseFloat(e.target.value),
                    })
                  }
                  onPointerUp={commitSliderEdit}
                  onPointerCancel={commitSliderEdit}
                  onKeyUp={commitSliderEdit}
                  onBlur={commitSliderEdit}
                  className="flex-1 h-1 rounded-full appearance-none bg-zinc-700 accent-zinc-100 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => commitFramePatch(singleSelectedFrame.id, { opacity: 1 })}
                  title="Click to reset opacity"
                  className="w-10 text-right text-[11px] font-medium tabular-nums text-zinc-300 hover:text-white transition-colors shrink-0"
                >
                  {Math.round(selOpacity * 100)}%
                </button>
              </div>

              {/* Zoom / Magnification */}
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => commitFramePatch(singleSelectedFrame.id, { zoom: 1, fx: 0.5, fy: 0.5 })}
                  title="Reset zoom to 1.0×"
                  className="text-zinc-400 hover:text-white transition-colors shrink-0"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <input
                  type="range"
                  aria-label="Zoom"
                  min={1}
                  max={4}
                  step={0.01}
                  value={selZoom}
                  onPointerDown={beginSliderEdit}
                  onChange={(e) =>
                    previewFramePatch(singleSelectedFrame.id, {
                      zoom: parseFloat(e.target.value),
                    })
                  }
                  onPointerUp={commitSliderEdit}
                  onPointerCancel={commitSliderEdit}
                  onKeyUp={commitSliderEdit}
                  onBlur={commitSliderEdit}
                  className="flex-1 h-1 rounded-full appearance-none bg-zinc-700 accent-zinc-100 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => commitFramePatch(singleSelectedFrame.id, { zoom: 1, fx: 0.5, fy: 0.5 })}
                  title="Click to reset zoom"
                  className="w-10 text-right text-[11px] font-medium tabular-nums text-zinc-300 hover:text-white transition-colors shrink-0"
                >
                  {selZoom.toFixed(1)}×
                </button>
              </div>

              {/* Rotate */}
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => commitFramePatch(singleSelectedFrame.id, { rotation: 0 })}
                  title="Reset rotation to 0°"
                  className="text-zinc-400 hover:text-white transition-colors shrink-0"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <div className="relative flex-1 flex items-center">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-px h-2.5 bg-zinc-500/80"
                  />
                  <input
                    type="range"
                    aria-label="Rotate"
                    min={-180}
                    max={180}
                    step={1}
                    value={selRotation}
                    onPointerDown={beginSliderEdit}
                    onChange={(e) =>
                      previewFramePatch(singleSelectedFrame.id, {
                        rotation: parseFloat(e.target.value),
                      })
                    }
                    onPointerUp={commitSliderEdit}
                    onPointerCancel={commitSliderEdit}
                    onKeyUp={commitSliderEdit}
                    onBlur={commitSliderEdit}
                    className="relative z-10 w-full h-1 rounded-full appearance-none bg-zinc-700 accent-zinc-100 cursor-pointer"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => commitFramePatch(singleSelectedFrame.id, { rotation: 0 })}
                  title="Click to reset rotation"
                  className="w-10 text-right text-[11px] font-medium tabular-nums text-zinc-300 hover:text-white transition-colors shrink-0"
                >
                  {Math.round(selRotation)}°
                </button>
              </div>

              {hasAdjustments && (
                <div className="flex justify-end pt-1 border-t border-zinc-800">
                  <button
                    type="button"
                    onClick={() =>
                      commitFramePatch(singleSelectedFrame.id, {
                        opacity: 1,
                        zoom: 1,
                        rotation: 0,
                        fx: 0.5,
                        fy: 0.5,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset adjustments</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {frames.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="px-5 py-3 rounded-lg bg-zinc-900/80 border border-zinc-700/70 text-xs text-zinc-300 shadow-lg">
              Drag photos from the left Images panel or double-click a thumbnail to design this spread
            </div>
          </div>
        )}
      </div>
    );
  }
);

SpreadCanvas.displayName = 'SpreadCanvas';
