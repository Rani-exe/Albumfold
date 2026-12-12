import React, { useState } from 'react';
import { X } from 'lucide-react';

interface NewAlbumModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, widthIn: number, heightIn: number, dpi: number) => void;
}

const PRESETS = [
  { label: '20 × 10 in Panoramic', w: 20, h: 10, dpi: 300 },
  { label: '24 × 12 in Grand', w: 24, h: 12, dpi: 300 },
  { label: '16 × 8 in Compact', w: 16, h: 8, dpi: 300 },
  { label: '16 × 12 in Vertical', w: 16, h: 12, dpi: 300 },
];

export const NewAlbumModal: React.FC<NewAlbumModalProps> = ({ open, onClose, onCreate }) => {
  const [name, setName] = useState('My Wedding Album');
  const [widthIn, setWidthIn] = useState(20);
  const [heightIn, setHeightIn] = useState(10);
  const [dpi, setDpi] = useState(300);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clampedW = Math.max(4, Math.min(60, Number(widthIn) || 20));
    const clampedH = Math.max(4, Math.min(40, Number(heightIn) || 10));
    const clampedDpi = Math.max(72, Math.min(600, Math.round(Number(dpi) || 300)));
    onCreate(name.trim() || 'Untitled Album', clampedW, clampedH, clampedDpi);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-album-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[#1e2026] border border-zinc-700/80 shadow-2xl overflow-hidden text-zinc-100">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
          <h2 id="new-album-title" className="text-lg font-semibold tracking-tight">
            New Album Project
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div>
            <label htmlFor="album-name" className="block text-xs font-medium text-zinc-400 mb-1.5">
              Project Name
            </label>
            <input
              id="album-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Amalfi Wedding"
              autoFocus
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#141518] border border-zinc-700 text-sm text-white focus:outline-none focus:border-blue-500 transition-colors"
            />
          </div>

          <div>
            <div className="text-xs font-medium text-zinc-400 mb-2">Studio Presets</div>
            <div className="grid grid-cols-2 gap-2">
              {PRESETS.map((preset) => {
                const active = widthIn === preset.w && heightIn === preset.h && dpi === preset.dpi;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setWidthIn(preset.w);
                      setHeightIn(preset.h);
                      setDpi(preset.dpi);
                    }}
                    className={`px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                        : 'bg-[#141518] border-zinc-800 text-zinc-300 hover:border-zinc-600'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="spread-width" className="block text-xs font-medium text-zinc-400 mb-1.5">
                Spread Width (in)
              </label>
              <input
                id="spread-width"
                type="number"
                step="0.25"
                min={4}
                max={60}
                value={widthIn}
                onChange={(e) => setWidthIn(parseFloat(e.target.value) || 4)}
                className="w-full px-3 py-2 rounded-lg bg-[#141518] border border-zinc-700 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label htmlFor="spread-height" className="block text-xs font-medium text-zinc-400 mb-1.5">
                Spread Height (in)
              </label>
              <input
                id="spread-height"
                type="number"
                step="0.25"
                min={4}
                max={40}
                value={heightIn}
                onChange={(e) => setHeightIn(parseFloat(e.target.value) || 4)}
                className="w-full px-3 py-2 rounded-lg bg-[#141518] border border-zinc-700 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label htmlFor="spread-dpi" className="block text-xs font-medium text-zinc-400 mb-1.5">
                Print DPI
              </label>
              <input
                id="spread-dpi"
                type="number"
                step={1}
                min={72}
                max={600}
                value={dpi}
                onChange={(e) => setDpi(parseInt(e.target.value, 10) || 300)}
                className="w-full px-3 py-2 rounded-lg bg-[#141518] border border-zinc-700 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="text-xs text-zinc-400 font-mono tabular-nums">
            Output dimensions: {Math.round(widthIn * dpi)} × {Math.round(heightIn * dpi)} px per spread
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap"
            >
              Create Album
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
