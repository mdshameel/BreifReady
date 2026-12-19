import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  GripVertical,
  LayoutGrid,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { RequirementModal } from '../components/RequirementModal';
import {
  CategoryBadge,
  ClientConfirmationBadge,
  QuoteUnverifiedBadge,
  RequirementCheckBadges,
} from '../components/StatusBadges';
import {
  getMemberById,
  type CreateRequirementInput,
  type Project,
  type Requirement,
  type Section,
  type SectionsSubView,
  type Source,
  type StudioMember,
  type UpdateRequirementInput,
} from '../lib/types';
import { validateSectionName } from '../lib/validation';

interface SectionsPageProps {
  project: Project;
  sources: Source[];
  sections: Section[];
  requirements: Requirement[];
  members?: StudioMember[];
  subView: SectionsSubView;
  onChangeSubView: (view: SectionsSubView) => void;
  onAddSection: (input: { name: string; order: number; assigneeId: string | null }) => Promise<void>;
  onUpdateSection: (
    sectionId: string,
    patch: Partial<Pick<Section, 'name' | 'order' | 'assigneeId'>>
  ) => Promise<void>;
  onReorderSections: (orderedSectionIds: string[]) => Promise<void>;
  onDeleteSection: (sectionId: string) => Promise<void>;
  onAddRequirement: (input: CreateRequirementInput) => Promise<void>;
  onUpdateRequirement: (requirementId: string, patch: UpdateRequirementInput) => Promise<void>;
  onDeleteRequirement: (requirementId: string) => Promise<void>;
  onGoToDocument: () => void;
}

export const SectionsPage: React.FC<SectionsPageProps> = ({
  project,
  sources,
  sections,
  requirements,
  members = [],
  subView,
  onChangeSubView,
  onAddSection,
  onUpdateSection,
  onReorderSections,
  onDeleteSection,
  onAddRequirement,
  onUpdateRequirement,
  onDeleteRequirement,
  onGoToDocument,
}) => {
  const isCompany = project.workspaceMode === 'company';

  const [addingSection, setAddingSection] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [sectionSaving, setSectionSaving] = useState(false);
  const [renamingSectionId, setRenamingSectionId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteSectionId, setConfirmDeleteSectionId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Drag & Drop state
  const [draggingReqId, setDraggingReqId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null); // 'unassigned' or section.id

  // Checklist filter (Stitch: All, Needs attention, Unreviewed, Completed)
  const [checklistFilter, setChecklistFilter] = useState<
    'all' | 'needs_attention' | 'unreviewed' | 'completed'
  >('all');

  // Requirement create/edit modal state
  const [editingReq, setEditingReq] = useState<Requirement | null>(null);
  const [createDefaultSectionId, setCreateDefaultSectionId] = useState<string | null | undefined>(
    undefined
  );

  const orderedSections = useMemo(
    () => [...sections].sort((a, b) => a.order - b.order),
    [sections]
  );

  const requirementsBySection = useMemo(() => {
    const map = new Map<string, Requirement[]>();
    map.set('unassigned', []);
    for (const sec of orderedSections) {
      map.set(sec.id, []);
    }
    for (const req of requirements) {
      const key = req.sectionId && map.has(req.sectionId) ? req.sectionId : 'unassigned';
      map.get(key)!.push(req);
    }
    return map;
  }, [orderedSections, requirements]);

  const handleCreateSection = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const err = validateSectionName(newSectionName);
    if (err) {
      setError(err);
      return;
    }
    if (sections.some((s) => s.name.toLowerCase() === newSectionName.trim().toLowerCase())) {
      setError('A section with that name already exists.');
      return;
    }
    setSectionSaving(true);
    try {
      await onAddSection({
        name: newSectionName.trim(),
        order: orderedSections.length,
        assigneeId: null,
      });
      setNewSectionName('');
      setAddingSection(false);
    } catch (eObj) {
      setError(eObj instanceof Error ? eObj.message : 'Failed to create section.');
    } finally {
      setSectionSaving(false);
    }
  };

  const handleRenameSubmit = async (sectionId: string) => {
    setError(null);
    const err = validateSectionName(renameValue);
    if (err) {
      setError(err);
      return;
    }
    setBusyId(sectionId);
    try {
      await onUpdateSection(sectionId, { name: renameValue.trim() });
      setRenamingSectionId(null);
    } catch (eObj) {
      setError(eObj instanceof Error ? eObj.message : 'Failed to rename section.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMoveSectionOrder = async (sectionId: string, direction: -1 | 1) => {
    const idx = orderedSections.findIndex((s) => s.id === sectionId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= orderedSections.length) return;

    const nextIds = orderedSections.map((s) => s.id);
    const [moved] = nextIds.splice(idx, 1);
    nextIds.splice(targetIdx, 0, moved);

    setBusyId(sectionId);
    setError(null);
    try {
      await onReorderSections(nextIds);
    } catch (eObj) {
      setError(eObj instanceof Error ? eObj.message : 'Failed to reorder sections.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteSection = async (sectionId: string) => {
    setBusyId(sectionId);
    setError(null);
    try {
      await onDeleteSection(sectionId);
      setConfirmDeleteSectionId(null);
    } catch (eObj) {
      setError(eObj instanceof Error ? eObj.message : 'Failed to delete section.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDropRequirement = async (targetSectionId: string | null) => {
    const reqId = draggingReqId;
    setDraggingReqId(null);
    setDropTargetId(null);
    if (!reqId) return;

    const req = requirements.find((r) => r.id === reqId);
    if (!req || req.sectionId === targetSectionId) return;

    setBusyId(reqId);
    setError(null);
    try {
      await onUpdateRequirement(reqId, { sectionId: targetSectionId });
    } catch (eObj) {
      setError(eObj instanceof Error ? eObj.message : 'Failed to move requirement.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleReviewed = async (req: Requirement) => {
    setBusyId(req.id);
    setError(null);
    try {
      const nextReviewed = !req.reviewed;
      await onUpdateRequirement(req.id, {
        reviewed: nextReviewed,
        completed: nextReviewed ? req.completed : false,
      });
    } catch (eObj) {
      setError(eObj instanceof Error ? eObj.message : 'Failed to update review state.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleCompleted = async (req: Requirement) => {
    if (!req.reviewed) return;
    setBusyId(req.id);
    setError(null);
    try {
      await onUpdateRequirement(req.id, { completed: !req.completed });
    } catch (eObj) {
      setError(eObj instanceof Error ? eObj.message : 'Failed to update completion state.');
    } finally {
      setBusyId(null);
    }
  };

  const needsAttentionCheck = (req: Requirement): boolean =>
    req.category === 'unclear' ||
    req.category === 'missing' ||
    (!req.quoteVerified && (req.origin === 'ai' || Boolean(req.quote)));

  const filterChecklistItem = (req: Requirement): boolean => {
    if (checklistFilter === 'needs_attention') return needsAttentionCheck(req);
    if (checklistFilter === 'unreviewed') return !req.reviewed;
    if (checklistFilter === 'completed') return req.completed;
    return true;
  };

  const reviewedCount = requirements.filter((r) => r.reviewed).length;
  const unreviewedCount = requirements.length - reviewedCount;
  const completedCount = requirements.filter((r) => r.completed).length;
  const needsAttentionCount = requirements.filter(needsAttentionCheck).length;

  const unresolvedQuestions = useMemo(
    () =>
      requirements.filter(
        (r) =>
          r.category === 'unclear' ||
          r.category === 'missing' ||
          Boolean(r.questionForClient && r.questionForClient.trim())
      ),
    [requirements]
  );

  const sourcesById = useMemo(
    () => new Map<string, Source>(sources.map((s) => [s.id, s])),
    [sources]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-background">
      {/* Sections Sub-Header Toolbar (Board | Checklist toggle stays INSIDE Sections step) */}
      <div className="bg-surface border-b border-outline px-8 py-3 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-4">
          {/* Board | Checklist Segmented Toggle */}
          <div className="inline-flex items-center p-1 rounded-md bg-surface-secondary border border-outline">
            <button
              type="button"
              onClick={() => onChangeSubView('board')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-label-md transition-colors cursor-pointer ${
                subView === 'board'
                  ? 'bg-surface text-on-surface shadow-xs font-medium'
                  : 'text-on-surface-secondary hover:text-on-surface'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeSubView('checklist')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-label-md transition-colors cursor-pointer ${
                subView === 'checklist'
                  ? 'bg-surface text-on-surface shadow-xs font-medium'
                  : 'text-on-surface-secondary hover:text-on-surface'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5" />
              <span>Checklist</span>
            </button>
          </div>

          <span className="text-label-md text-secondary-text">
            {reviewedCount}/{requirements.length} reviewed · {completedCount}/{requirements.length}{' '}
            completed
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {addingSection ? (
            <form onSubmit={handleCreateSection} className="flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                value={newSectionName}
                onChange={(e) => setNewSectionName(e.target.value)}
                placeholder="Section name..."
                className="px-2.5 py-1.5 rounded-md bg-surface border border-primary text-body-sm text-on-surface w-44 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sectionSaving}
                className="px-2.5 py-1.5 rounded-md bg-primary text-on-primary text-label-md cursor-pointer disabled:opacity-50"
              >
                {sectionSaving ? '…' : 'Add'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingSection(false);
                  setNewSectionName('');
                }}
                className="p-1.5 rounded-sm text-secondary-text hover:bg-surface-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAddingSection(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface border border-outline-strong text-label-md text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New section</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCreateDefaultSectionId(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface border border-outline-strong text-label-md text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add requirement</span>
          </button>

          <button
            type="button"
            onClick={onGoToDocument}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-primary text-on-primary text-label-md hover:bg-primary/90 transition-colors cursor-pointer"
          >
            <span>Generate document</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="mx-8 mt-4 flex items-center justify-between gap-2 p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm shrink-0">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-error shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-1 rounded-sm hover:bg-error/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ==================== BOARD VIEW ==================== */}
      {subView === 'board' ? (
        <div className="flex-1 overflow-x-auto overflow-y-hidden px-8 py-6">
          <div className="flex items-start gap-5 h-full min-w-max">
            {/* UNASSIGNED COLUMN (STITCH FIX #1: NO "Assign" chip in the Unassigned header!) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDropTargetId('unassigned');
              }}
              onDragLeave={() => {
                if (dropTargetId === 'unassigned') setDropTargetId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                void handleDropRequirement(null);
              }}
              className={`w-[300px] shrink-0 max-h-full flex flex-col rounded-lg border transition-colors ${
                dropTargetId === 'unassigned'
                  ? 'bg-primary-container/40 border-primary'
                  : 'bg-surface-secondary/75 border-outline'
              }`}
            >
              <div className="px-4 py-3.5 border-b border-outline">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-title-md text-on-surface">Unassigned</h3>
                    <span className="px-2 py-0.5 rounded-full bg-surface border border-outline text-label-sm text-secondary-text">
                      {requirementsBySection.get('unassigned')?.length ?? 0}
                    </span>
                  </div>
                </div>
                <p className="text-label-sm text-secondary-text mt-1">
                  Requirements with uncertain responsibility stay here.
                </p>
              </div>

              <div className="p-3 space-y-2.5 overflow-y-auto flex-1">
                {(requirementsBySection.get('unassigned') ?? []).map((req) => (
                  <BoardRequirementCard
                    key={req.id}
                    req={req}
                    members={members}
                    isCompany={isCompany}
                    isDragging={draggingReqId === req.id}
                    isBusy={busyId === req.id}
                    onDragStart={() => setDraggingReqId(req.id)}
                    onDragEnd={() => {
                      setDraggingReqId(null);
                      setDropTargetId(null);
                    }}
                    onEdit={() => setEditingReq(req)}
                  />
                ))}

                <button
                  type="button"
                  onClick={() => setCreateDefaultSectionId(null)}
                  className="w-full py-2 px-3 rounded-md border border-dashed border-outline-strong/80 text-label-md text-secondary-text hover:text-on-surface hover:bg-surface/60 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add requirement</span>
                </button>
              </div>
            </div>

            {/* ORDERED CUSTOM SECTIONS */}
            {orderedSections.map((section, idx) => {
              const items = requirementsBySection.get(section.id) ?? [];
              const isRenaming = renamingSectionId === section.id;
              const isConfirmDelete = confirmDeleteSectionId === section.id;
              const isSectionBusy = busyId === section.id;

              return (
                <div
                  key={section.id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropTargetId(section.id);
                  }}
                  onDragLeave={() => {
                    if (dropTargetId === section.id) setDropTargetId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleDropRequirement(section.id);
                  }}
                  className={`w-[300px] shrink-0 max-h-full flex flex-col rounded-lg border transition-colors ${
                    dropTargetId === section.id
                      ? 'bg-primary-container/40 border-primary'
                      : 'bg-surface border-outline'
                  }`}
                >
                  {/* Section Column Header */}
                  <div className="px-4 py-3 border-b border-outline space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      {isRenaming ? (
                        <div className="flex items-center gap-1 flex-1 min-w-0">
                          <input
                            type="text"
                            autoFocus
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleRenameSubmit(section.id);
                              if (e.key === 'Escape') setRenamingSectionId(null);
                            }}
                            className="flex-1 min-w-0 px-2 py-1 rounded-sm border border-primary bg-surface text-title-md text-on-surface focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={isSectionBusy}
                            onClick={() => void handleRenameSubmit(section.id)}
                            className="p-1 rounded-sm bg-primary text-on-primary cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingSectionId(null)}
                            className="p-1 rounded-sm text-secondary-text hover:bg-surface-secondary cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2 min-w-0">
                            <h3 className="text-title-md text-on-surface truncate">
                              {section.name}
                            </h3>
                            <span className="px-2 py-0.5 rounded-full bg-surface-secondary border border-outline text-label-sm text-secondary-text shrink-0">
                              {items.length}
                            </span>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0 || isSectionBusy}
                              onClick={() => void handleMoveSectionOrder(section.id, -1)}
                              title="Move section left"
                              className="p-1 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface-secondary disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === orderedSections.length - 1 || isSectionBusy}
                              onClick={() => void handleMoveSectionOrder(section.id, 1)}
                              title="Move section right"
                              className="p-1 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface-secondary disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingSectionId(section.id);
                                setRenameValue(section.name);
                              }}
                              title="Rename section"
                              className="p-1 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface-secondary cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSectionId(section.id)}
                              title="Delete section"
                              className="p-1 rounded-sm text-secondary-text hover:text-error hover:bg-error-bg/60 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    {isConfirmDelete && (
                      <div className="flex items-center justify-between gap-2 p-2 rounded-sm bg-error-bg/70 border border-error/25 text-label-sm text-on-error-bg">
                        <span>Delete? Items move to Unassigned.</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={isSectionBusy}
                            onClick={() => void handleDeleteSection(section.id)}
                            className="px-2 py-0.5 rounded-sm bg-error text-on-error cursor-pointer"
                          >
                            {isSectionBusy ? '…' : 'Delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSectionId(null)}
                            className="px-2 py-0.5 rounded-sm bg-surface border border-outline text-on-surface cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Section Assignee — Company workspaces ONLY */}
                    {isCompany && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-label-sm text-secondary-text">Lead:</span>
                        <select
                          value={section.assigneeId ?? ''}
                          onChange={(e) =>
                            void onUpdateSection(section.id, {
                              assigneeId: e.target.value || null,
                            })
                          }
                          className="text-label-sm bg-surface-secondary/70 border border-outline rounded-sm px-2 py-1 text-on-surface focus:outline-none focus:border-primary"
                        >
                          <option value="">Assign</option>
                          {members.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Section Cards */}
                  <div className="p-3 space-y-2.5 overflow-y-auto flex-1">
                    {items.map((req) => (
                      <BoardRequirementCard
                        key={req.id}
                        req={req}
                        members={members}
                        isCompany={isCompany}
                        isDragging={draggingReqId === req.id}
                        isBusy={busyId === req.id}
                        onDragStart={() => setDraggingReqId(req.id)}
                        onDragEnd={() => {
                          setDraggingReqId(null);
                          setDropTargetId(null);
                        }}
                        onEdit={() => setEditingReq(req)}
                      />
                    ))}

                    <button
                      type="button"
                      onClick={() => setCreateDefaultSectionId(section.id)}
                      className="w-full py-2 px-3 rounded-md border border-dashed border-outline-strong/80 text-label-md text-secondary-text hover:text-on-surface hover:bg-surface-secondary/60 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add requirement</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* ==================== CHECKLIST VIEW (Stitch 2-column layout) ==================== */
        <div className="flex-1 overflow-y-auto px-8 py-6">
          <div className="max-w-[1280px] mx-auto space-y-5">
            {/* Checklist Filter Bar */}
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: 'all', label: 'All', count: requirements.length },
                    { id: 'needs_attention', label: 'Needs attention', count: needsAttentionCount },
                    { id: 'unreviewed', label: 'Unreviewed', count: unreviewedCount },
                    { id: 'completed', label: 'Completed', count: completedCount },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setChecklistFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-label-md transition-colors cursor-pointer ${
                      checklistFilter === tab.id
                        ? 'bg-primary-container text-on-primary-container font-medium'
                        : 'bg-surface border border-outline text-on-surface-secondary hover:bg-surface-secondary'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="text-label-sm opacity-80">{tab.count}</span>
                  </button>
                ))}
              </div>

              <span className="text-label-sm text-secondary-text">
                Completed stays disabled until Reviewed is checked.
              </span>
            </div>

            {requirements.length === 0 ? (
              <div className="bg-surface border border-outline rounded-lg p-12 text-center space-y-3">
                <ListChecks className="w-8 h-8 text-secondary-text mx-auto opacity-60" />
                <h3 className="text-title-md text-on-surface">No requirements in checklist yet</h3>
                <p className="text-body-sm text-secondary-text max-w-md mx-auto">
                  Analyze client sources on the Sources step or add a requirement manually to start
                  tracking review and completion.
                </p>
                <button
                  type="button"
                  onClick={() => setCreateDefaultSectionId(null)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-primary text-on-primary text-label-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add requirement</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-12 gap-6 items-start">
                {/* Left 8 Columns: Grouped Section Checklist Tables + Unassigned Dashed Card */}
                <div className="col-span-8 space-y-5">
                  {[
                    ...orderedSections.map((sec, idx) => ({
                      id: sec.id,
                      name: sec.name,
                      section: sec as Section | null,
                      idx,
                    })),
                    {
                      id: 'unassigned',
                      name: 'Unassigned',
                      section: null as Section | null,
                      idx: -1,
                    },
                  ].map((group) => {
                    const allGroupItems = requirementsBySection.get(group.id) ?? [];
                    const visibleItems = allGroupItems.filter(filterChecklistItem);
                    const isUnassigned = group.section === null;
                    const sectionLead =
                      isCompany && group.section
                        ? getMemberById(group.section.assigneeId, members)
                        : null;

                    return (
                      <div
                        key={group.id}
                        className={`bg-surface rounded-lg overflow-hidden ${
                          isUnassigned
                            ? 'border border-dashed border-outline-strong'
                            : 'border border-outline'
                        }`}
                      >
                        {/* Group Header */}
                        <div className="px-5 py-3.5 bg-surface-secondary/45 border-b border-outline flex items-center justify-between gap-4">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <h3 className="text-title-md text-on-surface">{group.name}</h3>
                            <span className="px-2 py-0.5 rounded-full bg-surface border border-outline text-label-sm text-secondary-text">
                              {visibleItems.length}
                            </span>
                            {isUnassigned && (
                              <span className="text-label-sm text-secondary-text">
                                · Role uncertain
                              </span>
                            )}
                            {sectionLead && (
                              <span className="text-label-sm text-secondary-text truncate">
                                · Lead: {sectionLead.name}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {group.section && (
                              <>
                                <button
                                  type="button"
                                  disabled={group.idx === 0 || busyId === group.section.id}
                                  onClick={() =>
                                    void handleMoveSectionOrder(group.section!.id, -1)
                                  }
                                  title="Move section up"
                                  className="p-1 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    group.idx === orderedSections.length - 1 ||
                                    busyId === group.section.id
                                  }
                                  onClick={() =>
                                    void handleMoveSectionOrder(group.section!.id, 1)
                                  }
                                  title="Move section down"
                                  className="p-1 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setCreateDefaultSectionId(group.section ? group.section.id : null)
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-surface border border-outline text-label-sm text-on-surface hover:bg-surface-secondary cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Add</span>
                            </button>
                          </div>
                        </div>

                        {visibleItems.length === 0 ? (
                          <div className="px-5 py-4 text-body-sm text-secondary-text">
                            No matching requirements in {group.name}.
                          </div>
                        ) : (
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-outline text-label-sm text-secondary-text bg-background/45">
                                <th className="py-2.5 pl-4 pr-2 font-medium w-20 text-center">
                                  Reviewed
                                </th>
                                <th className="py-2.5 px-3 font-medium">Requirement</th>
                                <th className="py-2.5 px-3 font-medium w-32">Source</th>
                                <th className="py-2.5 px-2 font-medium w-24 text-center">
                                  Completed
                                </th>
                                <th className="py-2.5 px-3 font-medium w-32">Client confirmed</th>
                                <th className="py-2.5 pl-2 pr-4 font-medium w-16 text-right">
                                  Edit
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-outline">
                              {visibleItems.map((req) => {
                                const isRowBusy = busyId === req.id;
                                const src = req.sourceId ? sourcesById.get(req.sourceId) : null;
                                const sourceLabel =
                                  req.category === 'missing'
                                    ? 'Needs input'
                                    : req.location || src?.name || 'Manual';
                                const assignee = isCompany
                                  ? getMemberById(req.assigneeId, members)
                                  : null;

                                return (
                                  <tr
                                    key={req.id}
                                    className="hover:bg-background/50 transition-colors"
                                  >
                                    {/* Reviewed Checkbox */}
                                    <td className="py-3 pl-4 pr-2 text-center align-top pt-3.5">
                                      <label className="inline-flex items-center justify-center cursor-pointer">
                                        <input
                                          type="checkbox"
                                          disabled={isRowBusy}
                                          checked={req.reviewed}
                                          onChange={() => void handleToggleReviewed(req)}
                                          aria-label={`Mark ${req.title} as reviewed`}
                                          className="w-4 h-4 rounded-xs accent-primary cursor-pointer"
                                        />
                                      </label>
                                    </td>

                                    {/* Requirement Title + Category + Assignee */}
                                    <td className="py-3 px-3 align-top">
                                      <button
                                        type="button"
                                        onClick={() => setEditingReq(req)}
                                        className="text-left group cursor-pointer block w-full"
                                      >
                                        <div
                                          className={`text-title-md leading-snug group-hover:text-primary transition-colors ${
                                            req.completed
                                              ? 'line-through text-secondary-text'
                                              : 'text-on-surface'
                                          }`}
                                        >
                                          {req.title}
                                        </div>
                                      </button>
                                      <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                                        <CategoryBadge category={req.category} />
                                        {req.category !== 'missing' &&
                                          !req.quoteVerified &&
                                          (req.origin === 'ai' || Boolean(req.quote)) && (
                                            <QuoteUnverifiedBadge />
                                          )}
                                        <RequirementCheckBadges
                                          checks={req.checks}
                                          decisionNeeded={req.decisionNeeded}
                                        />
                                        {isCompany && assignee && (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-surface-secondary text-label-sm text-on-surface-secondary">
                                            {assignee.name}
                                          </span>
                                        )}
                                      </div>
                                    </td>

                                    {/* Source */}
                                    <td className="py-3 px-3 align-top pt-3.5">
                                      <span
                                        className={`inline-block text-label-sm px-2 py-0.5 rounded-sm ${
                                          req.category === 'missing'
                                            ? 'bg-missing-bg/70 text-on-missing-bg'
                                            : 'bg-surface-secondary text-on-surface-secondary'
                                        }`}
                                      >
                                        {sourceLabel}
                                      </span>
                                    </td>

                                    {/* Completed Checkbox (Strictly disabled until Reviewed === true) */}
                                    <td className="py-3 px-2 text-center align-top pt-3.5">
                                      <label
                                        className={`inline-flex items-center justify-center ${
                                          req.reviewed ? 'cursor-pointer' : 'cursor-not-allowed'
                                        }`}
                                        title={
                                          !req.reviewed
                                            ? 'Mark as reviewed before completing'
                                            : 'Mark work completed'
                                        }
                                      >
                                        <input
                                          type="checkbox"
                                          disabled={!req.reviewed || isRowBusy}
                                          checked={req.completed}
                                          onChange={() => void handleToggleCompleted(req)}
                                          aria-label={`Mark ${req.title} as completed`}
                                          className="w-4 h-4 rounded-xs accent-confirmed disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                                        />
                                      </label>
                                    </td>

                                    {/* Client confirmed */}
                                    <td className="py-3 px-3 align-top pt-3">
                                      <ClientConfirmationBadge status={req.clientConfirmed} />
                                    </td>

                                    {/* Edit */}
                                    <td className="py-3 pl-2 pr-4 text-right align-top pt-2.5">
                                      <button
                                        type="button"
                                        onClick={() => setEditingReq(req)}
                                        title="Edit requirement"
                                        className="p-1.5 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface-secondary cursor-pointer"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Right 4 Columns: Stitch "Unresolved questions" Panel */}
                <aside className="col-span-4 bg-surface border border-outline rounded-lg overflow-hidden sticky top-0">
                  <div className="px-5 py-3.5 bg-surface-secondary/45 border-b border-outline flex items-center justify-between">
                    <div>
                      <h3 className="text-title-md text-on-surface">Unresolved questions</h3>
                      <p className="text-label-sm text-secondary-text mt-0.5">
                        Items needing client input before agreement
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-surface border border-outline text-label-sm text-secondary-text">
                      {unresolvedQuestions.length}
                    </span>
                  </div>

                  {unresolvedQuestions.length === 0 ? (
                    <div className="p-6 text-center space-y-1.5">
                      <CheckCircle2 className="w-6 h-6 text-confirmed mx-auto" />
                      <p className="text-body-sm text-on-surface-secondary">
                        No open client questions.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-outline max-h-[640px] overflow-y-auto">
                      {unresolvedQuestions.map((req) => (
                        <button
                          key={req.id}
                          type="button"
                          onClick={() => setEditingReq(req)}
                          className="w-full text-left px-5 py-3.5 hover:bg-background/60 transition-colors space-y-1.5 cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-label-lg text-on-surface font-medium truncate">
                              {req.title}
                            </span>
                            <CategoryBadge category={req.category} />
                          </div>
                          <p className="text-body-sm text-on-surface-secondary leading-snug">
                            {req.questionForClient ||
                              req.decisionNeeded ||
                              'Clarification needed from client.'}
                          </p>
                          <div className="text-label-sm text-secondary-text">
                            {req.category === 'missing'
                              ? 'Not mentioned in sources'
                              : req.location || 'Client source'}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </aside>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Requirement Modal */}
      {createDefaultSectionId !== undefined && (
        <RequirementModal
          mode="create"
          defaultSectionId={createDefaultSectionId}
          sections={orderedSections}
          sources={sources}
          members={members}
          workspaceMode={project.workspaceMode}
          onClose={() => setCreateDefaultSectionId(undefined)}
          onSave={async (payload) => {
            await onAddRequirement(payload as CreateRequirementInput);
          }}
        />
      )}

      {/* Edit Requirement Modal */}
      {editingReq && (
        <RequirementModal
          mode="edit"
          initialRequirement={editingReq}
          sections={orderedSections}
          sources={sources}
          members={members}
          workspaceMode={project.workspaceMode}
          onClose={() => setEditingReq(null)}
          onSave={async (payload) => {
            await onUpdateRequirement(editingReq.id, payload as UpdateRequirementInput);
          }}
          onDelete={async (reqId) => {
            await onDeleteRequirement(reqId);
          }}
        />
      )}
    </div>
  );
};

interface BoardRequirementCardProps {
  req: Requirement;
  members: StudioMember[];
  isCompany: boolean;
  isDragging: boolean;
  isBusy: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onEdit: () => void;
}

const BoardRequirementCard: React.FC<BoardRequirementCardProps> = ({
  req,
  members,
  isCompany,
  isDragging,
  isBusy,
  onDragStart,
  onDragEnd,
  onEdit,
}) => {
  const assignee = isCompany ? getMemberById(req.assigneeId, members) : null;

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onEdit}
      className={`bg-surface rounded-md border p-3.5 shadow-2xs transition-all cursor-grab active:cursor-grabbing ${
        isDragging
          ? 'opacity-50 border-primary'
          : 'border-outline hover:border-outline-strong'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <CategoryBadge category={req.category} />
          {req.category !== 'missing' &&
            !req.quoteVerified &&
            (req.origin === 'ai' || Boolean(req.quote)) && <QuoteUnverifiedBadge />}
          <RequirementCheckBadges
            checks={req.checks}
            decisionNeeded={req.decisionNeeded}
          />
        </div>
        <div className="flex items-center gap-1 text-secondary-text shrink-0">
          {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />}
          <GripVertical className="w-3.5 h-3.5 opacity-60" />
        </div>
      </div>

      <h4
        className={`text-title-md mt-2.5 leading-snug ${
          req.completed ? 'line-through text-secondary-text' : 'text-on-surface'
        }`}
      >
        {req.title}
      </h4>

      {req.location && req.category !== 'missing' && (
        <p className="text-label-sm text-secondary-text mt-1">{req.location}</p>
      )}

      <div className="mt-3 pt-2.5 border-t border-outline flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-label-sm">
          <span
            className={`inline-flex items-center gap-1 ${
              req.reviewed ? 'text-on-confirmed-bg' : 'text-secondary-text'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{req.reviewed ? 'Reviewed' : 'Needs review'}</span>
          </span>
        </div>

        {isCompany && assignee && (
          <span
            title={assignee.name}
            style={{ backgroundColor: assignee.avatarBg, color: assignee.avatarText }}
            className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-semibold shrink-0"
          >
            {assignee.initials}
          </span>
        )}
      </div>
    </div>
  );
};
