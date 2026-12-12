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
}

export interface Spread {
  id: string;
  frames: FrameData[];
}

export interface AlbumProject {
  id: string;
  version: number;
  name: string;
  width_in: number;
  height_in: number;
  dpi: number;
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

export function spreadWidthUnits(album: Pick<AlbumProject, 'width_in'>): number {
  return album.width_in * UNITS_PER_INCH;
}

export function spreadHeightUnits(album: Pick<AlbumProject, 'height_in'>): number {
  return album.height_in * UNITS_PER_INCH;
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
