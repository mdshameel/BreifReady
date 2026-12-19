import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  HelpCircle,
  Info,
  Loader2,
  Pencil,
  Plus,
  Quote,
} from 'lucide-react';
import { RequirementModal } from '../components/RequirementModal';
import {
  AUTOMATED_NOT_STATED_TEXT,
  CategoryBadge,
  ClientConfirmationBadge,
  ExtraChecksLabel,
  GeminiSuggestionLabel,
  QuoteUnverifiedBadge,
  RequirementCheckBadges,
} from '../components/StatusBadges';
import type {
  ChecksRunStatus,
  CreateRequirementInput,
  Project,
  Requirement,
  RequirementCategory,
  Section,
  Source,
  StudioMember,
  UpdateRequirementInput,
} from '../lib/types';

interface AnalysisPageProps {
  project: Project;
  sources: Source[];
  sections: Section[];
  requirements: Requirement[];
  members?: StudioMember[];
  checksStatus?: ChecksRunStatus;
  onAddRequirement: (input: CreateRequirementInput) => Promise<void>;
  onUpdateRequirement: (requirementId: string, patch: UpdateRequirementInput) => Promise<void>;
  onDeleteRequirement: (requirementId: string) => Promise<void>;
  onGoToSections: () => void;
}

const CATEGORY_GROUPS: {
  id: RequirementCategory;
  label: string;
  description: string;
}[] = [
  {
    id: 'confirmed',
    label: 'Confirmed',
    description: 'Explicitly stated in client sources. Does not imply client approval.',
  },
  {
    id: 'unclear',
    label: 'Unclear',
    description: 'Mentioned in sources, but vague or awaiting a concrete decision.',
  },
  {
    id: 'missing',
    label: 'Missing',
    description: 'Important project areas not addressed in any provided source (no quote).',
  },
];

function findNormalizedQuoteRange(
  text: string,
  quote: string
): { start: number; end: number } | null {
  const exactIdx = text.toLowerCase().indexOf(quote.trim().toLowerCase());
  if (exactIdx !== -1) {
    return { start: exactIdx, end: exactIdx + quote.trim().length };
  }

  // Fallback: match ignoring quote/dash/whitespace variations while mapping back to original indices
  const normalizeChar = (ch: string) =>
    ch
      .toLowerCase()
      .replace(/[\u2018\u2019\u201A\u201B\u2032\u0060]/g, "'")
      .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
      .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, '-')
      .replace(/\u00A0/g, ' ');

  const normChars: string[] = [];
  const origIndices: number[] = [];
  let prevSpace = true;

  for (let i = 0; i < text.length; i += 1) {
    const c = normalizeChar(text[i]);
    if (/\s/.test(c)) {
      if (!prevSpace) {
        normChars.push(' ');
        origIndices.push(i);
        prevSpace = true;
      }
    } else {
      normChars.push(c);
      origIndices.push(i);
      prevSpace = false;
    }
  }

  const normText = normChars.join('').trimEnd();
  const normNeedle = quote
    .toLowerCase()
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u0060]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normNeedle) return null;
  const matchIdx = normText.indexOf(normNeedle);
  if (matchIdx === -1) return null;

  const start = origIndices[matchIdx];
  const endCharIdx = origIndices[matchIdx + normNeedle.length - 1];
  return start !== undefined && endCharIdx !== undefined
    ? { start, end: endCharIdx + 1 }
    : null;
}

function renderHighlightedSource(
  text: string,
  quote: string | null,
  markRef: React.RefObject<HTMLElement | null>
): React.ReactNode {
  if (!quote || !quote.trim()) {
    return text;
  }
  const range = findNormalizedQuoteRange(text, quote);
  if (!range) {
    return text;
  }
  const before = text.slice(0, range.start);
  const match = text.slice(range.start, range.end);
  const after = text.slice(range.end);

  return (
    <>
      {before}
      <mark
        ref={markRef}
        className="bg-unclear-bg text-on-surface border-b-2 border-unclear px-0.5 py-0.5 rounded-xs font-medium"
      >
        {match}
      </mark>
      {after}
    </>
  );
}

export const AnalysisPage: React.FC<AnalysisPageProps> = ({
  project,
  sources,
  sections,
  requirements,
  members = [],
  checksStatus,
  onAddRequirement,
  onUpdateRequirement,
  onDeleteRequirement,
  onGoToSections,
}) => {
  const [selectedReqId, setSelectedReqId] = useState<string | null>(
    requirements[0]?.id ?? null
  );
  const [activeSourceId, setActiveSourceId] = useState<string | null>(
    requirements[0]?.sourceId ?? sources[0]?.id ?? null
  );
  const [categoryFilter, setCategoryFilter] = useState<RequirementCategory | 'all'>('all');
  const [busyReqId, setBusyReqId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingReq, setEditingReq] = useState<Requirement | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const highlightMarkRef = useRef<HTMLElement | null>(null);

  const selectedRequirement = useMemo(
    () => requirements.find((r) => r.id === selectedReqId) ?? null,
    [requirements, selectedReqId]
  );

  // Reset selection when switching projects or when current selection no longer exists
  useEffect(() => {
    if (requirements.length === 0) {
      setSelectedReqId(null);
      setActiveSourceId(sources[0]?.id ?? null);
      return;
    }
    if (!selectedReqId || !requirements.some((r) => r.id === selectedReqId)) {
      const first = requirements[0];
      setSelectedReqId(first.id);
      setActiveSourceId(first.sourceId ?? sources[0]?.id ?? null);
    }
  }, [project.id, requirements, sources, selectedReqId]);

  // Sync left source viewer whenever a requirement with a source is selected
  useEffect(() => {
    if (selectedRequirement?.sourceId) {
      setActiveSourceId(selectedRequirement.sourceId);
    }
  }, [selectedRequirement?.id, selectedRequirement?.sourceId]);

  // Smoothly scroll highlighted quote into view
  useEffect(() => {
    if (selectedRequirement?.quote && highlightMarkRef.current) {
      highlightMarkRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [selectedRequirement?.id, activeSourceId]);

  const activeSource = useMemo(
    () => sources.find((s) => s.id === activeSourceId) ?? sources[0] ?? null,
    [sources, activeSourceId]
  );

  const activeQuoteToHighlight =
    selectedRequirement &&
    selectedRequirement.category !== 'missing' &&
    selectedRequirement.sourceId &&
    activeSource &&
    selectedRequirement.sourceId === activeSource.id
      ? selectedRequirement.quote
      : null;

  const groupedRequirements = useMemo(() => {
    const groups: Record<RequirementCategory, Requirement[]> = {
      confirmed: [],
      unclear: [],
      missing: [],
    };
    for (const req of requirements) {
      groups[req.category].push(req);
    }
    return groups;
  }, [requirements]);

  const reviewedCount = requirements.filter((r) => r.reviewed).length;

  const handleToggleReviewed = async (req: Requirement, e: React.MouseEvent) => {
    e.stopPropagation();
    setBusyReqId(req.id);
    setError(null);
    try {
      const nextReviewed = !req.reviewed;
      await onUpdateRequirement(req.id, {
        reviewed: nextReviewed,
        completed: nextReviewed ? req.completed : false,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update review state.');
    } finally {
      setBusyReqId(null);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Sub-header Notice & Filter Toolbar */}
      <div className="bg-surface border-b border-outline px-8 py-3 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-3 py-1.5 rounded-md text-label-md transition-colors cursor-pointer ${
              categoryFilter === 'all'
                ? 'bg-primary-container text-on-primary-container font-medium'
                : 'text-on-surface-secondary hover:bg-surface-secondary'
            }`}
          >
            All ({requirements.length})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('confirmed')}
            className={`px-3 py-1.5 rounded-md text-label-md transition-colors cursor-pointer ${
              categoryFilter === 'confirmed'
                ? 'bg-confirmed-bg text-on-confirmed-bg font-medium'
                : 'text-on-surface-secondary hover:bg-surface-secondary'
            }`}
          >
            Confirmed ({groupedRequirements.confirmed.length})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('unclear')}
            className={`px-3 py-1.5 rounded-md text-label-md transition-colors cursor-pointer ${
              categoryFilter === 'unclear'
                ? 'bg-unclear-bg text-on-unclear-bg font-medium'
                : 'text-on-surface-secondary hover:bg-surface-secondary'
            }`}
          >
            Unclear ({groupedRequirements.unclear.length})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('missing')}
            className={`px-3 py-1.5 rounded-md text-label-md transition-colors cursor-pointer ${
              categoryFilter === 'missing'
                ? 'bg-missing-bg text-on-missing-bg font-medium'
                : 'text-on-surface-secondary hover:bg-surface-secondary'
            }`}
          >
            Missing ({groupedRequirements.missing.length})
          </button>
        </div>

        <div className="flex items-center gap-4">
          <ExtraChecksLabel checksStatus={checksStatus} />
          <span className="text-label-md text-secondary-text">
            {reviewedCount} of {requirements.length} reviewed
          </span>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface border border-outline-strong text-label-md text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add requirement</span>
          </button>
          <button
            type="button"
            onClick={onGoToSections}
            className="px-3.5 py-1.5 rounded-md bg-primary text-on-primary text-label-md hover:bg-primary/90 transition-colors cursor-pointer"
          >
            Continue to Sections
          </button>
        </div>
      </div>

      {error && (
        <div className="mx-8 mt-4 flex items-center gap-2 p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm shrink-0">
          <AlertCircle className="w-4 h-4 text-error shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Split Panel: Left Source Viewer | Right Grouped Requirements */}
      <div className="flex-1 min-h-0 grid grid-cols-12 overflow-hidden">
        {/* LEFT PANEL: Source Viewer (5 cols) */}
        <section className="col-span-5 border-r border-outline bg-surface flex flex-col min-h-0">
          {/* Source Tabs */}
          <div className="px-5 pt-4 pb-3 border-b border-outline bg-surface-secondary/40 shrink-0">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-title-md text-on-surface">Source viewer</h2>
              <span className="text-label-sm text-secondary-text">
                {sources.length} {sources.length === 1 ? 'source' : 'sources'}
              </span>
            </div>

            {sources.length > 0 ? (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {sources.map((src) => {
                  const isActive = activeSource?.id === src.id;
                  return (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => setActiveSourceId(src.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-label-md whitespace-nowrap transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-surface text-on-surface border border-outline-strong shadow-xs font-medium'
                          : 'text-on-surface-secondary hover:bg-surface/60 border border-transparent'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span className="max-w-[165px] truncate">{src.name}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-body-sm text-secondary-text">No sources added yet.</p>
            )}
          </div>

          {/* Active Requirement Evidence Bar */}
          {selectedRequirement && (
            <div className="px-5 py-3 border-b border-outline bg-background/70 shrink-0">
              {selectedRequirement.category === 'missing' ? (
                <div className="flex items-start gap-2 text-body-sm text-on-missing-bg">
                  <Info className="w-4 h-4 text-missing shrink-0 mt-0.5" />
                  <span>
                    <strong>Missing item:</strong> No source quote exists because none of the
                    provided client inputs address this requirement yet.
                  </span>
                </div>
              ) : activeQuoteToHighlight ? (
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2 min-w-0">
                    <Quote className="w-4 h-4 text-unclear shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-label-md text-on-surface">
                        Highlighted quote · {selectedRequirement.location ?? 'Source excerpt'}
                      </div>
                      <p className="text-label-sm text-secondary-text truncate">
                        “{selectedRequirement.quote}”
                      </p>
                    </div>
                  </div>
                  <span className="text-label-sm px-2 py-0.5 rounded-full bg-surface border border-outline text-on-surface-secondary shrink-0">
                    {selectedRequirement.quoteVerified ? 'Quote verified' : 'Unverified quote'}
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-label-md text-secondary-text">
                  <Info className="w-4 h-4 shrink-0" />
                  <span>
                    {selectedRequirement.sourceId
                      ? 'Switch to the linked source tab to view the highlighted excerpt.'
                      : 'This requirement was added without a linked source quote.'}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Source Text Body */}
          <div className="flex-1 overflow-y-auto p-6">
            {activeSource ? (
              <div>
                <div className="mb-4 pb-3 border-b border-outline">
                  <h3 className="text-title-lg text-on-surface">{activeSource.name}</h3>
                  <div className="text-label-sm text-secondary-text mt-1 flex items-center gap-2">
                    <span className="capitalize">{activeSource.type}</span>
                    {activeSource.meta.channel && <span>· {activeSource.meta.channel}</span>}
                    {activeSource.meta.pages && <span>· {activeSource.meta.pages}</span>}
                    {activeSource.meta.duration && <span>· {activeSource.meta.duration}</span>}
                  </div>
                </div>
                <div className="text-body-md text-on-surface whitespace-pre-wrap leading-7">
                  {activeSource.text
                    ? renderHighlightedSource(
                        activeSource.text,
                        activeQuoteToHighlight,
                        highlightMarkRef
                      )
                    : 'No extracted text available for this source.'}
                </div>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-center p-8">
                <p className="text-body-sm text-secondary-text max-w-xs">
                  Add sources in Step 1 to inspect original client messages, briefs, and transcripts
                  side by side with extracted requirements.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT PANEL: Grouped Requirements (7 cols) */}
        <section className="col-span-7 bg-background overflow-y-auto p-6 space-y-6">
          {/* Semantic honesty banner */}
          <div className="px-4 py-3 rounded-md bg-surface border border-outline flex items-center justify-between gap-4">
            <p className="text-body-sm text-on-surface-secondary">
              <strong className="text-on-surface font-medium">Review before sending:</strong>{' '}
              “Confirmed” means explicitly stated in a source — it never implies client approval.
            </p>
            <ClientConfirmationBadge status="not_sent" />
          </div>

          {requirements.length === 0 ? (
            <div className="bg-surface border border-outline rounded-lg p-12 text-center">
              <h3 className="text-title-lg text-on-surface">No requirements extracted yet</h3>
              <p className="text-body-sm text-on-surface-secondary mt-1 max-w-md mx-auto">
                Add requirements manually here, or return to the Dashboard and load the Meridian
                Online Store sample project to inspect a complete analyzed set.
              </p>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary text-on-primary text-label-lg hover:bg-primary/90 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add requirement</span>
              </button>
            </div>
          ) : (
            CATEGORY_GROUPS.filter(
              (group) => categoryFilter === 'all' || categoryFilter === group.id
            ).map((group) => {
              const items = groupedRequirements[group.id];
              return (
                <div key={group.id} className="space-y-3">
                  <div className="flex items-baseline justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-title-lg text-on-surface">
                        {group.label} ({items.length})
                      </h2>
                    </div>
                    <span className="text-label-sm text-secondary-text">{group.description}</span>
                  </div>

                  {items.length === 0 ? (
                    <div className="bg-surface/70 border border-dashed border-outline-strong rounded-md px-4 py-5 text-body-sm text-secondary-text">
                      No {group.label.toLowerCase()} requirements.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {items.map((req) => {
                        const isSelected = req.id === selectedReqId;
                        const isBusy = busyReqId === req.id;
                        const sectionName =
                          sections.find((s) => s.id === req.sectionId)?.name ?? 'Unassigned';

                        return (
                          <div
                            key={req.id}
                            onClick={() => setSelectedReqId(req.id)}
                            className={`bg-surface rounded-lg p-4 border transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-primary ring-2 ring-primary/15'
                                : 'border-outline hover:border-outline-strong'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-2 flex-wrap">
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
                                {req.category !== 'missing' && req.location ? (
                                  <span className="px-2 py-0.5 rounded-sm bg-surface-secondary text-on-surface-secondary text-label-sm">
                                    {req.location}
                                  </span>
                                ) : req.category === 'missing' ? (
                                  <span className="px-2 py-0.5 rounded-sm bg-missing-bg/60 text-on-missing-bg text-label-sm">
                                    No source quote
                                  </span>
                                ) : null}
                                <span
                                  title={
                                    !req.sectionId && req.checks?.placement === 'uncertain'
                                      ? 'Automated section sorting was uncertain — left Unassigned for human review.'
                                      : undefined
                                  }
                                  className="px-2 py-0.5 rounded-sm bg-surface-secondary/70 border border-outline text-secondary-text text-label-sm"
                                >
                                  {sectionName}
                                </span>
                                {req.origin === 'manual' && (
                                  <span className="text-label-sm text-secondary-text">
                                    Manual
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={(e) => handleToggleReviewed(req, e)}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-label-sm border transition-colors cursor-pointer ${
                                    req.reviewed
                                      ? 'bg-confirmed-bg/70 border-confirmed/30 text-on-confirmed-bg'
                                      : 'bg-surface border-outline-strong text-on-surface-secondary hover:bg-surface-secondary'
                                  }`}
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                  )}
                                  <span>{req.reviewed ? 'Reviewed' : 'Mark reviewed'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingReq(req);
                                  }}
                                  title="Edit requirement"
                                  className="p-1.5 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <h3 className="text-title-md text-on-surface mt-2.5">{req.title}</h3>
                            {req.description && (
                              <p className="text-body-sm text-on-surface-secondary mt-1">
                                {req.description}
                              </p>
                            )}

                            {/* Quote excerpt (never shown on Missing items) */}
                            {req.category !== 'missing' && req.quote && (
                              <blockquote className="mt-3 pl-3 border-l-2 border-outline-strong text-body-sm text-on-surface-secondary italic">
                                “{req.quote}”
                              </blockquote>
                            )}

                            {/* Decision needed / Gemini suggestion (explicitly labelled as suggestion) */}
                            {req.decisionNeeded && (
                              <div className="mt-3">
                                {req.decisionNeeded !== AUTOMATED_NOT_STATED_TEXT &&
                                (req.origin === 'ai' ||
                                  /^gemini suggestion:/i.test(req.decisionNeeded)) ? (
                                  <GeminiSuggestionLabel text={req.decisionNeeded} />
                                ) : (
                                  <div className="rounded-md bg-surface-secondary/70 border border-outline px-3 py-2 text-body-sm text-on-surface-secondary">
                                    <span className="font-medium text-on-surface">
                                      Decision needed:
                                    </span>{' '}
                                    {req.decisionNeeded}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Question for client */}
                            {req.questionForClient && (
                              <div className="mt-2.5 flex items-start gap-2 rounded-md bg-unclear-bg/60 border border-unclear/20 px-3 py-2">
                                <HelpCircle className="w-3.5 h-3.5 text-unclear shrink-0 mt-0.5" />
                                <p className="text-body-sm text-on-unclear-bg">
                                  <span className="font-medium">Question for client:</span>{' '}
                                  {req.questionForClient}
                                </p>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </section>
      </div>

      {/* Create Requirement Modal */}
      {createOpen && (
        <RequirementModal
          mode="create"
          sections={sections}
          sources={sources}
          members={members}
          workspaceMode={project.workspaceMode}
          onClose={() => setCreateOpen(false)}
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
          sections={sections}
          sources={sources}
          members={members}
          workspaceMode={project.workspaceMode}
          onClose={() => setEditingReq(null)}
          onSave={async (payload) => {
            await onUpdateRequirement(editingReq.id, payload as UpdateRequirementInput);
          }}
          onDelete={async (reqId) => {
            await onDeleteRequirement(reqId);
            if (selectedReqId === reqId) setSelectedReqId(null);
          }}
        />
      )}
    </div>
  );
};
