import { AlbumProject, CoverConfig, PhotoAsset, Spread, createId } from '../types/album';
import { SAMPLE_PHOTOS, createStarterDemoAlbum } from './samplePhotos';
import { renderSpreadToDataUrl } from './render';

const DB_NAME = 'albumcraft-studio-db';
const DB_VERSION = 2;
const STORE_PROJECTS = 'projects';
const STORE_PHOTOS = 'photos';
const STORE_PROJECT_PHOTOS = 'project_photos';
const SEEDED_KEY = 'albumcraft_seeded_v1';

interface StoredPhotoRecord {
  path: string;
  name: string;
  width: number;
  height: number;
  modified: number;
  blob: Blob;
}

interface StoredProjectPhotoRecord extends StoredPhotoRecord {
  id: string;
  projectId: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PHOTOS)) {
        db.createObjectStore(STORE_PHOTOS, { keyPath: 'path' });
      }
      if (!db.objectStoreNames.contains(STORE_PROJECT_PHOTOS)) {
        const store = db.createObjectStore(STORE_PROJECT_PHOTOS, { keyPath: 'id' });
        store.createIndex('projectId', 'projectId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listProjects(): Promise<AlbumProject[]> {
  const db = await openDb();
  const projects = await new Promise<AlbumProject[]>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as AlbumProject[]) || []);
    req.onerror = () => reject(req.error);
  });

  if (projects.length === 0 && !localStorage.getItem(SEEDED_KEY)) {
    localStorage.setItem(SEEDED_KEY, '1');
    const demo = createStarterDemoAlbum();
    const urlMap = new Map(SAMPLE_PHOTOS.map((p) => [p.path, p.url]));
    const nameMap = new Map(SAMPLE_PHOTOS.map((p) => [p.name.toLowerCase(), p.url]));
    try {
      demo.cover = await renderSpreadToDataUrl(demo, demo.spreads[0], 480, urlMap, nameMap, 0.85);
    } catch {
      demo.cover = '';
    }
    await saveProject(demo);
    return [demo];
  }

  return projects.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getProject(id: string): Promise<AlbumProject | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).get(id);
    req.onsuccess = () => resolve((req.result as AlbumProject) || null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveProject(project: AlbumProject): Promise<AlbumProject> {
  const db = await openDb();
  const next: AlbumProject = {
    ...project,
    version: 2,
    updatedAt: Date.now(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).put(next);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return next;
}

export async function createProject(
  name: string,
  width_in: number,
  height_in: number,
  dpi: number,
  coverConfig?: CoverConfig | null
): Promise<AlbumProject> {
  const validCover =
    coverConfig &&
    Number.isFinite(coverConfig.width_in) &&
    Number.isFinite(coverConfig.height_in) &&
    Number.isFinite(coverConfig.dpi)
      ? {
          width_in: coverConfig.width_in,
          height_in: coverConfig.height_in,
          dpi: coverConfig.dpi,
        }
      : null;

  const spreads: Spread[] = validCover
    ? [
        { id: createId('sp'), isCover: true, frames: [] },
        { id: createId('sp'), frames: [] },
      ]
    : [{ id: createId('sp'), frames: [] }];

  const album: AlbumProject = {
    id: createId('alb'),
    version: 2,
    name: name.trim() || 'Untitled Album',
    width_in,
    height_in,
    dpi,
    coverConfig: validCover,
    cover: '',
    folder: '',
    spreads,
    updatedAt: Date.now(),
  };
  return saveProject(album);
}

export async function deleteProject(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_PROJECT_PHOTOS], 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(id);

    const photoStore = tx.objectStore(STORE_PROJECT_PHOTOS);
    const index = photoStore.index('projectId');
    const cursorReq = index.openCursor(IDBKeyRange.only(id));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteProjectPhotos(projectId: string, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECT_PHOTOS, 'readwrite');
    const store = tx.objectStore(STORE_PROJECT_PHOTOS);
    for (const p of paths) {
      store.delete(`${projectId}::${p}`);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveImportedPhotos(projectId: string, files: File[]): Promise<PhotoAsset[]> {
  const validExts = /\.(jpe?g|png|tiff?|webp|bmp)$/i;
  const imageFiles = files.filter((f) => validExts.test(f.name) && !f.name.startsWith('.'));
  const assets: PhotoAsset[] = [];

  const records: StoredProjectPhotoRecord[] = [];
  for (const file of imageFiles) {
    const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    const pathKey = `local://${relPath || `${file.name}__${file.size}__${file.lastModified}`}`;
    const url = URL.createObjectURL(file);

    let width = 0;
    let height = 0;
    try {
      const dims = await readImageDimensions(url);
      width = dims.width;
      height = dims.height;
    } catch {
      // ignore dimension fallback
    }

    records.push({
      id: `${projectId}::${pathKey}`,
      projectId,
      path: pathKey,
      name: file.name,
      width,
      height,
      modified: file.lastModified || Date.now(),
      blob: file,
    });

    assets.push({
      path: pathKey,
      name: file.name,
      url,
      width,
      height,
      modified: file.lastModified || Date.now(),
      isSample: false,
    });
  }

  if (records.length > 0) {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECT_PHOTOS, 'readwrite');
      const store = tx.objectStore(STORE_PROJECT_PHOTOS);
      for (const rec of records) {
        store.put(rec);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  return assets;
}

export async function loadProjectPhotos(project: AlbumProject): Promise<PhotoAsset[]> {
  const db = await openDb();
  const records = await new Promise<StoredProjectPhotoRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECT_PHOTOS, 'readonly');
    const index = tx.objectStore(STORE_PROJECT_PHOTOS).index('projectId');
    const req = index.getAll(IDBKeyRange.only(project.id));
    req.onsuccess = () => resolve((req.result as StoredProjectPhotoRecord[]) || []);
    req.onerror = () => reject(req.error);
  });

  // Backfill only already-placed frames from legacy shared store for projects created before isolation
  const existingPaths = new Set(records.map((r) => r.path));
  const missingFramePaths = Array.from(
    new Set(
      project.spreads
        .flatMap((sp) => sp.frames.map((f) => f.path))
        .filter((p) => p.startsWith('local://') && !existingPaths.has(p))
    )
  );

  if (missingFramePaths.length > 0) {
    const migrated: StoredProjectPhotoRecord[] = [];
    for (const p of missingFramePaths) {
      const legacy = await new Promise<StoredPhotoRecord | null>((resolve) => {
        const tx = db.transaction(STORE_PHOTOS, 'readonly');
        const req = tx.objectStore(STORE_PHOTOS).get(p);
        req.onsuccess = () => resolve((req.result as StoredPhotoRecord) || null);
        req.onerror = () => resolve(null);
      });
      if (legacy) {
        migrated.push({
          ...legacy,
          id: `${project.id}::${legacy.path}`,
          projectId: project.id,
        });
      }
    }

    if (migrated.length > 0) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_PROJECT_PHOTOS, 'readwrite');
        const store = tx.objectStore(STORE_PROJECT_PHOTOS);
        for (const rec of migrated) {
          store.put(rec);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      records.push(...migrated);
    }
  }

  return records.map((rec) => ({
    path: rec.path,
    name: rec.name,
    url: URL.createObjectURL(rec.blob),
    width: rec.width,
    height: rec.height,
    modified: rec.modified,
    isSample: false,
  }));
}

function readImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = reject;
    img.src = url;
  });
}

export function exportAlbumCraftJson(album: AlbumProject): string {
  // Compatible with Python AlbumCraft v2 .albumcraft JSON format
  const rawCover = album.cover.startsWith('data:image/')
    ? album.cover.split(',')[1] || ''
    : album.cover;

  const payload = {
    version: 2,
    name: album.name,
    width_in: album.width_in,
    height_in: album.height_in,
    dpi: album.dpi,
    ...(album.coverConfig ? { coverConfig: album.coverConfig } : {}),
    cover: rawCover,
    folder: album.folder,
    spreads: album.spreads.map((sp) => ({
      ...(sp.isCover ? { isCover: true } : {}),
      frames: sp.frames.map((f) => ({
        path: f.path,
        x: f.x,
        y: f.y,
        w: f.w,
        h: f.h,
        mode: f.mode,
        fx: f.fx,
        fy: f.fy,
        ...(f.opacity !== undefined && f.opacity !== 1 ? { opacity: f.opacity } : {}),
        ...(f.zoom !== undefined && f.zoom !== 1 ? { zoom: f.zoom } : {}),
        ...(f.rotation !== undefined && f.rotation !== 0 ? { rotation: f.rotation } : {}),
      })),
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function parseAlbumCraftJson(rawText: string, fallbackName = 'Imported Album'): AlbumProject {
  const d = JSON.parse(rawText);
  if (!d || typeof d !== 'object' || typeof d.width_in !== 'number' || typeof d.height_in !== 'number') {
    throw new Error('Invalid Albumfold project file');
  }

  let cover = typeof d.cover === 'string' ? d.cover : '';
  if (cover && !cover.startsWith('data:image/')) {
    cover = `data:image/jpeg;base64,${cover}`;
  }

  const rawCoverCfg = d.coverConfig;
  const coverConfig: CoverConfig | null =
    rawCoverCfg &&
    typeof rawCoverCfg === 'object' &&
    typeof rawCoverCfg.width_in === 'number' &&
    typeof rawCoverCfg.height_in === 'number' &&
    typeof rawCoverCfg.dpi === 'number'
      ? {
          width_in: rawCoverCfg.width_in,
          height_in: rawCoverCfg.height_in,
          dpi: rawCoverCfg.dpi,
        }
      : null;

  let spreads: Spread[] =
    Array.isArray(d.spreads) && d.spreads.length > 0
      ? d.spreads.map((s: { isCover?: boolean; frames?: Array<Record<string, unknown>> }) => ({
          id: createId('sp'),
          ...(s.isCover ? { isCover: true } : {}),
          frames: Array.isArray(s.frames)
            ? s.frames.map((f) => ({
                id: createId('fr'),
                path: String(f.path ?? ''),
                x: Number(f.x ?? 0),
                y: Number(f.y ?? 0),
                w: Number(f.w ?? 0.5),
                h: Number(f.h ?? 0.5),
                mode: f.mode === 'fit' ? 'fit' : 'fill',
                fx: typeof f.fx === 'number' ? f.fx : 0.5,
                fy: typeof f.fy === 'number' ? f.fy : 0.5,
                ...(typeof f.opacity === 'number' ? { opacity: f.opacity } : {}),
                ...(typeof f.zoom === 'number' ? { zoom: f.zoom } : {}),
                ...(typeof f.rotation === 'number' ? { rotation: f.rotation } : {}),
              }))
            : [],
        }))
      : [{ id: createId('sp'), frames: [] }];

  // Always keep any designated cover spread locked at index 0
  const coverIdx = spreads.findIndex((s) => s.isCover);
  if (coverIdx > 0) {
    const [cov] = spreads.splice(coverIdx, 1);
    spreads = [cov, ...spreads];
  } else if (coverConfig && coverIdx === -1) {
    spreads = [{ id: createId('sp'), isCover: true, frames: [] }, ...spreads];
  }

  return {
    id: createId('alb'),
    version: 2,
    name: String(d.name || fallbackName),
    width_in: Number(d.width_in),
    height_in: Number(d.height_in),
    dpi: Number(d.dpi || 300),
    coverConfig,
    cover,
    folder: String(d.folder || ''),
    spreads,
    updatedAt: Date.now(),
  };
}
