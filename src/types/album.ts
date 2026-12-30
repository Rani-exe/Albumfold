export const UNITS_PER_INCH = 100;
export const BLEED = 12.5; // 0.125"
export const SAFE_OUTER = 50.0; // 0.50"
export const SAFE_INNER = 25.0; // 0.25"
export const MIN_FRAME = 40.0; // 0.40"
export const SNAP_PX = 8;

export type FrameMode = 'fill' | 'fit';

export interface FrameData {
  id: string;
  path: string;
  x: number; // normalized 0..1 of spread width
  y: number; // normalized 0..1 of spread height
  w: number; // normalized 0..1 of spread width
  h: number; // normalized 0..1 of spread height
  mode: FrameMode;
  fx: number; // focal X 0..1
  fy: number; // focal Y 0..1
  opacity?: number; // 0..1 (default 1)
  zoom?: number; // 1..4 magnification inside frame (default 1)
  rotation?: number; // degrees -180..180 (default 0)
}

export interface Spread {
  id: string;
  frames: FrameData[];
  isCover?: boolean;
}

export interface CoverConfig {
  width_in: number;
  height_in: number;
  dpi: number;
}

export interface AlbumProject {
  id: string;
  version: number;
  name: string;
  width_in: number;
  height_in: number;
  dpi: number;
  coverConfig?: CoverConfig | null;
  cover: string; // base64 JPEG data URL or raw base64
  folder: string;
  spreads: Spread[];
  updatedAt: number;
}

export interface PhotoAsset {
  path: string;
  name: string;
  url: string;
  width: number;
  height: number;
  modified: number;
  isSample?: boolean;
}

export interface OverlaySettings {
  showCut: boolean;
  showSafe: boolean;
  showGuides: boolean;
  snapEnabled: boolean;
}

export type AlignType = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';
export type DistributeAxis = 'h' | 'v';

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function hasCoverSpread(album: Pick<AlbumProject, 'spreads'>): boolean {
  return Boolean(album.spreads[0]?.isCover);
}

export function getSpreadDimensions(
  album: Pick<AlbumProject, 'width_in' | 'height_in' | 'dpi' | 'coverConfig'>,
  spread?: Pick<Spread, 'isCover'> | null
): { width_in: number; height_in: number; dpi: number } {
  if (spread?.isCover && album.coverConfig) {
    return {
      width_in: album.coverConfig.width_in,
      height_in: album.coverConfig.height_in,
      dpi: album.coverConfig.dpi,
    };
  }
  return {
    width_in: album.width_in,
    height_in: album.height_in,
    dpi: album.dpi,
  };
}

export function getSpreadLabel(
  album: Pick<AlbumProject, 'spreads'>,
  index: number
): string {
  const sp = album.spreads[index];
  if (sp?.isCover) return 'Cover';
  const offset = hasCoverSpread(album) ? 1 : 0;
  const interiorIdx = Math.max(0, index - offset);
  return `Pages ${2 * interiorIdx + 1}–${2 * interiorIdx + 2}`;
}

export function getInteriorSpreadCount(album: Pick<AlbumProject, 'spreads'>): number {
  return hasCoverSpread(album) ? Math.max(0, album.spreads.length - 1) : album.spreads.length;
}

export function spreadWidthUnits(
  album: Pick<AlbumProject, 'width_in' | 'height_in' | 'dpi' | 'coverConfig'>,
  spread?: Pick<Spread, 'isCover'> | null
): number {
  return getSpreadDimensions(album, spread).width_in * UNITS_PER_INCH;
}

export function spreadHeightUnits(
  album: Pick<AlbumProject, 'width_in' | 'height_in' | 'dpi' | 'coverConfig'>,
  spread?: Pick<Spread, 'isCover'> | null
): number {
  return getSpreadDimensions(album, spread).height_in * UNITS_PER_INCH;
}

export function cloneFrames(frames: FrameData[]): FrameData[] {
  return frames.map((f) => ({ ...f }));
}

export interface UndoEntry {
  spreadIndex: number;
  frames: FrameData[];
}

export class UndoStack {
  static readonly LIMIT = 100;
  private _undo: UndoEntry[] = [];
  private _redo: UndoEntry[] = [];

  reset(): void {
    this._undo = [];
    this._redo = [];
  }

  push(spreadIndex: number, frames: FrameData[]): void {
    const snap = cloneFrames(frames);
    const last = this._undo[this._undo.length - 1];
    if (last && last.spreadIndex === spreadIndex && JSON.stringify(last.frames) === JSON.stringify(snap)) {
      return;
    }
    this._undo.push({ spreadIndex, frames: snap });
    if (this._undo.length > UndoStack.LIMIT) {
      this._undo.shift();
    }
    this._redo = [];
  }

  canUndo(): boolean {
    return this._undo.length > 0;
  }

  canRedo(): boolean {
    return this._redo.length > 0;
  }

  undo(getCurrent: (idx: number) => FrameData[]): UndoEntry | null {
    const entry = this._undo.pop();
    if (!entry) return null;
    const current = cloneFrames(getCurrent(entry.spreadIndex));
    this._redo.push({ spreadIndex: entry.spreadIndex, frames: current });
    return { spreadIndex: entry.spreadIndex, frames: cloneFrames(entry.frames) };
  }

  redo(getCurrent: (idx: number) => FrameData[]): UndoEntry | null {
    const entry = this._redo.pop();
    if (!entry) return null;
    const current = cloneFrames(getCurrent(entry.spreadIndex));
    this._undo.push({ spreadIndex: entry.spreadIndex, frames: current });
    return { spreadIndex: entry.spreadIndex, frames: cloneFrames(entry.frames) };
  }
}
