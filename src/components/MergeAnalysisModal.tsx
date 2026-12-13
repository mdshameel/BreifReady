import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, GitMerge, Loader2, ShieldCheck, X } from 'lucide-react';
import type { AnalysisMergePlan } from '../lib/mergeAnalysis';

interface MergeAnalysisModalProps {
  plan: AnalysisMergePlan;
  onApplyMerge: (strategy: 'safe_merge' | 'append_only') => Promise<void>;
  onCancel: () => void;
}

export const MergeAnalysisModal: React.FC<MergeAnalysisModalProps> = ({
  plan,
  onApplyMerge,
  onCancel,
}) => {
  const [applying, setApplying] = useState<'safe_merge' | 'append_only' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleChoose = async (strategy: 'safe_merge' | 'append_only') => {
    setApplying(strategy);
    setError(null);
    try {
      await onApplyMerge(strategy);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save merged requirements.');
      setApplying(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 glass-backdrop flex items-center justify-center p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="merge-modal-title"
    >
      <div className="glass-dialog border border-outline rounded-lg shadow-xl w-full max-w-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-outline flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <GitMerge className="w-5 h-5 text-primary" />
            <div>
              <h2 id="merge-modal-title" className="text-title-lg text-on-surface">
                Review re-analysis merge
              </h2>
              <p className="text-body-sm text-secondary-text">
                Manual, reviewed, and edited requirements are always preserved.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={applying !== null}
            onClick={onCancel}
            className="p-1.5 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface-secondary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm">
              {error}
            </div>
          )}

          {/* Diff Summary Grid */}
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3.5 rounded-md bg-confirmed-bg/60 border border-confirmed/25">
              <div className="flex items-center gap-1.5 text-label-sm text-on-confirmed-bg">
                <ShieldCheck className="w-3.5 h-3.5 text-confirmed" />
                <span>Preserved</span>
              </div>
              <div className="text-headline-md text-on-surface mt-1">
                {plan.preserved.length}
              </div>
              <p className="text-label-sm text-on-surface-secondary mt-0.5">
                Manual, reviewed, or edited
              </p>
            </div>

            <div className="p-3.5 rounded-md bg-primary-container/60 border border-primary/20">
              <div className="flex items-center gap-1.5 text-label-sm text-on-primary-container">
                <CheckCircle2 className="w-3.5 h-3.5 text-primary" />
                <span>New AI items</span>
              </div>
              <div className="text-headline-md text-on-surface mt-1">
                {plan.incomingNew.length}
              </div>
              <p className="text-label-sm text-on-surface-secondary mt-0.5">
                Added as unreviewed AI
              </p>
            </div>

            <div className="p-3.5 rounded-md bg-surface-secondary border border-outline">
              <div className="text-label-sm text-secondary-text">Unreviewed AI drafts</div>
              <div className="text-headline-md text-on-surface mt-1">
                {plan.replaceableAi.length}
              </div>
              <p className="text-label-sm text-on-surface-secondary mt-0.5">
                Replaced in Safe Merge
              </p>
            </div>
          </div>

          {plan.summary.downgradedCount > 0 && (
            <div className="flex items-start gap-2.5 p-3 rounded-md bg-unclear-bg/70 border border-unclear/25 text-body-sm text-on-unclear-bg">
              <AlertTriangle className="w-4 h-4 text-unclear shrink-0 mt-0.5" />
              <span>
                Server quote verification downgraded{' '}
                <strong>{plan.summary.downgradedCount}</strong> item
                {plan.summary.downgradedCount === 1 ? '' : 's'} from Confirmed to Unclear because
                the quote did not match the cited source verbatim.
              </span>
            </div>
          )}

          {plan.skippedDuplicates > 0 && (
            <p className="text-label-sm text-secondary-text">
              {plan.skippedDuplicates} extracted item
              {plan.skippedDuplicates === 1 ? '' : 's'} matched existing preserved requirements and
              will not be duplicated.
            </p>
          )}

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={applying !== null}
              onClick={() => void handleChoose('safe_merge')}
              className="w-full p-3.5 rounded-md bg-primary text-on-primary text-left hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-between gap-3"
            >
              <div>
                <div className="text-title-md">Safe merge (recommended)</div>
                <div className="text-label-sm opacity-90 mt-0.5">
                  Keep all {plan.preserved.length} manual/reviewed/edited items, refresh{' '}
                  {plan.replaceableAi.length} untouched AI draft
                  {plan.replaceableAi.length === 1 ? '' : 's'}, and add {plan.incomingNew.length}{' '}
                  new extraction{plan.incomingNew.length === 1 ? '' : 's'}.
                </div>
              </div>
              {applying === 'safe_merge' && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
            </button>

            <button
              type="button"
              disabled={applying !== null}
              onClick={() => void handleChoose('append_only')}
              className="w-full p-3.5 rounded-md bg-surface border border-outline-strong text-on-surface text-left hover:bg-surface-secondary transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-between gap-3"
            >
              <div>
                <div className="text-title-md">Append new extractions only</div>
                <div className="text-label-sm text-secondary-text mt-0.5">
                  Keep every existing requirement ({plan.preserved.length + plan.replaceableAi.length}
                  ) and only add {plan.incomingNew.length} new AI item
                  {plan.incomingNew.length === 1 ? '' : 's'}.
                </div>
              </div>
              {applying === 'append_only' && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
            </button>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-outline bg-surface-secondary/40 flex justify-end">
          <button
            type="button"
            disabled={applying !== null}
            onClick={onCancel}
            className="px-4 py-1.5 rounded-md border border-outline-strong bg-surface text-label-md text-on-surface hover:bg-surface-secondary cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
