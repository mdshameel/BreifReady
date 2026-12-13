import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  FileStack,
  FolderPlus,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  type CreateProjectInput,
  type Project,
  type StudioMember,
  type WorkspaceMode,
} from '../lib/types';
import { validateProjectInput } from '../lib/validation';

interface DashboardPageProps {
  projects: Project[];
  loading: boolean;
  error: string | null;
  workspaceName: string;
  workspaceMode: WorkspaceMode;
  members?: StudioMember[];
  onOpenProject: (projectId: string) => void;
  onCreateProject: (input: CreateProjectInput) => Promise<void>;
  onLoadSampleProject: () => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onRetryLoad: () => Promise<void>;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  projects,
  loading,
  error,
  workspaceName,
  workspaceMode,
  members = [],
  onOpenProject,
  onCreateProject,
  onLoadSampleProject,
  onDeleteProject,
  onRetryLoad,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // New Project Dialog state
  const [name, setName] = useState('');
  const [clientName, setClientName] = useState('');
  const [description, setDescription] = useState('');
  const [dialogMode, setDialogMode] = useState<WorkspaceMode>(workspaceMode);
  const [selectedTeamIds, setSelectedTeamIds] = useState<string[]>(() =>
    members.map((m) => m.id)
  );
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.clientName.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [projects, searchQuery]);

  const openNewProjectDialog = () => {
    setName('');
    setClientName('');
    setDescription('');
    setDialogMode(workspaceMode);
    setSelectedTeamIds(members.map((m) => m.id));
    setFormError(null);
    setNewProjectOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const input: CreateProjectInput = {
      name: name.trim(),
      clientName: clientName.trim(),
      description: description.trim(),
      workspaceMode: dialogMode,
    };
    const err = validateProjectInput(input);
    if (err) {
      setFormError(err);
      return;
    }
    setCreating(true);
    try {
      await onCreateProject(input);
      setNewProjectOpen(false);
    } catch (eObj) {
      setFormError(eObj instanceof Error ? eObj.message : 'Failed to create project.');
    } finally {
      setCreating(false);
    }
  };

  const handleLoadSample = async () => {
    setSampleError(null);
    setLoadingSample(true);
    try {
      await onLoadSampleProject();
    } catch (err) {
      setSampleError(err instanceof Error ? err.message : 'Failed to load sample project.');
    } finally {
      setLoadingSample(false);
    }
  };

  const handleDelete = async (projectId: string) => {
    setDeletingId(projectId);
    setSampleError(null);
    try {
      await onDeleteProject(projectId);
      setConfirmDeleteId(null);
    } catch (err) {
      setSampleError(err instanceof Error ? err.message : 'Failed to delete project.');
    } finally {
      setDeletingId(null);
    }
  };

  const toggleTeamMember = (memberId: string) => {
    setSelectedTeamIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId]
    );
  };

  const formatUpdated = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return 'Recently';
    }
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-background min-h-screen">
      {/* Top Page Header */}
      <header className="bg-surface border-b border-outline px-8 py-6">
        <div className="max-w-[1140px] mx-auto flex items-center justify-between gap-6">
          <div>
            <h1 className="text-headline-lg text-on-surface">Projects</h1>
            <p className="text-body-sm text-on-surface-secondary mt-1">
              {workspaceName} · Turn scattered client inputs into structured, human-verified
              requirements.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={loadingSample}
              onClick={handleLoadSample}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-surface border border-outline-strong text-label-lg text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer disabled:opacity-60"
            >
              {loadingSample ? (
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
              ) : (
                <Sparkles className="w-4 h-4 text-primary" />
              )}
              <span>Load sample project</span>
            </button>

            <button
              type="button"
              onClick={openNewProjectDialog}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-on-primary text-label-lg hover:bg-primary/90 transition-colors cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
              <span>New project</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-8 py-8">
        <div className="max-w-[1140px] mx-auto space-y-6">
          {/* Error banners */}
          {(error || sampleError) && (
            <div className="flex items-center justify-between gap-4 p-4 rounded-md bg-error-bg border border-error/25 text-on-error-bg">
              <div className="flex items-center gap-2.5 text-body-sm">
                <AlertCircle className="w-4 h-4 text-error shrink-0" />
                <span>{error || sampleError}</span>
              </div>
              {error && (
                <button
                  type="button"
                  onClick={onRetryLoad}
                  className="px-3 py-1 rounded-sm bg-surface border border-error/30 text-label-md text-on-error-bg hover:bg-error-bg cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* Search & Summary Bar */}
          <div className="flex items-center justify-between gap-4">
            <div className="relative w-80">
              <Search className="w-4 h-4 text-secondary-text absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search projects or clients..."
                className="w-full pl-9 pr-3 py-2 rounded-md bg-surface border border-outline text-body-sm text-on-surface placeholder:text-secondary-text focus:outline-none focus:border-primary"
              />
            </div>

            <div className="text-label-md text-secondary-text">
              {filteredProjects.length}{' '}
              {filteredProjects.length === 1 ? 'project' : 'projects'}
            </div>
          </div>

          {/* Project List */}
          {loading ? (
            <div className="bg-surface border border-outline rounded-lg p-16 flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-6 h-6 text-primary animate-spin" />
              <p className="text-body-sm text-on-surface-secondary">Loading workspace projects…</p>
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="bg-surface border border-outline rounded-lg p-14 text-center">
              <div className="w-11 h-11 rounded-md bg-surface-secondary border border-outline flex items-center justify-center mx-auto text-secondary-text mb-4">
                <FileStack className="w-5 h-5" />
              </div>
              <h2 className="text-title-lg text-on-surface">
                {projects.length === 0 ? 'No projects yet' : 'No matching projects'}
              </h2>
              <p className="text-body-sm text-on-surface-secondary mt-1 max-w-md mx-auto">
                {projects.length === 0
                  ? 'Start a blank project or load the Meridian Online Store sample project (with WhatsApp, PDF, and voice transcript sources) to test every screen.'
                  : 'Try a different project name or client search term.'}
              </p>
              {projects.length === 0 && (
                <div className="mt-6 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    disabled={loadingSample}
                    onClick={handleLoadSample}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-surface border border-outline-strong text-label-lg text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer"
                  >
                    {loadingSample ? (
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    ) : (
                      <Sparkles className="w-4 h-4 text-primary" />
                    )}
                    <span>Load sample project</span>
                  </button>
                  <button
                    type="button"
                    onClick={openNewProjectDialog}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-on-primary text-label-lg hover:bg-primary/90 transition-colors cursor-pointer"
                  >
                    <FolderPlus className="w-4 h-4" />
                    <span>New project</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-surface border border-outline rounded-lg overflow-hidden divide-y divide-outline">
              {filteredProjects.map((project) => (
                <div
                  key={project.id}
                  className="px-6 py-5 flex items-center justify-between gap-6 hover:bg-background/60 transition-colors group"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProject(project.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <h2 className="text-title-lg text-on-surface group-hover:text-primary transition-colors truncate">
                        {project.name}
                      </h2>
                      <span className="px-2 py-0.5 rounded-full bg-surface-secondary border border-outline text-label-sm text-on-surface-secondary capitalize shrink-0">
                        {project.workspaceMode}
                      </span>
                    </div>
                    <p className="text-body-sm text-on-surface-secondary mt-0.5 truncate">
                      {project.clientName}
                      {project.description ? ` — ${project.description}` : ''}
                    </p>
                    <div className="flex items-center gap-4 mt-2.5 text-label-sm text-secondary-text">
                      <span>
                        {project.sourceCount}{' '}
                        {project.sourceCount === 1 ? 'source' : 'sources'}
                      </span>
                      <span>·</span>
                      <span>Updated {formatUpdated(project.updatedAt)}</span>
                    </div>
                  </button>

                  {/* Category Counts (Always labeled with text, never dot-only) */}
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-confirmed-bg text-on-confirmed-bg text-label-md border border-confirmed/20">
                      <span className="font-semibold">{project.confirmedCount}</span> Confirmed
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-unclear-bg text-on-unclear-bg text-label-md border border-unclear/20">
                      <span className="font-semibold">{project.unclearCount}</span> Unclear
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-missing-bg text-on-missing-bg text-label-md border border-missing/20">
                      <span className="font-semibold">{project.missingCount}</span> Missing
                    </span>
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    {confirmDeleteId === project.id ? (
                      <div className="flex items-center gap-1.5 bg-error-bg/70 border border-error/25 rounded-md px-2.5 py-1">
                        <span className="text-label-sm text-on-error-bg">Delete?</span>
                        <button
                          type="button"
                          disabled={deletingId === project.id}
                          onClick={() => handleDelete(project.id)}
                          className="px-2 py-0.5 rounded-sm bg-error text-on-error text-label-sm cursor-pointer disabled:opacity-50"
                        >
                          {deletingId === project.id ? '…' : 'Yes'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-0.5 rounded-sm bg-surface border border-outline text-label-sm text-on-surface cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(project.id)}
                        title="Delete project"
                        className="p-2 rounded-sm text-secondary-text hover:text-error hover:bg-error-bg/60 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenProject(project.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-outline-strong bg-surface text-label-md text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer"
                    >
                      <span>Open</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {/* New Project Dialog (Glass Overlay) */}
      {newProjectOpen && (
        <div
          className="fixed inset-0 z-50 glass-backdrop flex items-center justify-center p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-project-title"
        >
          <div className="glass-dialog border border-outline rounded-lg shadow-xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-outline flex items-center justify-between">
              <div>
                <h2 id="new-project-title" className="text-title-lg text-on-surface">
                  New project
                </h2>
                <p className="text-body-sm text-secondary-text">
                  Workspace: {workspaceName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewProjectOpen(false)}
                className="p-1.5 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="px-6 py-5 space-y-4">
              {formError && (
                <div className="flex items-start gap-2 p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm">
                  <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Freelancer / Company Mode Toggle */}
              <div>
                <label className="block text-label-lg text-on-surface mb-1.5">
                  Project mode
                </label>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-md bg-surface-secondary border border-outline">
                  <button
                    type="button"
                    onClick={() => setDialogMode('freelancer')}
                    className={`flex items-center justify-center gap-2 py-2 rounded-sm text-label-lg transition-colors cursor-pointer ${
                      dialogMode === 'freelancer'
                        ? 'bg-surface text-on-surface shadow-xs font-medium'
                        : 'text-on-surface-secondary hover:text-on-surface'
                    }`}
                  >
                    <User className="w-4 h-4" />
                    <span>Freelancer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDialogMode('company')}
                    className={`flex items-center justify-center gap-2 py-2 rounded-sm text-label-lg transition-colors cursor-pointer ${
                      dialogMode === 'company'
                        ? 'bg-surface text-on-surface shadow-xs font-medium'
                        : 'text-on-surface-secondary hover:text-on-surface'
                    }`}
                  >
                    <Building2 className="w-4 h-4" />
                    <span>Company</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-label-lg text-on-surface mb-1.5">
                  Project name <span className="text-error">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Meridian Online Store"
                  className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                  required
                />
              </div>

              <div>
                <label className="block text-label-lg text-on-surface mb-1.5">
                  Client name <span className="text-error">*</span>
                </label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="e.g., Meridian Home Goods"
                  className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                  required
                />
              </div>

              <div>
                <label className="block text-label-lg text-on-surface mb-1.5">
                  Brief summary
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short context about what is being built (optional)"
                  className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary resize-none"
                />
              </div>

              {/* Team Section — Visible ONLY for Company */}
              {dialogMode === 'company' && (
                <div className="p-3.5 rounded-md bg-surface-secondary/70 border border-outline space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-label-lg text-on-surface">
                      <Users className="w-4 h-4 text-primary" />
                      <span>Team</span>
                    </div>
                    <span className="text-label-sm text-secondary-text">
                      {selectedTeamIds.length} selected
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {members.map((member) => {
                      const checked = selectedTeamIds.includes(member.id);
                      return (
                        <label
                          key={member.id}
                          className={`flex items-center gap-2.5 p-2 rounded-sm border cursor-pointer transition-colors ${
                            checked
                              ? 'bg-surface border-primary/40'
                              : 'bg-surface/50 border-outline'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleTeamMember(member.id)}
                            className="accent-primary"
                          />
                          <div className="min-w-0">
                            <div className="text-label-md text-on-surface truncate">
                              {member.name}
                            </div>
                            <div className="text-label-sm text-secondary-text truncate">
                              {member.role}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setNewProjectOpen(false)}
                  className="px-4 py-2 rounded-md border border-outline-strong bg-surface text-label-lg text-on-surface hover:bg-surface-secondary cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-on-primary text-label-lg hover:bg-primary/90 cursor-pointer disabled:opacity-50"
                >
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Create project</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
