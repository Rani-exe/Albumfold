import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import { AlbumProject, FrameMode, Spread, createId, getSpreadDimensions } from '../types/album';
import { getLayoutsForCount } from '../lib/layouts';
import { renderSpreadToDataUrl } from '../lib/render';

interface LayoutPickerModalProps {
  open: boolean;
  album: AlbumProject;
  isCover?: boolean;
  photoPaths: string[];
  photoUrlMap: Map<string, string>;
  filenameUrlMap: Map<string, string>;
  onClose: () => void;
  onApply: (layoutName: string, mode: FrameMode, orderedPaths: string[]) => void;
}

type ToolOption = '1:1' | '3:2' | 'Original' | 'Fit' | 'Fill';

export const LayoutPickerModal: React.FC<LayoutPickerModalProps> = ({
  open,
  album,
  isCover,
  photoPaths,
  photoUrlMap,
  filenameUrlMap,
  onClose,
  onApply,
}) => {
  const [orderedPaths, setOrderedPaths] = useState<string[]>(photoPaths);
  const [activeTool, setActiveTool] = useState<ToolOption>('Fill');
  const [selectedLayout, setSelectedLayout] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setOrderedPaths(photoPaths);
      setActiveTool('Fill');
      setSelectedLayout(null);
    }
  }, [open, photoPaths]);

  const matchingLayouts = useMemo(
    () => getLayoutsForCount(orderedPaths.length),
    [orderedPaths.length]
  );

  const currentMode: FrameMode =
    activeTool === 'Original' || activeTool === 'Fit' ? 'fit' : 'fill';

  const cropRatio: [number, number] | null =
    activeTool === '1:1' ? [1, 1] : activeTool === '3:2' ? [3, 2] : null;

  useEffect(() => {
    if (!open || matchingLayouts.length === 0) return;
    let cancelled = false;

    const renderPreviews = async () => {
      const next: Record<string, string> = {};
      for (const [name, rects] of matchingLayouts) {
        if (cancelled) return;
        const tempSpread: Spread = {
          id: createId('tmp'),
          ...(isCover ? { isCover: true } : {}),
          frames: rects.map(([fx, fy, fw, fh], i) => ({
            id: `tmp_${i}`,
            path: orderedPaths[i],
            x: fx,
            y: fy,
            w: fw,
            h: fh,
            mode: currentMode,
            fx: 0.5,
            fy: 0.5,
          })),
        };
        try {
          next[name] = await renderSpreadToDataUrl(
            album,
            tempSpread,
            320,
            photoUrlMap,
            filenameUrlMap,
            0.8,
            cropRatio
          );
        } catch {
          // ignore
        }
        if (!cancelled) {
          setPreviews((prev) => ({ ...prev, [name]: next[name] }));
        }
      }
    };

    setPreviews({});
    renderPreviews();
    return () => {
      cancelled = true;
    };
  }, [open, isCover, matchingLayouts, orderedPaths, currentMode, cropRatio, album, photoUrlMap, filenameUrlMap]);

  if (!open) return null;

  const dims = getSpreadDimensions(album, isCover ? { isCover: true } : null);
  const previewAspect = `${dims.width_in} / ${dims.height_in}`;

  const tools: ToolOption[] = ['1:1', '3:2', 'Original', 'Fit', 'Fill'];

  const handleApply = (name?: string) => {
    const chosen = name || selectedLayout || matchingLayouts[0]?.[0];
    if (chosen) {
      onApply(chosen, currentMode, orderedPaths);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="layout-picker-title"
    >
      <div className="w-full max-w-4xl h-[80vh] flex flex-col rounded-xl bg-[#1e2026] border border-zinc-700/80 shadow-2xl overflow-hidden text-zinc-100">
        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between gap-4">
          <h2 id="layout-picker-title" className="text-base font-semibold">
            Select Layout ({orderedPaths.length}{' '}
            {orderedPaths.length === 1 ? 'photo' : 'photos'})
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
            aria-label="Close layouts dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode & Swap Toolbar */}
        <div className="px-6 py-3 border-b border-zinc-800 bg-[#181a1e] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {tools.map((tool) => {
              const active = activeTool === tool;
              return (
                <button
                  key={tool}
                  type="button"
                  onClick={() => setActiveTool(tool)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 border-blue-500 text-white'
                      : 'bg-[#2a2e36] border-zinc-700 text-zinc-300 hover:bg-[#353a44]'
                  }`}
                >
                  {tool}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setOrderedPaths((prev) => [...prev].reverse())}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#2a2e36] hover:bg-[#353a44] border border-zinc-700 text-xs font-semibold text-white transition-colors whitespace-nowrap"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            Swap Images
          </button>
        </div>

        {/* Layout Previews Grid */}
        <div className="flex-1 overflow-y-auto p-6 bg-[#141518]">
          {matchingLayouts.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-zinc-400">
              Layouts support 1 to 20 photos per spread.
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {matchingLayouts.map(([name]) => {
                const isSelected = selectedLayout === name;
                const src = previews[name];
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setSelectedLayout(name)}
                    onDoubleClick={() => handleApply(name)}
                    className={`group flex flex-col gap-2 p-2.5 rounded-lg bg-[#22252b] text-left transition-all ${
                      isSelected
                        ? 'ring-2 ring-blue-500 bg-[#282c34]'
                        : 'ring-1 ring-zinc-800 hover:ring-zinc-600'
                    }`}
                  >
                    <div
                      style={{ aspectRatio: previewAspect }}
                      className="w-full bg-white rounded-xs overflow-hidden relative"
                    >
                      {src ? (
                        <img
                          src={src}
                          alt={name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-zinc-700/40 animate-pulse" />
                      )}
                      <div className="absolute inset-y-0 left-1/2 w-px bg-black/15 pointer-events-none" />
                    </div>
                    <span className="text-xs font-medium text-zinc-300 truncate w-full">
                      {name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-zinc-800 bg-[#181a1e] flex items-center justify-between">
          <span className="text-xs text-zinc-400">
            Double-click any layout to apply immediately
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-md text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={matchingLayouts.length === 0}
              onClick={() => handleApply()}
              className="px-4 py-1.5 rounded-md text-xs font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white transition-colors"
            >
              Apply Layout
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
