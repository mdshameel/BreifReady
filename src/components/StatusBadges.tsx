import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  ShieldAlert,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import type {
  AnalysisRunState,
  ChecksRunStatus,
  ClientConfirmationStatus,
  RequirementCategory,
  RequirementChecks,
  SourceStatus,
} from '../lib/types';

export const CategoryBadge: React.FC<{ category: RequirementCategory }> = ({ category }) => {
  if (category === 'confirmed') {
    return (
      <span
        title="Stated in source — does not imply client sign-off"
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-confirmed-bg text-on-confirmed-bg text-label-md border border-confirmed/25 shrink-0"
      >
        <CheckCircle2 className="w-3.5 h-3.5 text-confirmed shrink-0" />
        <span>Confirmed</span>
      </span>
    );
  }
  if (category === 'unclear') {
    return (
      <span
        title="Mentioned in source but requires clarification or a decision"
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-unclear-bg text-on-unclear-bg text-label-md border border-unclear/25 shrink-0"
      >
        <HelpCircle className="w-3.5 h-3.5 text-unclear shrink-0" />
        <span>Unclear</span>
      </span>
    );
  }
  return (
    <span
      title="Important area not addressed in any provided source"
      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-missing-bg text-on-missing-bg text-label-md border border-missing/25 shrink-0"
    >
      <AlertTriangle className="w-3.5 h-3.5 text-missing shrink-0" />
      <span>Missing</span>
    </span>
  );
};

export const QuoteUnverifiedBadge: React.FC = () => (
  <span
    title="The extracted quote was not found verbatim in the cited source text and must be checked manually"
    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-error-bg text-on-error-bg text-label-sm border border-error/25 shrink-0"
  >
    <ShieldAlert className="w-3 h-3 text-error shrink-0" />
    <span>Quote not verified</span>
  </span>
);

export const AUTOMATED_NOT_STATED_TEXT = 'Not clearly stated in the source (automated check)';

export const RequirementCheckBadges: React.FC<{
  checks?: RequirementChecks | null;
  decisionNeeded?: string | null;
}> = ({ checks, decisionNeeded }) => {
  const isExplicitFail =
    checks?.explicit === 'fail' || decisionNeeded === AUTOMATED_NOT_STATED_TEXT;
  const isExplicitWeak = !isExplicitFail && checks?.explicit === 'weak';
  const isVague = checks?.vague === true;

  if (!isExplicitFail && !isExplicitWeak && !isVague) {
    return null;
  }

  return (
    <>
      {isExplicitFail && (
        <span
          title="Automated check found this is not clearly stated as something to build in the cited source (e.g., implied or a client dependency)."
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-error-bg text-on-error-bg text-label-sm border border-error/25 shrink-0"
        >
          <ShieldAlert className="w-3 h-3 text-error shrink-0" />
          <span>Not clearly stated</span>
        </span>
      )}
      {isExplicitWeak && (
        <span
          title="Automated check found only partial or indirect support in the source — verify the wording carefully."
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-unclear-bg text-on-unclear-bg text-label-sm border border-unclear/25 shrink-0"
        >
          <AlertTriangle className="w-3 h-3 text-unclear shrink-0" />
          <span>Needs a closer look</span>
        </span>
      )}
      {isVague && (
        <span
          title="Automated clarity check flagged vague or subjective wording that should be clarified into concrete acceptance criteria."
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-unclear-bg text-on-unclear-bg text-label-sm border border-unclear/25 shrink-0"
        >
          <HelpCircle className="w-3 h-3 text-unclear shrink-0" />
          <span>Vague wording</span>
        </span>
      )}
    </>
  );
};

export const ExtraChecksLabel: React.FC<{ checksStatus?: ChecksRunStatus }> = ({
  checksStatus,
}) => {
  if (!checksStatus) return null;
  if (checksStatus === 'done') {
    return (
      <span
        title="Automated checks for source explicitness, wording clarity, and section sorting completed."
        className="text-label-md text-secondary-text"
      >
        Extra checks: done
      </span>
    );
  }
  return (
    <span
      title="Automated extra checks were unavailable or timed out during this analysis run; extracted requirements remain intact."
      className="text-label-md text-secondary-text"
    >
      Extra checks: unavailable
    </span>
  );
};

export const SourceStatusBadge: React.FC<{ status: SourceStatus }> = ({ status }) => {
  if (status === 'ready') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-confirmed-bg text-on-confirmed-bg text-label-md border border-confirmed/25">
        <CheckCircle2 className="w-3.5 h-3.5 text-confirmed" />
        Ready
      </span>
    );
  }
  if (status === 'processing') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container text-label-md border border-primary/20">
        <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />
        Processing
      </span>
    );
  }
  if (status === 'uploaded') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-secondary text-on-surface-secondary text-label-md border border-outline">
        <UploadCloud className="w-3.5 h-3.5 text-secondary-text" />
        Uploaded
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-error-bg text-on-error-bg text-label-md border border-error/25">
      <AlertCircle className="w-3.5 h-3.5 text-error" />
      Failed
    </span>
  );
};

export const AnalysisStatusBadge: React.FC<{ state: AnalysisRunState }> = ({ state }) => {
  if (state.status === 'analyzing') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary-container text-on-primary-container text-label-md border border-primary/20 whitespace-nowrap">
        <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />
        <span>Analyzing</span>
      </span>
    );
  }
  if (state.status === 'completed') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-confirmed-bg text-on-confirmed-bg text-label-md border border-confirmed/25 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 text-confirmed" />
        <span>Completed</span>
      </span>
    );
  }
  if (state.status === 'needs_attention') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-unclear-bg text-on-unclear-bg text-label-md border border-unclear/25 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 text-unclear" />
        <span>Needs attention {state.attentionCount}</span>
      </span>
    );
  }
  if (state.status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-error-bg text-on-error-bg text-label-md border border-error/25 whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5 text-error" />
        <span>Failed</span>
      </span>
    );
  }
  return null;
};

/**
 * In this build, only "not_sent" is shown for client confirmation status.
 */
export const ClientConfirmationBadge: React.FC<{ status: ClientConfirmationStatus }> = () => {
  return (
    <span
      title="Client approval has not been requested yet"
      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-secondary text-secondary-text text-label-md border border-outline"
    >
      <Clock className="w-3 h-3" />
      Not sent
    </span>
  );
};

export const GeminiSuggestionLabel: React.FC<{ text: string }> = ({ text }) => {
  const cleaned = text.replace(/^Gemini suggestion:\s*/i, '').trim();
  return (
    <div className="flex items-start gap-2 rounded-md bg-primary-container/60 border border-primary/15 px-3 py-2">
      <Sparkles className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
      <p className="text-body-sm text-on-primary-container">
        <span className="font-medium">Gemini suggestion:</span> {cleaned}
      </p>
    </div>
  );
};
