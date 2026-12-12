import React, { useMemo, useRef, useState } from 'react';
import { FolderOpen, ImagePlus, Sparkles, Trash2 } from 'lucide-react';
import { PhotoAsset } from '../types/album';

export type SortMode = 'date' | 'name';

interface ThumbPanelProps {
  photos: PhotoAsset[];
  usedPaths: Set<string>;
  sortMode: SortMode;
  hideUsed: boolean;
  onSortChange: (mode: SortMode) => void;
  onHideUsedChange: (hide: boolean) => void;
  onImportFiles: (files: File[]) => void;
  onRemovePhotos: (paths: string[]) => void;
  onLoadSamples: () => void;
  hasSamplesLoaded: boolean;
  onAddPhotosToSpread: (paths: string[]) => void;
}

export const ThumbPanel: React.FC<ThumbPanelProps> = ({
  photos,
  usedPaths,
  sortMode,
  hideUsed,
  onSortChange,
  onHideUsedChange,
  onImportFiles,
  onRemovePhotos,
  onLoadSamples,
  hasSamplesLoaded,
  onAddPhotosToSpread,
}) => {
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [lastClickedIdx, setLastClickedIdx] = useState<number | null>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const visiblePhotos = useMemo(() => {
    const filtered = hideUsed ? photos.filter((p) => !usedPaths.has(p.path)) : [...photos];
    if (sortMode === 'date') {
      filtered.sort((a, b) => a.modified - b.modified || a.name.localeCompare(b.name));
    } else {
      filtered.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    }
    return filtered;
  }, [photos, usedPaths, hideUsed, sortMode]);

  const handleThumbClick = (e: React.MouseEvent, idx: number, path: string) => {
    if (e.shiftKey && lastClickedIdx !== null) {
      const lo = Math.min(lastClickedIdx, idx);
      const hi = Math.max(lastClickedIdx, idx);
      const range = visiblePhotos.slice(lo, hi + 1).map((p) => p.path);
      setSelectedPaths(range);
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      setSelectedPaths((prev) =>
        prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]
      );
      setLastClickedIdx(idx);
      return;
    }

    setSelectedPaths([path]);
    setLastClickedIdx(idx);
  };

  const handleDragStart = (e: React.DragEvent, path: string) => {
    const pathsToDrag = selectedPaths.includes(path) && selectedPaths.length > 0 ? selectedPaths : [path];
    e.dataTransfer.setData('application/x-albumcraft-photos', JSON.stringify(pathsToDrag));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) {
      onImportFiles(files);
    }
    e.target.value = '';
  };

  return (
    <aside className="w-80 xl:w-[340px] shrink-0 bg-[#181a1e] border-r border-zinc-800 flex flex-col select-none">
      <div className="px-4 py-3 border-b border-zinc-800 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wide text-zinc-300">
            Images
          </h2>
          <span className="text-xs text-zinc-500 tabular-nums">
            {visiblePhotos.length} of {photos.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => filesInputRef.current?.click()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#252830] hover:bg-[#2f333d] border border-zinc-700 text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap"
          >
            <ImagePlus className="w-3.5 h-3.5 text-zinc-400" />
            Add Photos
          </button>
          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#252830] hover:bg-[#2f333d] border border-zinc-700 text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap"
          >
            <FolderOpen className="w-3.5 h-3.5 text-zinc-400" />
            Open Folder
          </button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <select
            value={sortMode}
            onChange={(e) => onSortChange(e.target.value as SortMode)}
            aria-label="Sort photos"
            className="w-full px-2.5 py-1.5 rounded-md bg-[#121316] border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-blue-500"
          >
            <option value="date">Sort by Date</option>
            <option value="name">Sort by Name</option>
          </select>

          {!hasSamplesLoaded && (
            <button
              type="button"
              onClick={onLoadSamples}
              title="Include sample studio photos"
              className="px-2.5 py-1.5 rounded-md bg-[#252830] hover:bg-[#2f333d] border border-zinc-700 text-xs text-zinc-300 whitespace-nowrap inline-flex items-center gap-1"
            >
              <Sparkles className="w-3 h-3" />
              Samples
            </button>
          )}
        </div>

        <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer hover:text-zinc-200">
          <input
            type="checkbox"
            checked={hideUsed}
            onChange={(e) => onHideUsedChange(e.target.checked)}
            className="rounded border-zinc-700 bg-[#121316] text-blue-600 focus:ring-blue-500"
          />
          Hide photos already in the album
        </label>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {visiblePhotos.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-zinc-500 space-y-2">
            <p className="text-xs font-medium text-zinc-400">
              {photos.length === 0 ? 'No photos loaded' : 'All photos are placed in the album'}
            </p>
            <p className="text-xs text-zinc-500">
              {photos.length === 0
                ? 'Choose Add Photos or Open Folder to import your shoot.'
                : 'Uncheck "Hide photos already in the album" to view them.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {visiblePhotos.map((photo, idx) => {
              const used = usedPaths.has(photo.path);
              const selected = selectedPaths.includes(photo.path);
              return (
                <div
                  key={photo.path}
                  draggable
                  onDragStart={(e) => handleDragStart(e, photo.path)}
                  onClick={(e) => handleThumbClick(e, idx, photo.path)}
                  onDoubleClick={() => onAddPhotosToSpread([photo.path])}
                  title={`${photo.name} — Double-click or drag onto spread`}
                  className={`group relative aspect-square rounded-md overflow-hidden bg-[#111317] cursor-grab active:cursor-grabbing border-2 transition-colors ${
                    selected
                      ? 'border-yellow-400'
                      : 'border-transparent hover:border-zinc-600'
                  }`}
                >
                  <img
                    src={photo.url}
                    alt={photo.name}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className={`w-full h-full object-cover transition-opacity ${
                      used ? 'opacity-28' : 'opacity-100'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedPaths((prev) => prev.filter((p) => p !== photo.path));
                      onRemovePhotos([photo.path]);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    title="Remove photo from project"
                    aria-label={`Remove ${photo.name} from project`}
                    className="absolute top-1.5 right-1.5 p-1 rounded bg-black/75 hover:bg-red-600 text-zinc-200 hover:text-white opacity-0 group-hover:opacity-100 transition-all shadow-sm"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                  <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 bg-gradient-to-t from-black/85 via-black/45 to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                    <p className="text-[11px] text-white truncate">{photo.name}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {selectedPaths.length > 0 && (
        <div className="px-4 py-2.5 border-t border-zinc-800 bg-[#141518] flex items-center justify-between gap-2">
          <span className="text-xs text-zinc-400 tabular-nums">
            {selectedPaths.length} selected
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const toRemove = [...selectedPaths];
                setSelectedPaths([]);
                onRemovePhotos(toRemove);
              }}
              title="Remove selected photos from project"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-800 hover:bg-red-600 text-xs font-medium text-zinc-200 hover:text-white transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3 h-3" />
              Remove
            </button>
            <button
              type="button"
              onClick={() => onAddPhotosToSpread(selectedPaths)}
              className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors whitespace-nowrap"
            >
              Add to Spread
            </button>
          </div>
        </div>
      )}

      <input
        ref={filesInputRef}
        type="file"
        multiple
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        onChange={handleFileChange}
        className="hidden"
      />
    </aside>
  );
};
