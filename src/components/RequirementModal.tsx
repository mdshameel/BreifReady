import React, { useState } from 'react';
import { AlertCircle, Loader2, Trash2, X } from 'lucide-react';
import {
  type CreateRequirementInput,
  type Requirement,
  type RequirementCategory,
  type Section,
  type Source,
  type StudioMember,
  type UpdateRequirementInput,
  type WorkspaceMode,
} from '../lib/types';
import { validateRequirementInput } from '../lib/validation';
import { ClientConfirmationBadge, RequirementCheckBadges } from './StatusBadges';

interface RequirementModalProps {
  mode: 'create' | 'edit';
  initialRequirement?: Requirement;
  defaultSectionId?: string | null;
  sections: Section[];
  sources: Source[];
  members?: StudioMember[];
  workspaceMode: WorkspaceMode;
  onClose: () => void;
  onSave: (payload: CreateRequirementInput | UpdateRequirementInput) => Promise<void>;
  onDelete?: (requirementId: string) => Promise<void>;
}

export const RequirementModal: React.FC<RequirementModalProps> = ({
  mode,
  initialRequirement,
  defaultSectionId = null,
  sections,
  sources,
  members = [],
  workspaceMode,
  onClose,
  onSave,
  onDelete,
}) => {
  const [title, setTitle] = useState(initialRequirement?.title ?? '');
  const [description, setDescription] = useState(initialRequirement?.description ?? '');
  const [category, setCategory] = useState<RequirementCategory>(
    initialRequirement?.category ?? 'confirmed'
  );
  const [sourceId, setSourceId] = useState<string>(initialRequirement?.sourceId ?? '');
  const [location, setLocation] = useState<string>(initialRequirement?.location ?? '');
  const [quote, setQuote] = useState<string>(initialRequirement?.quote ?? '');
  const [quoteVerified, setQuoteVerified] = useState<boolean>(
    initialRequirement?.quoteVerified ?? false
  );
  const [decisionNeeded, setDecisionNeeded] = useState<string>(
    initialRequirement?.decisionNeeded ?? ''
  );
  const [questionForClient, setQuestionForClient] = useState<string>(
    initialRequirement?.questionForClient ?? ''
  );
  const [sectionId, setSectionId] = useState<string>(
    initialRequirement ? initialRequirement.sectionId ?? '' : defaultSectionId ?? ''
  );
  const [assigneeId, setAssigneeId] = useState<string>(initialRequirement?.assigneeId ?? '');
  const [reviewed, setReviewed] = useState<boolean>(
    initialRequirement?.reviewed ?? (mode === 'create')
  );
  const [completed, setCompleted] = useState<boolean>(initialRequirement?.completed ?? false);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleReviewedChange = (nextReviewed: boolean) => {
    setReviewed(nextReviewed);
    if (!nextReviewed) {
      setCompleted(false);
    }
  };

  const handleCategoryChange = (nextCategory: RequirementCategory) => {
    setCategory(nextCategory);
    if (nextCategory === 'missing') {
      setSourceId('');
      setLocation('');
      setQuote('');
      setQuoteVerified(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const basePayload = {
      title: title.trim(),
      description: description.trim(),
      category,
      sourceId: category === 'missing' ? null : sourceId || null,
      location: category === 'missing' ? null : location.trim() || null,
      quote: category === 'missing' ? null : quote.trim() || null,
      quoteVerified: category === 'missing' ? false : quoteVerified,
      decisionNeeded: decisionNeeded.trim() || null,
      questionForClient: questionForClient.trim() || null,
      sectionId: sectionId || null,
      assigneeId: workspaceMode === 'company' ? assigneeId || null : null,
      reviewed,
      completed: reviewed ? completed : false,
    };

    const fullPayload: CreateRequirementInput | UpdateRequirementInput =
      mode === 'create'
        ? ({
            ...basePayload,
            origin: 'manual',
            clientConfirmed: 'not_sent',
          } satisfies CreateRequirementInput)
        : basePayload;

    const validationError = validateRequirementInput(fullPayload);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    try {
      await onSave(fullPayload);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save requirement.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!initialRequirement || !onDelete) return;
    setDeleting(true);
    setError(null);
    try {
      await onDelete(initialRequirement.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete requirement.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 glass-backdrop flex items-center justify-center p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="req-modal-title"
    >
      <div className="glass-dialog border border-outline rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-outline flex items-center justify-between">
          <div>
            <h2 id="req-modal-title" className="text-title-lg text-on-surface">
              {mode === 'create' ? 'Add Requirement' : 'Edit Requirement'}
            </h2>
            <p className="text-body-sm text-secondary-text">
              Extraction category, review state, completion, and client confirmation are tracked separately.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form
          id="requirement-modal-form"
          onSubmit={handleSubmit}
          className="overflow-y-auto px-6 py-5 space-y-5 flex-1"
        >
          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm">
              <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {mode === 'edit' &&
            initialRequirement &&
            (initialRequirement.checks?.explicit === 'fail' ||
              initialRequirement.checks?.explicit === 'weak' ||
              initialRequirement.checks?.vague === true) && (
              <div className="flex items-center gap-2 flex-wrap px-3.5 py-2.5 rounded-md bg-surface-secondary/60 border border-outline">
                <span className="text-label-sm text-secondary-text">Automated checks:</span>
                <RequirementCheckBadges
                  checks={initialRequirement.checks}
                  decisionNeeded={initialRequirement.decisionNeeded}
                />
              </div>
            )}

          {/* Title */}
          <div>
            <label className="block text-label-lg text-on-surface mb-1.5">
              Title <span className="text-error">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Product catalog with categories"
              className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
              required
            />
          </div>

          {/* Description */}
          <div>
            <label className="block text-label-lg text-on-surface mb-1.5">Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Clear summary of what is required or what needs clarification..."
              className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary resize-none"
            />
          </div>

          {/* Category + Section + Assignee */}
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-label-lg text-on-surface mb-1.5">
                Extraction category
              </label>
              <select
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value as RequirementCategory)}
                className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary"
              >
                <option value="confirmed">Confirmed (in source)</option>
                <option value="unclear">Unclear (needs decision)</option>
                <option value="missing">Missing (no source)</option>
              </select>
              <p className="text-label-sm text-secondary-text mt-1">
                Confirmed never implies client approval.
              </p>
            </div>

            <div>
              <label className="block text-label-lg text-on-surface mb-1.5">Section</label>
              <select
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary"
              >
                <option value="">Unassigned</option>
                {sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.name}
                  </option>
                ))}
              </select>
              <p className="text-label-sm text-secondary-text mt-1">
                Keep uncertain ownership Unassigned.
              </p>
            </div>

            {workspaceMode === 'company' ? (
              <div>
                <label className="block text-label-lg text-on-surface mb-1.5">Assignee</label>
                <select
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary"
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.role})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-label-lg text-on-surface mb-1.5">
                  Client confirmation
                </label>
                <div className="pt-1.5">
                  <ClientConfirmationBadge status="not_sent" />
                </div>
              </div>
            )}
          </div>

          {/* Source Evidence (hidden for Missing items since Missing items have no quote) */}
          {category !== 'missing' ? (
            <div className="p-4 rounded-md bg-surface-secondary/60 border border-outline space-y-3">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-label-md text-on-surface mb-1">Source</label>
                  <select
                    value={sourceId}
                    onChange={(e) => setSourceId(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option value="">None (manual entry)</option>
                    {sources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-label-md text-on-surface mb-1">
                    Source location
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g., PDF · p.1 or WhatsApp · 10:14"
                    className="w-full px-3 py-1.5 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
              </div>
              <div>
                <label className="block text-label-md text-on-surface mb-1">Source quote</label>
                <textarea
                  rows={2}
                  value={quote}
                  onChange={(e) => setQuote(e.target.value)}
                  placeholder="Exact verbatim excerpt from the source..."
                  className="w-full px-3 py-1.5 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary resize-none"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-label-md text-on-surface-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={quoteVerified}
                  onChange={(e) => setQuoteVerified(e.target.checked)}
                  className="rounded-xs border-outline-strong accent-primary"
                />
                Quote verified against original source text
              </label>
            </div>
          ) : (
            <div className="px-4 py-3 rounded-md bg-missing-bg/60 border border-missing/20 text-body-sm text-on-missing-bg">
              Missing items represent gaps not stated in client sources and do not carry a source quote.
            </div>
          )}

          {/* Decision Needed & Question for Client */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-label-lg text-on-surface mb-1.5">Decision needed</label>
              <textarea
                rows={2}
                value={decisionNeeded}
                onChange={(e) => setDecisionNeeded(e.target.value)}
                placeholder="What internal or client decision resolves this item?"
                className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary resize-none"
              />
            </div>
            <div>
              <label className="block text-label-lg text-on-surface mb-1.5">
                Question for client
              </label>
              <textarea
                rows={2}
                value={questionForClient}
                onChange={(e) => setQuestionForClient(e.target.value)}
                placeholder="Direct question to include in the specification brief..."
                className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary resize-none"
              />
            </div>
          </div>

          {/* Separate Review / Completion / Client Confirmation States */}
          <div className="p-4 rounded-md bg-surface border border-outline flex items-center justify-between gap-4">
            <div className="flex items-center gap-6">
              <label className="inline-flex items-center gap-2 text-label-lg text-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(e) => handleReviewedChange(e.target.checked)}
                  className="w-4 h-4 rounded-xs accent-primary"
                />
                <span>Reviewed by human</span>
              </label>

              <label
                className={`inline-flex items-center gap-2 text-label-lg ${
                  reviewed ? 'text-on-surface cursor-pointer' : 'text-secondary-text cursor-not-allowed'
                }`}
                title={!reviewed ? 'Mark as reviewed before completing' : undefined}
              >
                <input
                  type="checkbox"
                  checked={completed}
                  disabled={!reviewed}
                  onChange={(e) => setCompleted(e.target.checked)}
                  className="w-4 h-4 rounded-xs accent-primary disabled:opacity-40"
                />
                <span>Work completed</span>
              </label>
            </div>

            {workspaceMode === 'company' && (
              <div className="flex items-center gap-2">
                <span className="text-label-sm text-secondary-text">Client:</span>
                <ClientConfirmationBadge status="not_sent" />
              </div>
            )}
          </div>
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-outline bg-surface-secondary/40 flex items-center justify-between">
          <div>
            {mode === 'edit' && initialRequirement && onDelete && (
              <button
                type="button"
                disabled={deleting || saving}
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-label-lg text-error hover:bg-error-bg transition-colors cursor-pointer disabled:opacity-50"
              >
                {deleting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                <span>Delete</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-md border border-outline-strong bg-surface text-label-lg text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="requirement-modal-form"
              disabled={saving || deleting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-on-primary text-label-lg hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{mode === 'create' ? 'Add requirement' : 'Save changes'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
