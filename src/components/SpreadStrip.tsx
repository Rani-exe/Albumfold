import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Lock, Plus } from 'lucide-react';
import {
  AlbumProject,
  getInteriorSpreadCount,
  getSpreadDimensions,
  getSpreadLabel,
  hasCoverSpread,
} from '../types/album';
import { renderSpreadToDataUrl } from '../lib/render';

interface SpreadStripProps {
  album: AlbumProject;
  currentIndex: number;
  photoUrlMap: Map<string, string>;
  filenameUrlMap: Map<string, string>;
  onSelectSpread: (index: number) => void;
  onReorderSpreads: (fromIndex: number, toIndex: number) => void;
  onAddSpread: () => void;
  onManageCover?: () => void;
}

interface DragState {
  fromIdx: number;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  active: boolean;
  insertSlot: number; // firstMovableIdx..spreads.length
}

export const SpreadStrip: React.FC<SpreadStripProps> = ({
  album,
  currentIndex,
  photoUrlMap,
  filenameUrlMap,
  onSelectSpread,
  onReorderSpreads,
  onAddSpread,
  onManageCover,
}) => {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [drag, setDrag] = useState<DragState | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;

  const hasCover = hasCoverSpread(album);
  const firstMovableIdx = hasCover ? 1 : 0;
  const interiorCount = getInteriorSpreadCount(album);

  const thumbWidth = 200;
  const thumbHeight = Math.max(44, Math.round((thumbWidth * album.height_in) / album.width_in));

  // Re-render thumbnails whenever spread frames or photo maps change
  useEffect(() => {
    let cancelled = false;
    const renderAll = async () => {
      const next: Record<string, string> = {};
      for (const sp of album.spreads) {
        const key = `${sp.id}:${JSON.stringify(sp.frames)}`;
        try {
          next[key] = await renderSpreadToDataUrl(
            album,
            sp,
            thumbWidth,
            photoUrlMap,
            filenameUrlMap,
            0.78
          );
        } catch {
          // ignore
        }
      }
      if (!cancelled) {
        setThumbs(next);
      }
    };
    renderAll();
    return () => {
      cancelled = true;
    };
  }, [album, photoUrlMap, filenameUrlMap]);

  const computeInsertSlot = (clientX: number, count: number): number => {
    for (let i = firstMovableIdx; i < count; i++) {
      const el = itemRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const mid = rect.left + rect.width / 2;
      if (clientX < mid) {
        return i;
      }
    }
    return count;
  };

  useEffect(() => {
    if (!drag) return;

    const handlePointerMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      const active = cur.active || dist >= 5;
      const insertSlot = active
        ? computeInsertSlot(e.clientX, album.spreads.length)
        : cur.insertSlot;

      // Auto-scroll strip horizontally near edges while dragging
      if (active && stripRef.current) {
        const sr = stripRef.current.getBoundingClientRect();
        if (e.clientX < sr.left + 40) {
          stripRef.current.scrollLeft -= 12;
        } else if (e.clientX > sr.right - 40) {
          stripRef.current.scrollLeft += 12;
        }
      }

      setDrag({
        ...cur,
        clientX: e.clientX,
        clientY: e.clientY,
        active,
        insertSlot,
      });
    };

    const handlePointerUp = () => {
      const cur = dragRef.current;
      setDrag(null);
      if (!cur) return;

      if (!cur.active) {
        onSelectSpread(cur.fromIdx);
        return;
      }

      const rawTarget =
        cur.insertSlot > cur.fromIdx ? cur.insertSlot - 1 : cur.insertSlot;
      const targetIdx = Math.max(firstMovableIdx, rawTarget);
      if (cur.fromIdx >= firstMovableIdx && targetIdx !== cur.fromIdx) {
        onReorderSpreads(cur.fromIdx, targetIdx);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [Boolean(drag), album.spreads.length, firstMovableIdx, onSelectSpread, onReorderSpreads]);

  const cardW = Math.round(thumbWidth * 0.72);
  const cardH = Math.round(thumbHeight * 0.72);

  const getCardSize = (spIndex: number) => {
    const sp = album.spreads[spIndex];
    if (!sp?.isCover) return { w: cardW, h: cardH };
    const dims = getSpreadDimensions(album, sp);
    const ratio = dims.width_in / Math.max(0.1, dims.height_in);
    let w = Math.round(cardH * ratio);
    let h = cardH;
    if (w > 180) {
      w = 180;
      h = Math.max(40, Math.round(w / ratio));
    }
    return { w: Math.max(52, w), h };
  };

  const draggedSpread = drag?.active ? album.spreads[drag.fromIdx] : null;
  const draggedThumb = draggedSpread
    ? thumbs[`${draggedSpread.id}:${JSON.stringify(draggedSpread.frames)}`]
    : null;

  return (
    <section className="h-36 shrink-0 bg-[#181a1e] border-t border-zinc-800 flex flex-col select-none">
      <div className="px-4 py-1.5 border-b border-zinc-800/70 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xs font-semibold text-zinc-400 truncate">
            Spreads{' '}
            <span className="text-zinc-500 font-normal ml-1">
              · {hasCover ? 'Cover locked · Drag spreads to reorder' : 'Drag to reorder'}
            </span>
          </span>
          {onManageCover && (
            <button
              type="button"
              onClick={onManageCover}
              title={
                hasCover
                  ? 'Edit cover size or remove cover page'
                  : 'Add a locked cover page to this album'
              }
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                hasCover
                  ? 'text-amber-300/90 hover:text-amber-200 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30'
                  : 'text-zinc-300 hover:text-white bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700'
              }`}
            >
              <BookOpen className="w-3 h-3" />
              <span>{hasCover ? 'Cover Settings' : 'Add Cover'}</span>
            </button>
          )}
        </div>
        <span className="text-xs text-zinc-500 tabular-nums shrink-0">
          {hasCover ? 'Cover + ' : ''}
          {interiorCount} {interiorCount === 1 ? 'spread' : 'spreads'}
        </span>
      </div>

      <div
        ref={stripRef}
        className="flex-1 overflow-x-auto overflow-y-hidden px-4 py-2 flex items-center gap-3"
      >
        {album.spreads.map((sp, i) => {
          const isCover = Boolean(sp.isCover);
          const label = getSpreadLabel(album, i);
          const size = getCardSize(i);
          const key = `${sp.id}:${JSON.stringify(sp.frames)}`;
          const src = thumbs[key];
          const isActive = i === currentIndex;
          const isBeingDragged = drag?.active && drag.fromIdx === i;
          const showBarBefore =
            !isCover &&
            drag?.active &&
            drag.insertSlot === i &&
            drag.fromIdx !== i &&
            drag.fromIdx !== i - 1;
          const showBarAfter =
            drag?.active &&
            i === album.spreads.length - 1 &&
            drag.insertSlot === album.spreads.length &&
            drag.fromIdx !== i;

          return (
            <React.Fragment key={sp.id}>
              {showBarBefore && (
                <div className="w-1 h-24 shrink-0 rounded-full bg-yellow-400 shadow-[0_0_8px_rgba(250,204,21,0.65)]" />
              )}

              <div
                ref={(el) => {
                  itemRefs.current[i] = el;
                }}
                role="button"
                tabIndex={0}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  if (isCover) {
                    onSelectSpread(i);
                    return;
                  }
                  e.preventDefault();
                  setDrag({
                    fromIdx: i,
                    startX: e.clientX,
                    startY: e.clientY,
                    clientX: e.clientX,
                    clientY: e.clientY,
                    active: false,
                    insertSlot: i,
                  });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectSpread(i);
                  }
                }}
                title={isCover ? 'Cover page (locked first)' : label}
                className={`shrink-0 flex flex-col items-center gap-1 p-1.5 rounded-lg transition-all outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                  isCover ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                } ${
                  isActive
                    ? isCover
                      ? 'bg-amber-500/15 ring-2 ring-amber-400'
                      : 'bg-blue-600/20 ring-2 ring-blue-500'
                    : isCover
                    ? 'hover:bg-zinc-800/70 ring-1 ring-amber-500/35'
                    : 'hover:bg-zinc-800/70 ring-1 ring-zinc-800'
                } ${isBeingDragged ? 'opacity-35 scale-95' : ''}`}
              >
                <div
                  style={{ width: `${size.w}px`, height: `${size.h}px` }}
                  className="bg-white rounded-xs overflow-hidden shadow-sm relative pointer-events-none"
                >
                  {src ? (
                    <img
                      src={src}
                      alt={label}
                      draggable={false}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-white" />
                  )}
                  <div className="absolute inset-y-0 left-1/2 w-px bg-black/15" />
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] tabular-nums whitespace-nowrap pointer-events-none ${
                    isCover
                      ? isActive
                        ? 'text-amber-300 font-semibold'
                        : 'text-amber-400/90 font-medium'
                      : isActive
                      ? 'text-blue-300 font-semibold'
                      : 'text-zinc-400'
                  }`}
                >
                  {isCover && <Lock className="w-2.5 h-2.5 shrink-0" />}
                  {label}
                </span>
              </div>

              {isCover && album.spreads.length > 1 && (
                <div className="h-16 w-px bg-zinc-700/80 shrink-0 mx-0.5" aria-hidden="true" />
              )}

              {showBarAfter && (
                <div className="w-1 h-24 shrink-0 rounded-full bg-yellow-400 shadow-[0_0_8px_rgba(250,204,21,0.65)]" />
              )}
            </React.Fragment>
          );
        })}

        <button
          type="button"
          onClick={() => {
            onAddSpread();
            requestAnimationFrame(() => {
              if (stripRef.current) {
                stripRef.current.scrollTo({
                  left: stripRef.current.scrollWidth,
                  behavior: 'smooth',
                });
              }
            });
          }}
          title="Add a new spread"
          className="group shrink-0 flex flex-col items-center gap-1 p-1.5 rounded-lg hover:bg-zinc-800/60 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <div
            style={{ width: `${cardW}px`, height: `${cardH}px` }}
            className="rounded-xs border border-dashed border-zinc-700 group-hover:border-blue-500/80 group-hover:bg-blue-600/10 flex items-center justify-center transition-colors"
          >
            <Plus className="w-5 h-5 text-zinc-400 group-hover:text-blue-400 transition-colors" />
          </div>
          <span className="text-[11px] font-medium text-zinc-400 group-hover:text-zinc-200 whitespace-nowrap transition-colors">
            Add Spread
          </span>
        </button>
      </div>

      {/* Floating drag ghost */}
      {drag?.active && draggedSpread && (
        <div
          style={{
            left: `${drag.clientX - cardW / 2}px`,
            top: `${drag.clientY - cardH / 2 - 12}px`,
          }}
          className="fixed z-50 pointer-events-none flex flex-col items-center gap-1 p-1.5 rounded-lg bg-[#23262e] ring-2 ring-yellow-400 shadow-2xl opacity-90"
        >
          <div
            style={{ width: `${cardW}px`, height: `${cardH}px` }}
            className="bg-white rounded-xs overflow-hidden relative"
          >
            {draggedThumb && (
              <img
                src={draggedThumb}
                alt="Moving spread"
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute inset-y-0 left-1/2 w-px bg-black/15" />
          </div>
          <span className="text-[11px] font-semibold text-yellow-300 tabular-nums whitespace-nowrap">
            {getSpreadLabel(album, drag.fromIdx)}
          </span>
        </div>
      )}
    </section>
  );
};
