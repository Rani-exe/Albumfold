import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlbumProject, PhotoAsset } from './types/album';
import { SAMPLE_PHOTOS } from './lib/samplePhotos';
import {
  createProject,
  deleteProject,
  deleteProjectPhotos,
  exportAlbumCraftJson,
  listProjects,
  loadProjectPhotos,
  parseAlbumCraftJson,
  saveImportedPhotos,
  saveProject,
} from './lib/storage';
import { HomeView } from './components/HomeView';
import { EditorView } from './components/EditorView';

function projectUsesSamplePhotos(project: AlbumProject): boolean {
  if (project.id === 'demo_coastal_editorial') return true;
  return project.spreads.some((sp) =>
    sp.frames.some((f) => f.path.startsWith('/src/assets/images/'))
  );
}

export default function App() {
  const [projects, setProjects] = useState<AlbumProject[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [activeProject, setActiveProject] = useState<AlbumProject | null>(null);
  const [projectPhotos, setProjectPhotos] = useState<PhotoAsset[]>([]);
  const [includeSamples, setIncludeSamples] = useState(false);
  const [hiddenSamplePaths, setHiddenSamplePaths] = useState<Set<string>>(new Set());
  const [importError, setImportError] = useState<string | null>(null);

  const refreshProjects = useCallback(async () => {
    setLoadingProjects(true);
    try {
      const list = await listProjects();
      setProjects(list);
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  useEffect(() => {
    refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    if (!activeProject) {
      setProjectPhotos([]);
      setIncludeSamples(false);
      setHiddenSamplePaths(new Set());
      return;
    }

    let cancelled = false;
    setProjectPhotos([]);
    setHiddenSamplePaths(new Set());
    setIncludeSamples(projectUsesSamplePhotos(activeProject));

    loadProjectPhotos(activeProject)
      .then((loaded) => {
        if (!cancelled) {
          setProjectPhotos(loaded);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProjectPhotos([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeProject?.id]);

  const photos = useMemo(() => {
    const map = new Map<string, PhotoAsset>();
    if (includeSamples) {
      for (const s of SAMPLE_PHOTOS) {
        if (!hiddenSamplePaths.has(s.path)) {
          map.set(s.path, s);
        }
      }
    }
    for (const p of projectPhotos) {
      map.set(p.path, p);
    }
    return Array.from(map.values());
  }, [includeSamples, hiddenSamplePaths, projectPhotos]);

  const handleImportFiles = useCallback(
    async (files: File[]) => {
      if (!activeProject) return [];
      const added = await saveImportedPhotos(activeProject.id, files);
      if (added.length > 0) {
        setProjectPhotos((prev) => {
          const map = new Map(prev.map((p) => [p.path, p]));
          for (const a of added) {
            map.set(a.path, a);
          }
          return Array.from(map.values());
        });
      }
      return added;
    },
    [activeProject?.id]
  );

  const handleRemoveProjectPhotos = useCallback(
    async (paths: string[]) => {
      if (!activeProject || paths.length === 0) return;
      const removeSet = new Set(paths);
      const localPaths = paths.filter((p) => !p.startsWith('/src/assets/images/'));
      const samplePaths = paths.filter((p) => p.startsWith('/src/assets/images/'));

      if (localPaths.length > 0) {
        await deleteProjectPhotos(activeProject.id, localPaths);
        setProjectPhotos((prev) => prev.filter((p) => !removeSet.has(p.path)));
      }
      if (samplePaths.length > 0) {
        setHiddenSamplePaths((prev) => {
          const next = new Set(prev);
          for (const sp of samplePaths) next.add(sp);
          return next;
        });
      }
    },
    [activeProject?.id]
  );

  const handleCreateProject = async (
    name: string,
    widthIn: number,
    heightIn: number,
    dpi: number
  ) => {
    const created = await createProject(name, widthIn, heightIn, dpi);
    await refreshProjects();
    setActiveProject(created);
  };

  const handleImportProjectFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseAlbumCraftJson(text, file.name.replace(/\.albumcraft$/i, ''));
      const saved = await saveProject(parsed);
      await refreshProjects();
      setActiveProject(saved);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not open .albumcraft file');
    }
  };

  const handleExportProjectFile = (project: AlbumProject) => {
    const json = exportAlbumCraftJson(project);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = project.name.replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '') || 'Album';
    a.href = url;
    a.download = `${safeName}.albumcraft`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleSaveProject = async (project: AlbumProject) => {
    const saved = await saveProject(project);
    setProjects((prev) => {
      const idx = prev.findIndex((p) => p.id === saved.id);
      if (idx === -1) return [saved, ...prev];
      const next = [...prev];
      next[idx] = saved;
      return next.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    });
    return saved;
  };

  const handleDeleteProject = async (id: string) => {
    await deleteProject(id);
    await refreshProjects();
  };

  const handleRenameProject = async (id: string, nextName: string) => {
    const trimmed = nextName.trim();
    if (!trimmed) return;
    const target = projects.find((p) => p.id === id);
    if (!target || target.name === trimmed) return;
    await handleSaveProject({ ...target, name: trimmed });
  };

  if (activeProject) {
    return (
      <EditorView
        key={activeProject.id}
        initialAlbum={activeProject}
        photos={photos}
        hasSamplesLoaded={includeSamples}
        onImportFiles={handleImportFiles}
        onRemovePhotos={handleRemoveProjectPhotos}
        onLoadSamples={() => {
          setHiddenSamplePaths(new Set());
          setIncludeSamples(true);
        }}
        onSaveProject={handleSaveProject}
        onExportProjectFile={handleExportProjectFile}
        onBackToHome={() => {
          setActiveProject(null);
          refreshProjects();
        }}
      />
    );
  }

  return (
    <>
      <HomeView
        projects={projects}
        loading={loadingProjects}
        onOpenProject={(p) => setActiveProject(p)}
        onCreateProject={handleCreateProject}
        onImportProjectFile={handleImportProjectFile}
        onExportProjectFile={handleExportProjectFile}
        onRenameProject={handleRenameProject}
        onDeleteProject={handleDeleteProject}
      />

      {importError && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl bg-white border border-zinc-200 p-6 shadow-xl space-y-4 text-zinc-900">
            <h3 className="text-base font-semibold">Import Error</h3>
            <p className="text-sm text-zinc-600">{importError}</p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setImportError(null)}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
