import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { AlbumProject, CoverConfig, hasCoverSpread } from '../types/album';

interface CoverSettingsModalProps {
  open: boolean;
  album: AlbumProject;
  onClose: () => void;
  onSave: (coverConfig: CoverConfig | null) => void;
}

export const CoverSettingsModal: React.FC<CoverSettingsModalProps> = ({
  open,
  album,
  onClose,
  onSave,
}) => {
  const currentlyHasCover = hasCoverSpread(album);
  const coverFrameCount = currentlyHasCover ? album.spreads[0]?.frames.length || 0 : 0;

  const [coverMode, setCoverMode] = useState<'none' | 'custom'>('none');
  const [coverWidth, setCoverWidth] = useState<string>('');
  const [coverHeight, setCoverHeight] = useState<string>('');
  const [coverDpi, setCoverDpi] = useState<string>('300');

  useEffect(() => {
    if (!open) return;
    if (currentlyHasCover && album.coverConfig) {
      setCoverMode('custom');
      setCoverWidth(String(album.coverConfig.width_in));
      setCoverHeight(String(album.coverConfig.height_in));
      setCoverDpi(String(album.coverConfig.dpi));
    } else if (currentlyHasCover) {
      setCoverMode('custom');
      setCoverWidth(String(album.width_in));
      setCoverHeight(String(album.height_in));
      setCoverDpi(String(album.dpi));
    } else {
      setCoverMode('custom');
      setCoverWidth(String(album.width_in));
      setCoverHeight(String(album.height_in));
      setCoverDpi(String(album.dpi));
    }
  }, [open, currentlyHasCover, album.coverConfig, album.width_in, album.height_in, album.dpi]);

  if (!open) return null;

  const parsedW = parseFloat(coverWidth);
  const parsedH = parseFloat(coverHeight);
  const parsedDpi = parseInt(coverDpi, 10);
  const effectiveW = Number.isFinite(parsedW) && parsedW > 0 ? parsedW : album.width_in;
  const effectiveH = Number.isFinite(parsedH) && parsedH > 0 ? parsedH : album.height_in;
  const effectiveDpi = Number.isFinite(parsedDpi) && parsedDpi > 0 ? parsedDpi : album.dpi;

  const isRemoving = currentlyHasCover && coverMode === 'none';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (coverMode === 'none') {
      onSave(null);
      return;
    }
    onSave({
      width_in: Math.max(4, Math.min(60, effectiveW)),
      height_in: Math.max(4, Math.min(40, effectiveH)),
      dpi: Math.max(72, Math.min(600, Math.round(effectiveDpi))),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cover-settings-title"
    >
      <div className="w-full max-w-lg rounded-xl bg-[#1e2026] border border-zinc-700/80 shadow-2xl overflow-hidden text-zinc-100">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
          <div>
            <h2 id="cover-settings-title" className="text-base font-semibold tracking-tight">
              {currentlyHasCover ? 'Cover Page Settings' : 'Add Cover Page'}
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              {currentlyHasCover
                ? 'Resize your locked cover page or remove it from this project.'
                : 'Add a locked cover page as the first item in your filmstrip.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="space-y-2.5">
            {/* Option 1: No Cover */}
            <div
              role="radio"
              aria-checked={coverMode === 'none'}
              tabIndex={0}
              onClick={() => setCoverMode('none')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setCoverMode('none');
                }
              }}
              className="flex items-center gap-3 cursor-pointer group outline-none"
            >
              <span
                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                  coverMode === 'none'
                    ? 'border-white bg-white'
                    : 'border-zinc-500 bg-transparent group-hover:border-zinc-300'
                }`}
              >
                {coverMode === 'none' && (
                  <span className="w-2 h-2 rounded-full bg-[#1e2026]" />
                )}
              </span>
              <div
                className={`flex-1 rounded-lg border px-4 py-3 transition-colors ${
                  coverMode === 'none'
                    ? 'bg-[#262a33] border-zinc-500'
                    : 'bg-[#141518] border-zinc-800 group-hover:border-zinc-700'
                }`}
              >
                <div className="text-sm font-medium text-white">No Cover</div>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Select this option if you do not plan on designating a cover for your album.
                </p>
              </div>
            </div>

            {/* Option 2: Custom Cover Size */}
            <div
              role="radio"
              aria-checked={coverMode === 'custom'}
              tabIndex={0}
              onClick={() => setCoverMode('custom')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setCoverMode('custom');
                }
              }}
              className="flex items-center gap-3 cursor-pointer group outline-none"
            >
              <span
                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                  coverMode === 'custom'
                    ? 'border-white bg-white'
                    : 'border-zinc-500 bg-transparent group-hover:border-zinc-300'
                }`}
              >
                {coverMode === 'custom' && (
                  <span className="w-2 h-2 rounded-full bg-[#1e2026]" />
                )}
              </span>
              <div
                className={`flex-1 rounded-lg border px-4 py-3 transition-colors ${
                  coverMode === 'custom'
                    ? 'bg-[#262a33] border-zinc-500'
                    : 'bg-[#141518] border-zinc-800 group-hover:border-zinc-700'
                }`}
              >
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-medium text-white">Custom Cover Size</span>
                  <span className="text-xs text-zinc-400">(In Inches)</span>
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Enter the width, height, and DPI of your custom cover.
                </p>

                <div
                  className="mt-3 flex flex-wrap items-center gap-2"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCoverMode('custom');
                  }}
                >
                  <input
                    type="number"
                    aria-label="Cover width in inches"
                    placeholder="Width"
                    step="0.25"
                    min={4}
                    max={60}
                    value={coverWidth}
                    onFocus={() => setCoverMode('custom')}
                    onChange={(e) => {
                      setCoverMode('custom');
                      setCoverWidth(e.target.value);
                    }}
                    className="w-20 px-2.5 py-1.5 rounded bg-white text-zinc-900 placeholder:text-zinc-400 text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <span className="text-xs text-zinc-400 font-medium">×</span>
                  <input
                    type="number"
                    aria-label="Cover height in inches"
                    placeholder="Height"
                    step="0.25"
                    min={4}
                    max={40}
                    value={coverHeight}
                    onFocus={() => setCoverMode('custom')}
                    onChange={(e) => {
                      setCoverMode('custom');
                      setCoverHeight(e.target.value);
                    }}
                    className="w-20 px-2.5 py-1.5 rounded bg-white text-zinc-900 placeholder:text-zinc-400 text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <span className="text-xs text-zinc-400 font-medium">@</span>
                  <input
                    type="number"
                    aria-label="Cover DPI"
                    placeholder="DPI"
                    step={1}
                    min={72}
                    max={600}
                    value={coverDpi}
                    onFocus={() => setCoverMode('custom')}
                    onChange={(e) => {
                      setCoverMode('custom');
                      setCoverDpi(e.target.value);
                    }}
                    className="w-20 px-2.5 py-1.5 rounded bg-white text-zinc-900 placeholder:text-zinc-400 text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                {coverMode === 'custom' && (
                  <div className="mt-2 text-[11px] text-zinc-400 font-mono tabular-nums">
                    Cover output: {Math.round(effectiveW * effectiveDpi)} ×{' '}
                    {Math.round(effectiveH * effectiveDpi)} px · Locked first in filmstrip
                  </div>
                )}
              </div>
            </div>
          </div>

          {isRemoving && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
              {coverFrameCount > 0
                ? `Removing the cover page will delete its ${coverFrameCount} placed ${
                    coverFrameCount === 1 ? 'photo' : 'photos'
                  } from this cover layout. Your project library photos will stay safe.`
                : 'The empty cover page will be removed from the start of your filmstrip.'}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-3 border-t border-zinc-800">
            <div>
              {currentlyHasCover && coverMode !== 'none' && (
                <button
                  type="button"
                  onClick={() => setCoverMode('none')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Cover
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-md text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`px-4 py-1.5 rounded-md text-xs font-semibold text-white transition-colors ${
                  isRemoving
                    ? 'bg-red-600 hover:bg-red-500'
                    : 'bg-blue-600 hover:bg-blue-500'
                }`}
              >
                {isRemoving
                  ? 'Remove Cover'
                  : currentlyHasCover
                  ? 'Save Cover'
                  : coverMode === 'custom'
                  ? 'Add Cover'
                  : 'Done'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
