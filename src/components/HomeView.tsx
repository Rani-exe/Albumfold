import React, { useRef, useState } from 'react';
import { BookOpen, Download, FolderInput, Pencil, Plus, Trash2 } from 'lucide-react';
import { AlbumProject, CoverConfig, getInteriorSpreadCount, hasCoverSpread } from '../types/album';
import { NewAlbumModal } from './NewAlbumModal';

interface HomeViewProps {
  projects: AlbumProject[];
  loading: boolean;
  onOpenProject: (project: AlbumProject) => void;
  onCreateProject: (
    name: string,
    widthIn: number,
    heightIn: number,
    dpi: number,
    coverConfig: CoverConfig | null
  ) => void;
  onImportProjectFile: (file: File) => void;
  onExportProjectFile: (project: AlbumProject) => void;
  onRenameProject: (id: string, nextName: string) => void;
  onDeleteProject: (id: string) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  projects,
  loading,
  onOpenProject,
  onCreateProject,
  onImportProjectFile,
  onExportProjectFile,
  onRenameProject,
  onDeleteProject,
}) => {
  const [showNewModal, setShowNewModal] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleImportChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportProjectFile(file);
    }
    e.target.value = '';
  };

  const formatDate = (ts: number) => {
    try {
      return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(new Date(ts));
    } catch {
      return '';
    }
  };

  const startRenaming = (project: AlbumProject) => {
    setRenamingId(project.id);
    setRenameDraft(project.name);
  };

  const commitRename = (projectId: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) {
      onRenameProject(projectId, trimmed);
    }
    setRenamingId(null);
  };

  const projectToDelete = projects.find((p) => p.id === confirmDeleteId) || null;

  return (
    <div className="min-h-screen flex bg-[#f4f4f6] text-zinc-900">
      {/* Left Navigation Sidebar */}
      <aside className="w-64 shrink-0 bg-[#181a1e] text-zinc-200 flex flex-col border-r border-zinc-800">
        <nav className="p-4 pt-5 space-y-1 border-b border-zinc-800/80">
          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            New Album Project
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-zinc-300 hover:text-white hover:bg-zinc-800/70 transition-colors whitespace-nowrap"
          >
            <FolderInput className="w-4 h-4 shrink-0 text-zinc-400" />
            Import Album
          </button>
        </nav>

        <div className="flex-1 overflow-y-auto px-4 py-5">
          <div className="px-2 mb-2.5 text-xs font-medium text-zinc-500">
            Saved Projects
          </div>
          {projects.length === 0 && !loading ? (
            <p className="px-2 text-xs text-zinc-500">No saved projects yet.</p>
          ) : (
            <ul className="space-y-1">
              {projects.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onOpenProject(p)}
                    className="w-full text-left px-3 py-2 rounded-lg text-sm text-zinc-300 hover:text-white hover:bg-zinc-800/70 transition-colors block truncate"
                  >
                    {p.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".albumfold,.albumcraft,.json"
          onChange={handleImportChange}
          className="hidden"
        />
      </aside>

      {/* Main Studio Gallery */}
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-6xl mx-auto px-8 py-10 space-y-10">
          {/* Editorial Hero Split */}
          <section className="bg-white rounded-xl border border-zinc-200 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-xs">
            <div className="lg:col-span-7 p-8 lg:p-10 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <p className="text-xs font-medium text-blue-600 tracking-wide">
                  Photobook &amp; Spread Studio
                </p>
                <h1 className="font-serif text-4xl lg:text-5xl font-semibold tracking-tight text-zinc-900 leading-[1.08] text-balance">
                  Design heirloom album spreads with darkroom precision.
                </h1>
                <p className="text-sm lg:text-base text-zinc-600 max-w-xl leading-relaxed">
                  Drop your shoot folder onto the workspace, snap frames to print bleed and gutter safe zones, pan focal crops inside any frame, and export full-resolution JPEG spreads.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowNewModal(true)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  New Project
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white hover:bg-zinc-50 text-zinc-800 border border-zinc-300 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <FolderInput className="w-4 h-4 text-zinc-500" />
                  Import Album
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 relative min-h-[260px] bg-[#eeede4] border-t lg:border-t-0 lg:border-l border-zinc-200 flex items-center justify-center p-6">
              <img
                src="/assets/aistudio/Albumfold_Logo_89f19bdc.jpeg"
                alt="Albumfold — Photobook & Album Builder"
                className="w-full max-w-[420px] aspect-[16/9] object-contain mix-blend-multiply brightness-[1.04] contrast-[1.02]"
              />
            </div>
          </section>

          {/* Recent Projects Grid */}
          <section className="space-y-5">
            <div className="flex items-baseline justify-between border-b border-zinc-200 pb-3">
              <h2 className="text-xl font-semibold tracking-tight text-zinc-900">
                Recent Projects
              </h2>
              <span className="text-xs text-zinc-500 tabular-nums">
                {projects.length} {projects.length === 1 ? 'album' : 'albums'}
              </span>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((k) => (
                  <div
                    key={k}
                    className="h-64 rounded-xl bg-zinc-200/70 animate-pulse border border-zinc-200"
                  />
                ))}
              </div>
            ) : projects.length === 0 ? (
              <div className="bg-white rounded-xl border border-zinc-200 p-12 text-center space-y-4">
                <p className="text-base font-medium text-zinc-800">
                  No albums in your studio yet
                </p>
                <p className="text-sm text-zinc-500 max-w-md mx-auto">
                  Create a blank spread book or import an existing `.albumfold` file from your computer.
                </p>
                <button
                  type="button"
                  onClick={() => setShowNewModal(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Create First Album
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {projects.map((project) => {
                  const coverSrc = project.cover
                    ? project.cover.startsWith('data:image/')
                      ? project.cover
                      : `data:image/jpeg;base64,${project.cover}`
                    : null;

                  return (
                    <article
                      key={project.id}
                      className="group bg-white rounded-xl border border-zinc-200 overflow-hidden flex flex-col hover:border-zinc-300 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenProject(project)}
                        className="relative aspect-[2/1] w-full bg-zinc-100 overflow-hidden text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        {coverSrc ? (
                          <img
                            src={coverSrc}
                            alt={`${project.name} cover spread`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-100 text-zinc-400 gap-1">
                            <BookOpen className="w-6 h-6" />
                            <span className="text-xs">Blank Spread</span>
                          </div>
                        )}
                      </button>

                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div>
                          {renamingId === project.id ? (
                            <input
                              type="text"
                              autoFocus
                              value={renameDraft}
                              onFocus={(e) => e.currentTarget.select()}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onBlur={() => commitRename(project.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitRename(project.id);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setRenamingId(null);
                                }
                              }}
                              aria-label="Rename album"
                              className="w-full px-2 py-0.5 -ml-2 rounded-md border border-blue-500 bg-white text-sm font-semibold text-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenProject(project)}
                              className="text-left font-semibold text-zinc-900 hover:text-blue-600 transition-colors truncate block w-full"
                            >
                              {project.name}
                            </button>
                          )}
                          <div className="mt-1 flex items-center flex-wrap gap-1.5 text-xs text-zinc-500 tabular-nums">
                            <span>
                              {project.width_in}×{project.height_in} in
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{project.dpi} DPI</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {(() => {
                                const interior = getInteriorSpreadCount(project);
                                const label = `${interior} ${interior === 1 ? 'spread' : 'spreads'}`;
                                return hasCoverSpread(project) ? `Cover + ${label}` : label;
                              })()}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{formatDate(project.updatedAt)}</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-zinc-100">
                          <button
                            type="button"
                            onClick={() => onOpenProject(project)}
                            className="text-xs font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap"
                          >
                            Open in Editor
                          </button>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startRenaming(project)}
                              title="Rename album"
                              aria-label={`Rename ${project.name}`}
                              className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onExportProjectFile(project)}
                              title="Download .albumfold project file"
                              aria-label={`Export ${project.name} project file`}
                              className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(project.id)}
                              title="Delete project"
                              aria-label={`Delete ${project.name}`}
                              className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* New Album Dialog */}
      <NewAlbumModal
        open={showNewModal}
        onClose={() => setShowNewModal(false)}
        onCreate={(name, w, h, dpi, coverConfig) => {
          setShowNewModal(false);
          onCreateProject(name, w, h, dpi, coverConfig);
        }}
      />

      {/* Delete Confirmation Dialog */}
      {projectToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl bg-white border border-zinc-200 p-6 shadow-xl space-y-4">
            <h3 className="text-base font-semibold text-zinc-900">Delete Project</h3>
            <p className="text-sm text-zinc-600">
              Delete <span className="font-medium text-zinc-900">{projectToDelete.name}</span>? This cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-4 py-2 rounded-lg text-sm font-medium text-zinc-700 hover:bg-zinc-100 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteProject(projectToDelete.id);
                  setConfirmDeleteId(null);
                }}
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-red-600 hover:bg-red-700 text-white transition-colors"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
