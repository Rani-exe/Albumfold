import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Grid2x2,
  LayoutGrid,
  Magnet,
  Maximize2,
  Minimize2,
  Redo2,
  Save,
  Scan,
  Scissors,
  ShieldCheck,
  Square,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AlbumProject,
  CoverConfig,
  FrameData,
  FrameMode,
  OverlaySettings,
  PhotoAsset,
  UndoStack,
  clamp,
  createId,
  getSpreadDimensions,
  getSpreadLabel,
  hasCoverSpread,
  spreadHeightUnits,
  spreadWidthUnits,
} from '../types/album';
import { LAYOUTS, getAutoLayoutName } from '../lib/layouts';
import {
  getCachedImage,
  loadImageElement,
  renderSpreadToDataUrl,
  renderSpreadToJpegBlob,
  resolvePhotoUrl,
} from '../lib/render';
import { FrameDropTarget, FrameDropZone, SpreadCanvas, SpreadCanvasHandle } from './SpreadCanvas';
import { SortMode, ThumbPanel } from './ThumbPanel';
import { SpreadStrip } from './SpreadStrip';
import { LayoutPickerModal } from './LayoutPickerModal';
import { ExportModal, ExportRequest } from './ExportModal';
import { CoverSettingsModal } from './CoverSettingsModal';

interface EditorViewProps {
  initialAlbum: AlbumProject;
  photos: PhotoAsset[];
  onImportFiles: (files: File[]) => Promise<PhotoAsset[]>;
  onRemovePhotos: (paths: string[]) => Promise<void> | void;
  onSaveProject: (album: AlbumProject) => Promise<AlbumProject>;
  onExportProjectFile: (album: AlbumProject) => void;
  onBackToHome: () => void;
}

export const EditorView: React.FC<EditorViewProps> = ({
  initialAlbum,
  photos,
  onImportFiles,
  onRemovePhotos,
  onSaveProject,
  onExportProjectFile,
  onBackToHome,
}) => {
  const [album, setAlbum] = useState<AlbumProject>(initialAlbum);
  const [curIndex, setCurIndex] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>('Ready');
  const [sortMode, setSortMode] = useState<SortMode>('date');
  const [hideUsed, setHideUsed] = useState(false);
  const [zoomPct, setZoomPct] = useState(40);
  const [overlay, setOverlay] = useState<OverlaySettings>({
    showCut: true,
    showSafe: true,
    showGuides: true,
    snapEnabled: true,
  });

  const [layoutsOpen, setLayoutsOpen] = useState(false);
  const [coverModalOpen, setCoverModalOpen] = useState(false);
  const [confirmDeleteSpread, setConfirmDeleteSpread] = useState(false);
  const [confirmUnsavedExit, setConfirmUnsavedExit] = useState(false);

  // Export state
  const [exportState, setExportState] = useState<{
    open: boolean;
    isExporting: boolean;
    current: number;
    total: number;
    doneMessage: string | null;
    errorMessage: string | null;
  }>({
    open: false,
    isExporting: false,
    current: 0,
    total: 0,
    doneMessage: null,
    errorMessage: null,
  });
  const exportCancelledRef = useRef(false);

  const canvasRef = useRef<SpreadCanvasHandle>(null);
  const undoStackRef = useRef(new UndoStack());
  const [, setUndoTick] = useState(0);

  const refreshUndoUI = useCallback(() => setUndoTick((n) => n + 1), []);

  const photoUrlMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of photos) {
      m.set(p.path, p.url);
    }
    return m;
  }, [photos]);

  const filenameUrlMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of photos) {
      m.set(p.name.toLowerCase(), p.url);
    }
    return m;
  }, [photos]);

  const currentSpread = album.spreads[curIndex] || album.spreads[0];
  const frames = currentSpread ? currentSpread.frames : [];

  const usedPaths = useMemo(() => {
    const s = new Set<string>();
    for (const sp of album.spreads) {
      for (const f of sp.frames) {
        s.add(f.path);
      }
    }
    return s;
  }, [album.spreads]);

  const showStatus = useCallback((msg: string) => {
    setStatusMsg(msg);
  }, []);

  const updateSpreadFrames = useCallback(
    (spreadIdx: number, nextFrames: FrameData[], markDirty = true) => {
      setAlbum((prev) => {
        const spreads = prev.spreads.map((sp, i) =>
          i === spreadIdx ? { ...sp, frames: nextFrames } : sp
        );
        return { ...prev, spreads };
      });
      if (markDirty) setDirty(true);
    },
    []
  );

  const pushUndoForCurrent = useCallback(() => {
    undoStackRef.current.push(curIndex, frames);
    refreshUndoUI();
  }, [curIndex, frames, refreshUndoUI]);

  const handleUndo = useCallback(() => {
    const entry = undoStackRef.current.undo((idx) => album.spreads[idx]?.frames || []);
    if (!entry) return;
    updateSpreadFrames(entry.spreadIndex, entry.frames, true);
    if (entry.spreadIndex !== curIndex) {
      setCurIndex(entry.spreadIndex);
    }
    setSelectedIds([]);
    refreshUndoUI();
  }, [album.spreads, curIndex, updateSpreadFrames, refreshUndoUI]);

  const handleRedo = useCallback(() => {
    const entry = undoStackRef.current.redo((idx) => album.spreads[idx]?.frames || []);
    if (!entry) return;
    updateSpreadFrames(entry.spreadIndex, entry.frames, true);
    if (entry.spreadIndex !== curIndex) {
      setCurIndex(entry.spreadIndex);
    }
    setSelectedIds([]);
    refreshUndoUI();
  }, [album.spreads, curIndex, updateSpreadFrames, refreshUndoUI]);

  const handleSave = useCallback(async (): Promise<boolean> => {
    try {
      let cover = album.cover;
      if (album.spreads[0]) {
        cover = await renderSpreadToDataUrl(
          album,
          album.spreads[0],
          480,
          photoUrlMap,
          filenameUrlMap,
          0.85
        );
      }
      const saved = await onSaveProject({ ...album, cover });
      setAlbum(saved);
      setDirty(false);
      showStatus(`Saved "${saved.name}"`);
      return true;
    } catch (err) {
      showStatus(err instanceof Error ? err.message : 'Save failed');
      return false;
    }
  }, [album, photoUrlMap, filenameUrlMap, onSaveProject, showStatus]);

  const applyLayout = useCallback(
    (
      layoutName: string,
      mode: FrameMode = 'fill',
      targetFrames?: FrameData[],
      orderedPaths?: string[],
      skipUndoPush = false
    ) => {
      const rects = LAYOUTS[layoutName];
      if (!rects) {
        showStatus(`Layout "${layoutName}" not found`);
        return;
      }

      const items = targetFrames || frames;
      if (items.length === 0) return;

      if (!skipUndoPush) {
        pushUndoForCurrent();
      }

      const itemIds = new Set(items.map((it) => it.id));
      let cursor = 0;

      const nextFrames = frames.map((f) => {
        if (!itemIds.has(f.id)) return f;
        const idx = cursor++;
        if (idx >= rects.length) return f;
        const [fx, fy, fw, fh] = rects[idx];
        const nextPath = orderedPaths && orderedPaths[idx] ? orderedPaths[idx] : f.path;
        return {
          ...f,
          path: nextPath,
          x: fx,
          y: fy,
          w: fw,
          h: fh,
          mode,
          fx: mode === 'fit' ? 0.5 : f.fx,
          fy: mode === 'fit' ? 0.5 : f.fy,
        };
      });

      updateSpreadFrames(curIndex, nextFrames, true);
      showStatus(`Applied "${layoutName}"`);
    },
    [frames, curIndex, pushUndoForCurrent, updateSpreadFrames, showStatus]
  );

  const addPhotosToSpread = useCallback(
    (paths: string[], dropTarget: FrameDropTarget | null = null) => {
      if (paths.length === 0) return;
      pushUndoForCurrent();

      if (dropTarget) {
        const targetIdx = frames.findIndex((f) => f.id === dropTarget.frameId);
        if (targetIdx >= 0) {
          const target = frames[targetIdx];

          // 1. Center drop -> Replace existing photo inside its container
          if (dropTarget.zone === 'replace') {
            const next = frames.map((f) =>
              f.id === target.id
                ? { ...f, path: paths[0], fx: 0.5, fy: 0.5, zoom: 1, rotation: 0 }
                : f
            );
            updateSpreadFrames(curIndex, next, true);
            setSelectedIds([target.id]);
            showStatus('Replaced photo in frame');
            return;
          }

          // 2. Edge drop -> Snap & split target frame above, below, left, or right
          const sw = spreadWidthUnits(album, currentSpread);
          const sh = spreadHeightUnits(album, currentSpread);
          const { x, y, w, h } = target;
          const k = paths.length;
          const gapX = Math.min(w * 0.08, 12 / sw);
          const gapY = Math.min(h * 0.08, 12 / sh);

          let updatedTarget: FrameData = target;
          let insertedFrames: FrameData[] = [];

          if (dropTarget.zone === 'top' || dropTarget.zone === 'bottom') {
            const halfH = (h - gapY) / 2;
            const newW = (w - gapX * (k - 1)) / k;
            const newY = dropTarget.zone === 'top' ? y : y + halfH + gapY;
            const existY = dropTarget.zone === 'top' ? y + halfH + gapY : y;

            updatedTarget = { ...target, y: existY, h: halfH };
            insertedFrames = paths.map((p, i) => ({
              id: createId('fr'),
              path: p,
              x: x + i * (newW + gapX),
              y: newY,
              w: newW,
              h: halfH,
              mode: 'fill',
              fx: 0.5,
              fy: 0.5,
            }));
          } else {
            const halfW = (w - gapX) / 2;
            const newH = (h - gapY * (k - 1)) / k;
            const newX = dropTarget.zone === 'left' ? x : x + halfW + gapX;
            const existX = dropTarget.zone === 'left' ? x + halfW + gapX : x;

            updatedTarget = { ...target, x: existX, w: halfW };
            insertedFrames = paths.map((p, i) => ({
              id: createId('fr'),
              path: p,
              x: newX,
              y: y + i * (newH + gapY),
              w: halfW,
              h: newH,
              mode: 'fill',
              fx: 0.5,
              fy: 0.5,
            }));
          }

          const next = [...frames];
          next[targetIdx] = updatedTarget;
          const insertPos =
            dropTarget.zone === 'top' || dropTarget.zone === 'left' ? targetIdx : targetIdx + 1;
          next.splice(insertPos, 0, ...insertedFrames);

          updateSpreadFrames(curIndex, next, true);
          setSelectedIds(insertedFrames.map((f) => f.id));
          const dirLabel =
            dropTarget.zone === 'top'
              ? 'above'
              : dropTarget.zone === 'bottom'
              ? 'below'
              : dropTarget.zone === 'left'
              ? 'to left of'
              : 'to right of';
          showStatus(`Snapped ${k} photo(s) ${dirLabel} frame`);
          return;
        }
      }

      // Default drop on empty spread -> append & auto-layout
      const newFrames: FrameData[] = paths.map((p) => ({
        id: createId('fr'),
        path: p,
        x: 0,
        y: 0,
        w: 0.5,
        h: 0.5,
        mode: 'fill',
        fx: 0.5,
        fy: 0.5,
      }));

      const combined = [...frames, ...newFrames];
      const autoName = getAutoLayoutName(combined.length);
      const rects = autoName ? LAYOUTS[autoName] : null;

      const laidOut = rects
        ? combined.map((f, idx) => {
            if (idx >= rects.length) return f;
            const [fx, fy, fw, fh] = rects[idx];
            return { ...f, x: fx, y: fy, w: fw, h: fh, mode: 'fill' as FrameMode };
          })
        : combined;

      updateSpreadFrames(curIndex, laidOut, true);
      setSelectedIds(newFrames.map((f) => f.id));
      showStatus(
        autoName
          ? `Added ${paths.length} photo(s) · ${autoName}`
          : `Added ${paths.length} photo(s)`
      );
    },
    [album, currentSpread, frames, curIndex, pushUndoForCurrent, updateSpreadFrames, showStatus]
  );

  const handleDropExternalFiles = useCallback(
    async (files: File[], dropTarget: FrameDropTarget | null) => {
      const imported = await onImportFiles(files);
      if (imported.length > 0) {
        addPhotosToSpread(
          imported.map((p) => p.path),
          dropTarget
        );
      }
    },
    [onImportFiles, addPhotosToSpread]
  );

  const handleRelocateFrame = useCallback(
    (sourceId: string, targetId: string, zone: FrameDropZone) => {
      const src = frames.find((f) => f.id === sourceId);
      const tgt = frames.find((f) => f.id === targetId);
      if (!src || !tgt || src.id === tgt.id) return;

      pushUndoForCurrent();

      // Center drop -> swap the two photos in place
      if (zone === 'replace') {
        const next = frames.map((f) => {
          if (f.id === src.id) {
            return { ...f, path: tgt.path, fx: 0.5, fy: 0.5, zoom: 1, rotation: 0 };
          }
          if (f.id === tgt.id) {
            return { ...f, path: src.path, fx: 0.5, fy: 0.5, zoom: 1, rotation: 0 };
          }
          return f;
        });
        updateSpreadFrames(curIndex, next, true);
        setSelectedIds([tgt.id]);
        showStatus('Swapped photos');
        return;
      }

      // Edge drop -> remove source frame from old spot and snap/split target frame
      const remaining = frames.filter((f) => f.id !== src.id);
      const targetIdx = remaining.findIndex((f) => f.id === tgt.id);
      if (targetIdx < 0) return;

      const sw = spreadWidthUnits(album, currentSpread);
      const sh = spreadHeightUnits(album, currentSpread);
      const { x, y, w, h } = tgt;
      const gapX = Math.min(w * 0.08, 12 / sw);
      const gapY = Math.min(h * 0.08, 12 / sh);

      let updatedTarget: FrameData = tgt;
      let movedFrame: FrameData;

      if (zone === 'top' || zone === 'bottom') {
        const halfH = (h - gapY) / 2;
        const newY = zone === 'top' ? y : y + halfH + gapY;
        const existY = zone === 'top' ? y + halfH + gapY : y;

        updatedTarget = { ...tgt, y: existY, h: halfH };
        movedFrame = {
          ...src,
          x,
          y: newY,
          w,
          h: halfH,
          fx: 0.5,
          fy: 0.5,
        };
      } else {
        const halfW = (w - gapX) / 2;
        const newX = zone === 'left' ? x : x + halfW + gapX;
        const existX = zone === 'left' ? x + halfW + gapX : x;

        updatedTarget = { ...tgt, x: existX, w: halfW };
        movedFrame = {
          ...src,
          x: newX,
          y,
          w: halfW,
          h,
          fx: 0.5,
          fy: 0.5,
        };
      }

      remaining[targetIdx] = updatedTarget;
      const insertPos = zone === 'top' || zone === 'left' ? targetIdx : targetIdx + 1;
      remaining.splice(insertPos, 0, movedFrame);

      updateSpreadFrames(curIndex, remaining, true);
      setSelectedIds([movedFrame.id]);
      const dirLabel =
        zone === 'top'
          ? 'above'
          : zone === 'bottom'
          ? 'below'
          : zone === 'left'
          ? 'to left of'
          : 'to right of';
      showStatus(`Snapped photo ${dirLabel} frame`);
    },
    [album, currentSpread, frames, curIndex, pushUndoForCurrent, updateSpreadFrames, showStatus]
  );

  const handleToggleFrameMode = useCallback(
    (frameId: string) => {
      const target = frames.find((f) => f.id === frameId);
      if (!target) return;
      pushUndoForCurrent();
      const nextMode: FrameMode = target.mode === 'fill' ? 'fit' : 'fill';
      const next = frames.map((f) => (f.id === frameId ? { ...f, mode: nextMode } : f));
      updateSpreadFrames(curIndex, next, true);
      showStatus(`Switched frame to ${nextMode === 'fill' ? 'Fill' : 'Fit'}`);
    },
    [frames, curIndex, pushUndoForCurrent, updateSpreadFrames, showStatus]
  );

  const setSelectedMode = useCallback(
    (mode: FrameMode) => {
      if (selectedIds.length === 0) return;
      pushUndoForCurrent();
      const selSet = new Set(selectedIds);
      const next = frames.map((f) => (selSet.has(f.id) ? { ...f, mode } : f));
      updateSpreadFrames(curIndex, next, true);
    },
    [selectedIds, frames, curIndex, pushUndoForCurrent, updateSpreadFrames]
  );

  const fitToOriginalShape = useCallback(async () => {
    if (selectedIds.length === 0) return;
    pushUndoForCurrent();

    const sw = spreadWidthUnits(album, currentSpread);
    const sh = spreadHeightUnits(album, currentSpread);
    const selSet = new Set(selectedIds);

    const next = await Promise.all(
      frames.map(async (f) => {
        if (!selSet.has(f.id)) return f;
        const url = resolvePhotoUrl(f.path, photoUrlMap, filenameUrlMap);
        let img = url ? getCachedImage(url) : null;
        if (!img && url) {
          img = await loadImageElement(url);
        }
        if (!img || img.naturalHeight === 0) return f;

        const ar = img.naturalWidth / img.naturalHeight;
        const fw = f.w * sw;
        const fh = f.h * sh;
        const cx = f.x * sw + fw / 2;
        const cy = f.y * sh + fh / 2;

        let w = fw;
        let h = fw / ar;
        if (h > sh) {
          h = sh;
          w = h * ar;
        }
        if (w > sw) {
          w = sw;
          h = w / ar;
        }

        const nx = clamp(cx - w / 2, 0, sw - w);
        const ny = clamp(cy - h / 2, 0, sh - h);
        return {
          ...f,
          x: nx / sw,
          y: ny / sh,
          w: w / sw,
          h: h / sh,
          mode: 'fill' as FrameMode,
          fx: 0.5,
          fy: 0.5,
          zoom: 1,
          rotation: 0,
        };
      })
    );

    updateSpreadFrames(curIndex, next, true);
  }, [selectedIds, album, currentSpread, frames, curIndex, photoUrlMap, filenameUrlMap, pushUndoForCurrent, updateSpreadFrames]);

  const removeSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    pushUndoForCurrent();
    const selSet = new Set(selectedIds);
    const next = frames.filter((f) => !selSet.has(f.id));
    updateSpreadFrames(curIndex, next, true);
    setSelectedIds([]);
  }, [selectedIds, frames, curIndex, pushUndoForCurrent, updateSpreadFrames]);

  const handleRemoveLibraryPhotos = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      await onRemovePhotos(paths);
      const removeSet = new Set(paths);

      let removedAnyFrame = false;
      setAlbum((prev) => {
        const nextSpreads = prev.spreads.map((sp) => {
          const filtered = sp.frames.filter((f) => !removeSet.has(f.path));
          if (filtered.length !== sp.frames.length) {
            removedAnyFrame = true;
            return { ...sp, frames: filtered };
          }
          return sp;
        });
        return removedAnyFrame ? { ...prev, spreads: nextSpreads } : prev;
      });

      if (removedAnyFrame) {
        setSelectedIds((prev) =>
          prev.filter((id) => {
            const frame = frames.find((f) => f.id === id);
            return frame ? !removeSet.has(frame.path) : false;
          })
        );
        undoStackRef.current.reset();
        refreshUndoUI();
        setDirty(true);
      }

      showStatus(`Removed ${paths.length} ${paths.length === 1 ? 'photo' : 'photos'} from project`);
    },
    [onRemovePhotos, frames, refreshUndoUI, showStatus]
  );

  const nudgeSelected = useCallback(
    (dx: number, dy: number) => {
      if (selectedIds.length === 0) return;
      pushUndoForCurrent();
      const sw = spreadWidthUnits(album, currentSpread);
      const sh = spreadHeightUnits(album, currentSpread);
      const selSet = new Set(selectedIds);
      const next = frames.map((f) => {
        if (!selSet.has(f.id)) return f;
        const nx = clamp(f.x * sw + dx, 0, sw - f.w * sw);
        const ny = clamp(f.y * sh + dy, 0, sh - f.h * sh);
        return { ...f, x: nx / sw, y: ny / sh };
      });
      updateSpreadFrames(curIndex, next, true);
    },
    [selectedIds, album, currentSpread, frames, curIndex, pushUndoForCurrent, updateSpreadFrames]
  );

  const addSpread = () => {
    const insertAt = album.spreads.length;
    const nextSpreads = [...album.spreads, { id: createId('sp'), frames: [] }];
    const nextAlbum = { ...album, spreads: nextSpreads };
    setAlbum(nextAlbum);
    setCurIndex(insertAt);
    setSelectedIds([]);
    undoStackRef.current.reset();
    refreshUndoUI();
    setDirty(true);
    showStatus(`Added ${getSpreadLabel(nextAlbum, insertAt)}`);
  };

  const requestDeleteSpread = () => {
    if (album.spreads[curIndex]?.isCover) {
      showStatus('The cover page is locked and cannot be deleted');
      return;
    }
    if (album.spreads.length <= 1) {
      showStatus('An album needs at least one spread');
      return;
    }
    setConfirmDeleteSpread(true);
  };

  const confirmDeleteCurrentSpread = () => {
    setConfirmDeleteSpread(false);
    if (album.spreads.length <= 1 || album.spreads[curIndex]?.isCover) return;
    const nextSpreads = album.spreads.filter((_, i) => i !== curIndex);
    setAlbum((prev) => ({ ...prev, spreads: nextSpreads }));
    setCurIndex(Math.min(curIndex, nextSpreads.length - 1));
    setSelectedIds([]);
    undoStackRef.current.reset();
    refreshUndoUI();
    setDirty(true);
  };

  const reorderSpreads = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    if (hasCoverSpread(album) && (fromIdx === 0 || toIdx === 0)) return;
    const nextSpreads = [...album.spreads];
    const [moved] = nextSpreads.splice(fromIdx, 1);
    nextSpreads.splice(toIdx, 0, moved);

    let nextCur = curIndex;
    if (curIndex === fromIdx) nextCur = toIdx;
    else if (fromIdx < curIndex && curIndex <= toIdx) nextCur -= 1;
    else if (toIdx <= curIndex && curIndex < fromIdx) nextCur += 1;

    const nextAlbum = { ...album, spreads: nextSpreads };
    setAlbum(nextAlbum);
    setCurIndex(nextCur);
    undoStackRef.current.reset();
    refreshUndoUI();
    setDirty(true);
    showStatus(`Moved spread to ${getSpreadLabel(nextAlbum, toIdx)}`);
  };

  const handleSaveCoverSettings = (nextCoverConfig: CoverConfig | null) => {
    setCoverModalOpen(false);
    const currentlyHasCover = hasCoverSpread(album);

    if (!nextCoverConfig) {
      if (!currentlyHasCover) return;
      const remaining = album.spreads.filter((sp, i) => !(i === 0 && sp.isCover));
      const nextSpreads = remaining.length > 0 ? remaining : [{ id: createId('sp'), frames: [] }];
      const nextCur = curIndex === 0 ? 0 : Math.min(curIndex - 1, nextSpreads.length - 1);
      setAlbum((prev) => ({
        ...prev,
        coverConfig: null,
        spreads: nextSpreads,
      }));
      setCurIndex(nextCur);
      setSelectedIds([]);
      undoStackRef.current.reset();
      refreshUndoUI();
      setDirty(true);
      showStatus('Removed cover page');
      return;
    }

    if (!currentlyHasCover) {
      const nextSpreads = [
        { id: createId('sp'), isCover: true, frames: [] },
        ...album.spreads,
      ];
      setAlbum((prev) => ({
        ...prev,
        coverConfig: nextCoverConfig,
        spreads: nextSpreads,
      }));
      setCurIndex(0);
      setSelectedIds([]);
      undoStackRef.current.reset();
      refreshUndoUI();
      setDirty(true);
      showStatus(
        `Added cover page (${nextCoverConfig.width_in}×${nextCoverConfig.height_in} in · ${nextCoverConfig.dpi} DPI)`
      );
      return;
    }

    setAlbum((prev) => ({
      ...prev,
      coverConfig: nextCoverConfig,
    }));
    setDirty(true);
    showStatus(
      `Updated cover to ${nextCoverConfig.width_in}×${nextCoverConfig.height_in} in · ${nextCoverConfig.dpi} DPI`
    );
  };

  const openExportWizard = useCallback(() => {
    exportCancelledRef.current = false;
    setExportState({
      open: true,
      isExporting: false,
      current: 0,
      total: album.spreads.length,
      doneMessage: null,
      errorMessage: null,
    });
  }, [album.spreads.length]);

  const handleStartExport = useCallback(
    async (req: ExportRequest) => {
      const safeName =
        album.name.replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '') || 'Album';

      if (req.format === 'albumcraft') {
        onExportProjectFile(album);
        setExportState({
          open: true,
          isExporting: false,
          current: 1,
          total: 1,
          doneMessage: `Downloaded ${safeName}.albumfold project file.`,
          errorMessage: null,
        });
        return;
      }

      exportCancelledRef.current = false;
      const n = album.spreads.length;

      if (req.format === 'pdf') {
        const useClientProof = Boolean(req.pdfDpi && req.pdfDpi < album.dpi);
        const firstDims = getSpreadDimensions(album, album.spreads[0]);
        const firstOrient = firstDims.width_in >= firstDims.height_in ? 'landscape' : 'portrait';

        setExportState({
          open: true,
          isExporting: true,
          current: 0,
          total: n,
          doneMessage: null,
          errorMessage: null,
        });

        try {
          const doc = new jsPDF({
            orientation: firstOrient,
            unit: 'in',
            format: [firstDims.width_in, firstDims.height_in],
            compress: true,
          });

          for (let i = 0; i < n; i++) {
            if (exportCancelledRef.current) return;
            const sp = album.spreads[i];
            const dims = getSpreadDimensions(album, sp);
            const targetDpi = useClientProof ? Math.min(dims.dpi, req.pdfDpi!) : dims.dpi;
            const outW = Math.round(dims.width_in * targetDpi);
            const orientation = dims.width_in >= dims.height_in ? 'landscape' : 'portrait';

            const dataUrl = await renderSpreadToDataUrl(
              album,
              sp,
              outW,
              photoUrlMap,
              filenameUrlMap,
              0.92
            );
            if (exportCancelledRef.current) return;
            if (i > 0) {
              doc.addPage([dims.width_in, dims.height_in], orientation);
            }
            doc.addImage(
              dataUrl,
              'JPEG',
              0,
              0,
              dims.width_in,
              dims.height_in,
              undefined,
              'FAST'
            );
            setExportState((s) => ({ ...s, current: i + 1 }));
          }

          const pdfBlob = doc.output('blob');
          if (exportCancelledRef.current) return;
          triggerBlobDownload(pdfBlob, `${safeName}.pdf`);
          setExportState((s) => ({
            ...s,
            isExporting: false,
            doneMessage: `Exported ${safeName}.pdf (${n} ${n === 1 ? 'spread' : 'pages'}, ${album.width_in}×${album.height_in} in${useClientProof ? ` at ${req.pdfDpi} DPI proof` : ' print resolution'}).`,
          }));
        } catch (err) {
          setExportState((s) => ({
            ...s,
            isExporting: false,
            errorMessage: err instanceof Error ? err.message : 'PDF export failed',
          }));
        }
        return;
      }

      // Print-ready JPEGs
      const outW = Math.round(album.width_in * album.dpi);
      setExportState({
        open: true,
        isExporting: true,
        current: 0,
        total: n,
        doneMessage: null,
        errorMessage: null,
      });

      try {
        if (n === 1) {
          const sp = album.spreads[0];
          const dims = getSpreadDimensions(album, sp);
          const spOutW = Math.round(dims.width_in * dims.dpi);
          const fileName = sp.isCover ? 'cover.jpg' : 'spread_01.jpg';
          const blob = await renderSpreadToJpegBlob(
            album,
            sp,
            spOutW,
            dims.dpi,
            photoUrlMap,
            filenameUrlMap
          );
          if (exportCancelledRef.current) return;
          setExportState((s) => ({ ...s, current: 1 }));
          triggerBlobDownload(blob, fileName);
          setExportState((s) => ({
            ...s,
            isExporting: false,
            doneMessage: `Exported ${fileName} (${spOutW}px wide at ${dims.dpi} DPI).`,
          }));
        } else {
          const zip = new JSZip();
          let interiorSeq = 0;
          for (let i = 0; i < n; i++) {
            if (exportCancelledRef.current) return;
            const sp = album.spreads[i];
            const dims = getSpreadDimensions(album, sp);
            const spOutW = Math.round(dims.width_in * dims.dpi);
            const blob = await renderSpreadToJpegBlob(
              album,
              sp,
              spOutW,
              dims.dpi,
              photoUrlMap,
              filenameUrlMap
            );
            if (exportCancelledRef.current) return;
            const fileName = sp.isCover
              ? 'cover.jpg'
              : `spread_${String(++interiorSeq).padStart(2, '0')}.jpg`;
            zip.file(fileName, blob);
            setExportState((s) => ({ ...s, current: i + 1 }));
          }
          const zipBlob = await zip.generateAsync({ type: 'blob' });
          if (exportCancelledRef.current) return;
          triggerBlobDownload(zipBlob, `${safeName}_spreads.zip`);
          setExportState((s) => ({
            ...s,
            isExporting: false,
            doneMessage: `Saved ${n} ${hasCoverSpread(album) ? 'pages (including cover.jpg)' : 'spreads'} (${outW}px wide at ${album.dpi} DPI) inside ${safeName}_spreads.zip.`,
          }));
        }
      } catch (err) {
        setExportState((s) => ({
          ...s,
          isExporting: false,
          errorMessage: err instanceof Error ? err.message : 'Export failed',
        }));
      }
    },
    [album, photoUrlMap, filenameUrlMap, onExportProjectFile]
  );

  const openLayoutsPicker = useCallback(() => {
    if (frames.length === 0) {
      showStatus('Add some photos onto the spread first');
      return;
    }
    setLayoutsOpen(true);
  }, [frames.length, showStatus]);

  const handleBackClick = useCallback(() => {
    if (dirty) {
      setConfirmUnsavedExit(true);
    } else {
      onBackToHome();
    }
  }, [dirty, onBackToHome]);

  // Global keyboard shortcuts matching editor.py
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSave();
      } else if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        openExportWizard();
      } else if (mod && e.key.toLowerCase() === 'z' && e.shiftKey) {
        e.preventDefault();
        handleRedo();
      } else if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (mod && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        openLayoutsPicker();
      } else if (mod && e.key === '0') {
        e.preventDefault();
        canvasRef.current?.fitToWindow();
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        if (curIndex > 0) {
          setCurIndex(curIndex - 1);
          setSelectedIds([]);
        }
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        if (curIndex < album.spreads.length - 1) {
          setCurIndex(curIndex + 1);
          setSelectedIds([]);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleSave,
    openExportWizard,
    handleUndo,
    handleRedo,
    openLayoutsPicker,
    curIndex,
    album.spreads.length,
  ]);

  const layoutPickerPaths = useMemo(() => frames.map((f) => f.path), [frames]);

  const canUndo = undoStackRef.current.canUndo();
  const canRedo = undoStackRef.current.canRedo();

  return (
    <div className="h-screen flex flex-col bg-[#141518] text-zinc-100 overflow-hidden">
      {/* Top Studio Header Bar */}
      <header className="h-12 shrink-0 px-3 bg-[#141518] border-b border-zinc-800 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={handleBackClick}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Projects
          </button>

          <div className="h-4 w-px bg-zinc-800 shrink-0" />

          <h1 className="text-sm font-semibold text-white truncate">
            {album.name}
            {dirty ? ' *' : ''}
          </h1>

          <span className="hidden sm:inline text-xs text-zinc-500 font-mono tabular-nums whitespace-nowrap shrink-0">
            {(() => {
              const d = getSpreadDimensions(album, currentSpread);
              return `${d.width_in}×${d.height_in} in · ${d.dpi} DPI`;
            })()}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSave}
            title="Save Project (Ctrl+S)"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#252830] hover:bg-[#2f333d] border border-zinc-700 text-xs font-medium text-zinc-100 transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5 text-zinc-400" />
            Save
          </button>

          <button
            type="button"
            onClick={openExportWizard}
            title="Export Album (Ctrl+E)"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
        </div>
      </header>

      {/* Main Studio Toolbar */}
      <div className="h-11 shrink-0 px-3 bg-[#1c1e24] border-b border-zinc-800 flex items-center gap-1.5 overflow-x-auto select-none">
        {/* Undo / Redo */}
        <ToolbarBtn
          icon={<Undo2 className="w-3.5 h-3.5" />}
          label="Undo"
          disabled={!canUndo}
          onClick={handleUndo}
          title="Undo (Ctrl+Z)"
        />
        <ToolbarBtn
          icon={<Redo2 className="w-3.5 h-3.5" />}
          label="Redo"
          disabled={!canRedo}
          onClick={handleRedo}
          title="Redo (Ctrl+Shift+Z)"
        />

        <Divider />

        {/* Spread Navigation */}
        <ToolbarBtn
          icon={<ChevronLeft className="w-3.5 h-3.5" />}
          disabled={curIndex === 0}
          onClick={() => {
            setCurIndex(curIndex - 1);
            setSelectedIds([]);
          }}
          title="Previous Spread (PageUp)"
        />
        <span className="px-2 text-xs font-medium text-zinc-300 tabular-nums whitespace-nowrap shrink-0">
          {getSpreadLabel(album, curIndex)}{' '}
          <span className="text-zinc-500">
            ({curIndex + 1}/{album.spreads.length})
          </span>
        </span>
        <ToolbarBtn
          icon={<ChevronRight className="w-3.5 h-3.5" />}
          disabled={curIndex >= album.spreads.length - 1}
          onClick={() => {
            setCurIndex(curIndex + 1);
            setSelectedIds([]);
          }}
          title="Next Spread (PageDown)"
        />
        <ToolbarBtn
          icon={<Trash2 className="w-3.5 h-3.5" />}
          label="Delete Spread"
          disabled={Boolean(currentSpread?.isCover) || album.spreads.length <= 1}
          onClick={requestDeleteSpread}
          title={
            currentSpread?.isCover
              ? 'Cover page is locked and cannot be deleted'
              : 'Delete Current Spread'
          }
        />

        <Divider />

        {/* Photo Frame Actions */}
        <ToolbarBtn
          icon={<Maximize2 className="w-3.5 h-3.5" />}
          label="Fill"
          disabled={selectedIds.length === 0}
          onClick={() => setSelectedMode('fill')}
          title="Fill frame (crop to cover)"
        />
        <ToolbarBtn
          icon={<Minimize2 className="w-3.5 h-3.5" />}
          label="Fit"
          disabled={selectedIds.length === 0}
          onClick={() => setSelectedMode('fit')}
          title="Fit whole photo inside frame"
        />
        <ToolbarBtn
          icon={<Scan className="w-3.5 h-3.5" />}
          label="Original"
          disabled={selectedIds.length === 0}
          onClick={fitToOriginalShape}
          title="Match frame to photo aspect ratio"
        />
        <ToolbarBtn
          icon={<Trash2 className="w-3.5 h-3.5 text-red-400" />}
          label="Remove"
          disabled={selectedIds.length === 0}
          onClick={removeSelected}
          title="Remove selected photo(s) (Delete)"
        />

        <Divider />

        {/* Overlays & Zoom */}
        <ToggleBtn
          active={overlay.showCut}
          icon={<Scissors className="w-3.5 h-3.5" />}
          label="Cut"
          onClick={() => setOverlay((o) => ({ ...o, showCut: !o.showCut }))}
          title="Toggle Bleed / Cut Zone Overlay"
        />
        <ToggleBtn
          active={overlay.showSafe}
          icon={<ShieldCheck className="w-3.5 h-3.5" />}
          label="Safe"
          onClick={() => setOverlay((o) => ({ ...o, showSafe: !o.showSafe }))}
          title="Toggle Safe Margin Zone"
        />
        <ToggleBtn
          active={overlay.showGuides}
          icon={<Grid2x2 className="w-3.5 h-3.5" />}
          label="Guides"
          onClick={() => setOverlay((o) => ({ ...o, showGuides: !o.showGuides }))}
          title="Toggle Quarter & Center Guides"
        />
        <ToggleBtn
          active={overlay.snapEnabled}
          icon={<Magnet className="w-3.5 h-3.5" />}
          label="Snap"
          onClick={() => setOverlay((o) => ({ ...o, snapEnabled: !o.snapEnabled }))}
          title="Toggle Smart Magnetic Snapping"
        />

        <Divider />

        <ToolbarBtn
          icon={<ZoomOut className="w-3.5 h-3.5" />}
          onClick={() => canvasRef.current?.zoomBy(0.85)}
          title="Zoom Out"
        />
        <span className="px-1 text-xs font-mono text-zinc-400 tabular-nums whitespace-nowrap shrink-0">
          {zoomPct}%
        </span>
        <ToolbarBtn
          icon={<ZoomIn className="w-3.5 h-3.5" />}
          onClick={() => canvasRef.current?.zoomBy(1.18)}
          title="Zoom In"
        />
        <ToolbarBtn
          icon={<Square className="w-3.5 h-3.5" />}
          label="Fit Window"
          onClick={() => canvasRef.current?.fitToWindow()}
          title="Fit Spread to Window (Ctrl+0)"
        />
      </div>

      {/* Center Workspace: Left Images Dock + Canvas + Right Tool Rail */}
      <div className="flex-1 min-h-0 flex">
        <ThumbPanel
          photos={photos}
          usedPaths={usedPaths}
          sortMode={sortMode}
          hideUsed={hideUsed}
          onSortChange={setSortMode}
          onHideUsedChange={setHideUsed}
          onImportFiles={async (files) => {
            const added = await onImportFiles(files);
            if (added.length > 0) {
              showStatus(`Loaded ${added.length} photo(s)`);
            }
          }}
          onAddPhotosToSpread={(paths) => addPhotosToSpread(paths, null)}
          onRemovePhotos={handleRemoveLibraryPhotos}
        />

        <SpreadCanvas
          ref={canvasRef}
          album={album}
          spread={currentSpread}
          frames={frames}
          selectedIds={selectedIds}
          overlay={overlay}
          photoUrlMap={photoUrlMap}
          filenameUrlMap={filenameUrlMap}
          onSelectIds={setSelectedIds}
          onEditStart={pushUndoForCurrent}
          onFramesPreview={(next) => updateSpreadFrames(curIndex, next, false)}
          onFramesCommit={(next) => updateSpreadFrames(curIndex, next, true)}
          onDropLibraryPhotos={addPhotosToSpread}
          onDropExternalFiles={handleDropExternalFiles}
          onRelocateFrame={handleRelocateFrame}
          onToggleFrameMode={handleToggleFrameMode}
          onNudge={nudgeSelected}
          onRemoveSelected={removeSelected}
          onZoomChange={setZoomPct}
        />

        {/* Right Tool Rail */}
        <aside className="w-16 shrink-0 bg-[#181a1e] border-l border-zinc-800 py-3 px-1.5 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={openLayoutsPicker}
            title="Choose Spread Layout (Ctrl+L)"
            className="w-full py-2.5 px-1 rounded-lg bg-[#252830] hover:bg-[#2f333d] border border-zinc-700/80 text-zinc-200 flex flex-col items-center gap-1 transition-colors"
          >
            <LayoutGrid className="w-4 h-4 text-blue-400" />
            <span className="text-[11px] font-medium whitespace-nowrap">Layouts</span>
          </button>
        </aside>
      </div>

      {/* Bottom Spreads Strip */}
      <SpreadStrip
        album={album}
        currentIndex={curIndex}
        photoUrlMap={photoUrlMap}
        filenameUrlMap={filenameUrlMap}
        onSelectSpread={(idx) => {
          setCurIndex(idx);
          setSelectedIds([]);
        }}
        onReorderSpreads={reorderSpreads}
        onAddSpread={addSpread}
        onManageCover={() => setCoverModalOpen(true)}
      />

      {/* Quiet Studio Footer Bar */}
      <footer className="h-7 shrink-0 px-4 bg-[#141518] border-t border-zinc-800/80 flex items-center justify-between text-[11px] text-zinc-400">
        <span className="truncate">{statusMsg}</span>
        <span className="hidden md:inline text-zinc-500 whitespace-nowrap">
          Drag inside frame to pan photo · Drag Swap / Snap onto center to swap or edge to snap above/below/left/right
        </span>
      </footer>

      {/* Layout Picker Dialog */}
      <LayoutPickerModal
        open={layoutsOpen}
        album={album}
        isCover={currentSpread?.isCover}
        photoPaths={layoutPickerPaths}
        photoUrlMap={photoUrlMap}
        filenameUrlMap={filenameUrlMap}
        onClose={() => setLayoutsOpen(false)}
        onApply={(layoutName, mode, orderedPaths) => {
          applyLayout(layoutName, mode, frames, orderedPaths);
          setLayoutsOpen(false);
        }}
      />

      {/* Export Wizard Modal */}
      <ExportModal
        open={exportState.open}
        album={album}
        isExporting={exportState.isExporting}
        current={exportState.current}
        total={exportState.total}
        doneMessage={exportState.doneMessage}
        errorMessage={exportState.errorMessage}
        onStartExport={handleStartExport}
        onReset={openExportWizard}
        onCancel={() => {
          exportCancelledRef.current = true;
          setExportState((s) => ({ ...s, open: false, isExporting: false }));
        }}
        onClose={() => setExportState((s) => ({ ...s, open: false, isExporting: false }))}
      />

      {/* Cover Page Settings Modal */}
      <CoverSettingsModal
        open={coverModalOpen}
        album={album}
        onClose={() => setCoverModalOpen(false)}
        onSave={handleSaveCoverSettings}
      />

      {/* Delete Spread Confirmation */}
      {confirmDeleteSpread && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl bg-[#1e2026] border border-zinc-700 p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-semibold text-white">Delete Spread</h3>
            <p className="text-sm text-zinc-300">
              Delete {getSpreadLabel(album, curIndex)} and its photos?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteSpread(false)}
                className="px-4 py-1.5 rounded-md text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteCurrentSpread}
                className="px-4 py-1.5 rounded-md text-xs font-semibold bg-red-600 hover:bg-red-500 text-white"
              >
                Delete Spread
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Changes Exit Confirmation */}
      {confirmUnsavedExit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl bg-[#1e2026] border border-zinc-700 p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-semibold text-white">Unsaved Changes</h3>
            <p className="text-sm text-zinc-300">
              Save your changes to <span className="font-medium text-white">{album.name}</span> before returning to Projects?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmUnsavedExit(false)}
                className="px-3.5 py-1.5 rounded-md text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmUnsavedExit(false);
                  onBackToHome();
                }}
                className="px-3.5 py-1.5 rounded-md text-xs font-medium bg-zinc-700 hover:bg-zinc-600 text-white"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await handleSave();
                  if (ok) {
                    setConfirmUnsavedExit(false);
                    onBackToHome();
                  }
                }}
                className="px-4 py-1.5 rounded-md text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white"
              >
                Save &amp; Exit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const Divider: React.FC = () => <div className="h-5 w-px bg-zinc-700/80 mx-1 shrink-0" />;

interface ToolbarBtnProps {
  icon: React.ReactNode;
  label?: string;
  disabled?: boolean;
  onClick: () => void;
  title?: string;
}

const ToolbarBtn: React.FC<ToolbarBtnProps> = ({ icon, label, disabled, onClick, title }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    title={title}
    className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
  >
    {icon}
    {label && <span>{label}</span>}
  </button>
);

interface ToggleBtnProps {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  title?: string;
}

const ToggleBtn: React.FC<ToggleBtnProps> = ({ active, icon, label, onClick, title }) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
      active
        ? 'bg-blue-600/25 text-blue-300 ring-1 ring-blue-500/60'
        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
);
