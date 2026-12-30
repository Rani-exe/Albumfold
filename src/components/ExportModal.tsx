import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FileArchive,
  FileCode2,
  FileText,
  Images,
  X,
} from 'lucide-react';
import { AlbumProject, getInteriorSpreadCount, hasCoverSpread } from '../types/album';

export type ExportFormat = 'jpeg' | 'pdf' | 'albumcraft';

export interface ExportRequest {
  format: ExportFormat;
  pdfDpi?: number;
}

interface ExportModalProps {
  open: boolean;
  album: AlbumProject;
  isExporting: boolean;
  current: number;
  total: number;
  doneMessage: string | null;
  errorMessage: string | null;
  onStartExport: (req: ExportRequest) => void;
  onReset: () => void;
  onCancel: () => void;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  album,
  isExporting,
  current,
  total,
  doneMessage,
  errorMessage,
  onStartExport,
  onReset,
  onCancel,
  onClose,
}) => {
  const [format, setFormat] = useState<ExportFormat>('jpeg');
  const [pdfDpi, setPdfDpi] = useState<number>(album.dpi);

  useEffect(() => {
    if (open) {
      setPdfDpi(album.dpi);
    }
  }, [open, album.dpi]);

  if (!open) return null;

  const outWidthPx = Math.round(album.width_in * album.dpi);
  const outHeightPx = Math.round(album.height_in * album.dpi);
  const hasCover = hasCoverSpread(album);
  const spreadCount = album.spreads.length;
  const interiorCount = getInteriorSpreadCount(album);
  const summaryCountText = hasCover
    ? `Cover + ${interiorCount} ${interiorCount === 1 ? 'spread' : 'spreads'}`
    : `${spreadCount} ${spreadCount === 1 ? 'spread' : 'spreads'}`;
  const pct = total > 0 ? Math.round((current / total) * 100) : 0;
  const finished = Boolean(doneMessage || errorMessage);

  const actionLabel =
    format === 'jpeg'
      ? 'Export JPEGs'
      : format === 'pdf'
      ? 'Export PDF'
      : 'Export .albumfold';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-wizard-title"
    >
      <div className="w-full max-w-lg rounded-xl bg-[#1e2026] border border-zinc-700/80 shadow-2xl overflow-hidden text-zinc-100">
        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between gap-4">
          <div>
            <h3 id="export-wizard-title" className="text-base font-semibold text-white">
              {errorMessage
                ? 'Export Failed'
                : doneMessage
                ? 'Export Complete'
                : isExporting
                ? 'Exporting Album'
                : 'Export Album'}
            </h3>
            {!isExporting && !finished && (
              <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                {album.name} · {summaryCountText} · {album.width_in}×{album.height_in} in
              </p>
            )}
          </div>
          {(!isExporting || finished) && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
              aria-label="Close export dialog"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-6">
          {errorMessage ? (
            <p className="text-sm text-red-400">{errorMessage}</p>
          ) : doneMessage ? (
            <div className="flex items-start gap-3 text-sm text-zinc-200">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">{doneMessage}</p>
            </div>
          ) : isExporting ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-zinc-400 tabular-nums">
                <span>
                  Rendering spread {Math.min(current + 1, total)} of {total}
                </span>
                <span>
                  {format === 'pdf'
                    ? `${Math.round(album.width_in * pdfDpi)}px wide · ${pdfDpi} DPI`
                    : `${outWidthPx}px wide · ${album.dpi} DPI`}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Option 1: Print-ready JPEGs */}
              <button
                type="button"
                onClick={() => setFormat('jpeg')}
                className={`w-full flex items-start gap-3.5 p-3.5 rounded-lg border text-left transition-colors ${
                  format === 'jpeg'
                    ? 'bg-blue-600/15 border-blue-500 text-white'
                    : 'bg-[#141518] border-zinc-800 hover:border-zinc-700 text-zinc-200'
                }`}
              >
                <div
                  className={`p-2 rounded-md shrink-0 ${
                    format === 'jpeg'
                      ? 'bg-blue-600 text-white'
                      : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {spreadCount > 1 ? (
                    <FileArchive className="w-4 h-4" />
                  ) : (
                    <Images className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">JPEGs (Ready to Print)</div>
                  <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                    Full-bleed {outWidthPx}×{outHeightPx} px spreads with embedded {album.dpi} DPI
                    metadata{spreadCount > 1 ? ' in a ZIP archive' : ''}.
                  </p>
                </div>
              </button>

              {/* Option 2: Multi-page PDF */}
              <div
                className={`w-full rounded-lg border transition-colors ${
                  format === 'pdf'
                    ? 'bg-blue-600/15 border-blue-500 text-white'
                    : 'bg-[#141518] border-zinc-800 hover:border-zinc-700 text-zinc-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setFormat('pdf')}
                  className="w-full flex items-start gap-3.5 p-3.5 text-left"
                >
                  <div
                    className={`p-2 rounded-md shrink-0 ${
                      format === 'pdf'
                        ? 'bg-blue-600 text-white'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">PDF Document</div>
                    <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                      Multi-page PDF across {summaryCountText} ({album.width_in}×{album.height_in} in
                      {hasCover && album.coverConfig
                        ? `, cover ${album.coverConfig.width_in}×${album.coverConfig.height_in} in`
                        : ''}
                      ) for lab upload or client proofing.
                    </p>
                  </div>
                </button>

                {format === 'pdf' && (
                  <div className="px-3.5 pb-3.5 pt-1 pl-14 flex items-center gap-2">
                    <span className="text-[11px] text-zinc-400 mr-1">Resolution:</span>
                    <button
                      type="button"
                      onClick={() => setPdfDpi(album.dpi)}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium tabular-nums transition-colors ${
                        pdfDpi === album.dpi
                          ? 'bg-blue-600 text-white'
                          : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                      }`}
                    >
                      Print ({album.dpi} DPI)
                    </button>
                    {album.dpi > 150 && (
                      <button
                        type="button"
                        onClick={() => setPdfDpi(150)}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium tabular-nums transition-colors ${
                          pdfDpi === 150
                            ? 'bg-blue-600 text-white'
                            : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                        }`}
                      >
                        Client Proof (150 DPI)
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Option 3: .albumcraft project file */}
              <button
                type="button"
                onClick={() => setFormat('albumcraft')}
                className={`w-full flex items-start gap-3.5 p-3.5 rounded-lg border text-left transition-colors ${
                  format === 'albumcraft'
                    ? 'bg-blue-600/15 border-blue-500 text-white'
                    : 'bg-[#141518] border-zinc-800 hover:border-zinc-700 text-zinc-200'
                }`}
              >
                <div
                  className={`p-2 rounded-md shrink-0 ${
                    format === 'albumcraft'
                      ? 'bg-blue-600 text-white'
                      : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  <FileCode2 className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">Albumfold File (.albumfold)</div>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Save an editable project file with all spread layouts and settings to reopen
                    later.
                  </p>
                </div>
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-zinc-800 bg-[#181a1e] flex items-center justify-between gap-2">
          {finished ? (
            <>
              <button
                type="button"
                onClick={onReset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Export Another
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors"
              >
                Done
              </button>
            </>
          ) : isExporting ? (
            <div className="w-full flex justify-end">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition-colors"
              >
                Cancel
              </button>
            </div>
          ) : (
            <>
              <span className="text-[11px] text-zinc-500">Choose a format to download</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 rounded-md text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => onStartExport({ format, pdfDpi })}
                  className="px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors"
                >
                  {actionLabel}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
