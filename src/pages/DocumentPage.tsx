import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  ExternalLink,
  FileText,
  HardDrive,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatDocumentDate,
  generateProjectDocumentDraft,
  type GeneratedDocumentDraft,
} from '../lib/documentGenerator';
import {
  buildDocxBlob,
  exportDocumentToDocx,
  getDocxFileName,
} from '../lib/exportDocx';
import {
  DriveApiError,
  uploadDocxToGoogleDrive,
} from '../lib/googleDrive';
import {
  DEFAULT_WORKSPACE_SETTINGS,
  type Project,
  type ProjectDocument,
  type Requirement,
  type Section,
  type Source,
  type StudioMember,
  type WorkspaceSettings,
} from '../lib/types';
import { validateDocumentPatch } from '../lib/validation';

interface DocumentPageProps {
  project: Project;
  sources: Source[];
  sections: Section[];
  requirements: Requirement[];
  document: ProjectDocument;
  workspaceSettings?: WorkspaceSettings;
  members?: StudioMember[];
  isGoogleSignedIn?: boolean;
  getDriveAccessToken?: () => string | null;
  onReconnectDrive?: () => Promise<string | null>;
  onUpdateDocument: (
    patch: Partial<
      Pick<ProjectDocument, 'overview' | 'scope' | 'timeline' | 'budget' | 'customNotes'>
    >
  ) => Promise<void>;
  onUpdateProject?: (
    patch: Partial<Pick<Project, 'name' | 'clientName'>>
  ) => Promise<void>;
}

export const DocumentPage: React.FC<DocumentPageProps> = ({
  project,
  sources,
  sections,
  requirements,
  document: projectDoc,
  workspaceSettings = DEFAULT_WORKSPACE_SETTINGS,
  members = [],
  isGoogleSignedIn = false,
  getDriveAccessToken,
  onReconnectDrive,
  onUpdateDocument,
  onUpdateProject,
}) => {
  const unresolvedLabel =
    workspaceSettings.unresolvedLabel.trim() || DEFAULT_WORKSPACE_SETTINGS.unresolvedLabel;
  const companyName =
    workspaceSettings.companyName.trim() ||
    workspaceSettings.workspaceName.trim() ||
    DEFAULT_WORKSPACE_SETTINGS.companyName;
  const footerText =
    workspaceSettings.footerText.trim() ||
    `Prepared by ${companyName} · Requirements specification`;

  // Compute deterministic baseline from stored project data (never calls Gemini)
  const generatedBaseline = useMemo(
    () =>
      generateProjectDocumentDraft({
        project,
        sources,
        sections,
        requirements,
        document: projectDoc,
        settings: workspaceSettings,
        members,
      }),
    [project, sources, sections, requirements, projectDoc, workspaceSettings, members]
  );

  // Live inline-editable draft used by BOTH the paper editor and PDF/DOCX exports
  const [draft, setDraft] = useState<GeneratedDocumentDraft>(generatedBaseline);
  const [hasInlineOverrides, setHasInlineOverrides] = useState(false);
  const [showDodEditor, setShowDodEditor] = useState(
    generatedBaseline.definitionOfDone.trim().length > 0
  );

  const [activeOutlineId, setActiveOutlineId] = useState<string>('doc-client');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Stitch-faithful Export dialog state
  const [exportOpen, setExportOpen] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState<'pdf' | 'docx'>('pdf');
  const [exporting, setExporting] = useState(false);

  // Google Drive export state (isolated so failures never block local export)
  const [driveSaving, setDriveSaving] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveNeedsReconnect, setDriveNeedsReconnect] = useState(false);
  const [driveReconnecting, setDriveReconnecting] = useState(false);
  const [driveSavedResult, setDriveSavedResult] = useState<{
    name: string;
    webViewLink: string;
  } | null>(null);

  // Re-sync draft whenever user switches projects or refreshes requirements without unsaved inline list overrides
  useEffect(() => {
    setDraft(generatedBaseline);
    setHasInlineOverrides(false);
    setShowDodEditor(generatedBaseline.definitionOfDone.trim().length > 0);
  }, [project.id]);

  // Keep unreviewed count and baseline in sync if user hasn't manually diverged
  useEffect(() => {
    if (!hasInlineOverrides) {
      setDraft(generatedBaseline);
      if (generatedBaseline.definitionOfDone.trim().length > 0) {
        setShowDodEditor(true);
      }
    } else {
      setDraft((prev) => ({
        ...prev,
        unreviewedCount: generatedBaseline.unreviewedCount,
        totalRequirementCount: generatedBaseline.totalRequirementCount,
      }));
    }
  }, [generatedBaseline, hasInlineOverrides]);

  const isStoreDirty =
    draft.projectOverview !== generatedBaseline.projectOverview ||
    draft.scopeOfWork !== generatedBaseline.scopeOfWork ||
    draft.constraintsAndDeadlines !== generatedBaseline.constraintsAndDeadlines ||
    draft.primaryContact !== generatedBaseline.primaryContact ||
    draft.definitionOfDone !== generatedBaseline.definitionOfDone ||
    draft.projectTitle !== generatedBaseline.projectTitle ||
    draft.clientOrganization !== generatedBaseline.clientOrganization;

  const hasUnsavedChanges = isStoreDirty || hasInlineOverrides;
  const hasDefinitionOfDone = draft.definitionOfDone.trim().length > 0;

  const outlineItems = useMemo(() => {
    const base = [
      { id: 'doc-client', label: '1. Client information' },
      { id: 'doc-overview', label: '2. Project overview' },
      { id: 'doc-scope', label: '3. Scope of work' },
      { id: 'doc-confirmed', label: '4. Confirmed requirements' },
      { id: 'doc-deliverables', label: '5. Role-based deliverables' },
      { id: 'doc-constraints', label: '6. Constraints and deadlines' },
      { id: 'doc-unresolved', label: '7. Unresolved decisions' },
      { id: 'doc-questions', label: '8. Questions for the client' },
    ];
    if (showDodEditor || hasDefinitionOfDone) {
      base.push({ id: 'doc-dod', label: '9. Definition of done' });
    }
    return base;
  }, [showDodEditor, hasDefinitionOfDone]);

  const dateLabel = useMemo(
    () => formatDocumentDate(new Date(), workspaceSettings.dateFormat),
    [workspaceSettings.dateFormat]
  );

  const updateDraft = (updater: (prev: GeneratedDocumentDraft) => GeneratedDocumentDraft) => {
    setHasInlineOverrides(true);
    setDraft(updater);
  };

  const handleResetToGenerated = () => {
    setDraft(generatedBaseline);
    setHasInlineOverrides(false);
    setShowDodEditor(generatedBaseline.definitionOfDone.trim().length > 0);
    setError(null);
  };

  const persistDocumentFields = async () => {
    setError(null);
    const patch = {
      overview: draft.projectOverview.trim() || unresolvedLabel,
      scope:
        draft.scopeOfWork.trim() ||
        'Requirements confirmed so far cover no confirmed items yet.',
      timeline: draft.constraintsAndDeadlines.trim() || unresolvedLabel,
      budget: draft.primaryContact.trim() || unresolvedLabel,
      customNotes: draft.definitionOfDone.trim(),
    };

    const validationError = validateDocumentPatch(patch);
    if (validationError) {
      setError(validationError);
      return false;
    }

    setSaving(true);
    try {
      await onUpdateDocument(patch);
      if (
        onUpdateProject &&
        (draft.projectTitle.trim() !== project.name ||
          draft.clientOrganization.trim() !== project.clientName)
      ) {
        const nextName = draft.projectTitle.trim();
        const nextClient = draft.clientOrganization.trim();
        if (nextName.length >= 2 && nextClient.length >= 1) {
          await onUpdateProject({ name: nextName, clientName: nextClient });
        }
      }
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2200);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save document changes.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleExportConfirm = async () => {
    setError(null);
    setExporting(true);
    try {
      if (isStoreDirty) {
        const ok = await persistDocumentFields();
        if (!ok) {
          setExporting(false);
          return;
        }
      }

      if (selectedFormat === 'docx') {
        await exportDocumentToDocx(draft, workspaceSettings);
        setExportOpen(false);
      } else {
        setExportOpen(false);
        setTimeout(() => {
          window.print();
        }, 160);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Failed to export ${selectedFormat.toUpperCase()} document.`
      );
    } finally {
      setExporting(false);
    }
  };

  const runSaveToDriveWithToken = async (accessToken: string) => {
    setDriveError(null);
    setDriveNeedsReconnect(false);
    setDriveSavedResult(null);
    setDriveSaving(true);
    try {
      if (isStoreDirty) {
        const ok = await persistDocumentFields();
        if (!ok) {
          setDriveSaving(false);
          return;
        }
      }
      const docxBlob = await buildDocxBlob(draft, workspaceSettings);
      const fileName = getDocxFileName(draft);
      const uploaded = await uploadDocxToGoogleDrive(accessToken, docxBlob, fileName);
      setDriveSavedResult({
        name: uploaded.name,
        webViewLink: uploaded.webViewLink,
      });
    } catch (err) {
      if (err instanceof DriveApiError) {
        if (
          err.code === 'token_missing' ||
          err.code === 'token_expired' ||
          err.code === 'forbidden'
        ) {
          setDriveNeedsReconnect(true);
        }
        setDriveError(err.message);
      } else {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Could not save to Google Drive. Local download is still available.'
        );
      }
    } finally {
      setDriveSaving(false);
    }
  };

  const handleSaveToDrive = async () => {
    if (!isGoogleSignedIn) return;
    setDriveError(null);
    setDriveSavedResult(null);
    const token = getDriveAccessToken?.() ?? null;
    if (!token) {
      setDriveNeedsReconnect(true);
      setDriveError('Google Drive authorization is needed to save this DOCX.');
      return;
    }
    await runSaveToDriveWithToken(token);
  };

  const handleReconnectAndSaveToDrive = async () => {
    if (!onReconnectDrive) return;
    setDriveReconnecting(true);
    setDriveError(null);
    try {
      const freshToken = await onReconnectDrive();
      if (!freshToken) {
        setDriveNeedsReconnect(true);
        setDriveError('Google Drive authorization was not granted. Please try again.');
        return;
      }
      setDriveNeedsReconnect(false);
      await runSaveToDriveWithToken(freshToken);
    } catch (err) {
      setDriveNeedsReconnect(true);
      setDriveError(
        err instanceof Error ? err.message : 'Could not reconnect Google Drive.'
      );
    } finally {
      setDriveReconnecting(false);
    }
  };

  const scrollToSection = (id: string) => {
    setActiveOutlineId(id);
    const el = window.document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const unreviewedCount = draft.unreviewedCount;

  return (
    <div className="print-unconstrained flex-1 min-h-0 flex flex-col overflow-hidden bg-background">
      {/* Document Top Bar (excluded from exported PDF & DOCX) */}
      <div className="no-print bg-surface border-b border-outline px-8 py-3 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-label-md text-on-surface-secondary">
            Editable specification brief
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-secondary border border-outline text-label-sm text-secondary-text">
            Client approval: Not sent
          </span>
          {/* Small subtle text note when requirements are unreviewed — NEVER added to exported file */}
          {unreviewedCount > 0 && (
            <span className="text-label-md text-on-unclear-bg bg-unclear-bg/80 border border-unclear/25 px-2.5 py-0.5 rounded-sm">
              {unreviewedCount} {unreviewedCount === 1 ? 'requirement' : 'requirements'} not reviewed
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-label-md text-on-confirmed-bg bg-confirmed-bg px-2.5 py-1 rounded-sm">
              <Check className="w-3.5 h-3.5 text-confirmed" />
              Saved
            </span>
          )}

          {hasInlineOverrides && (
            <button
              type="button"
              onClick={handleResetToGenerated}
              title="Rebuild document deterministically from latest requirements"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface border border-outline text-label-md text-on-surface-secondary hover:text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Sync from requirements</span>
            </button>
          )}

          <button
            type="button"
            disabled={!hasUnsavedChanges || saving}
            onClick={() => void persistDocumentFields()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-surface border border-outline-strong text-label-md text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer disabled:opacity-45"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{isStoreDirty ? 'Save changes' : 'Saved'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDriveError(null);
              setDriveNeedsReconnect(false);
              setDriveSavedResult(null);
              setExportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-primary text-on-primary text-label-md hover:bg-primary/90 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="no-print mx-8 mt-4 flex items-center justify-between gap-2 p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm shrink-0">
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

      {/* Main Split: Left Outline Rail + Center Paper Sheet */}
      <div className="print-unconstrained flex-1 min-h-0 flex overflow-hidden">
        {/* Left Outline Rail */}
        <aside className="no-print w-60 shrink-0 border-r border-outline bg-surface/60 p-5 overflow-y-auto">
          <div className="text-label-sm text-secondary-text uppercase tracking-wider mb-3">
            Contents
          </div>
          <nav className="space-y-0.5">
            {outlineItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToSection(item.id)}
                className={`w-full text-left px-2.5 py-1.5 rounded-sm text-label-md transition-colors cursor-pointer ${
                  activeOutlineId === item.id
                    ? 'bg-primary-container text-on-primary-container font-medium'
                    : 'text-on-surface-secondary hover:text-on-surface hover:bg-surface-secondary'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="mt-6 pt-5 border-t border-outline space-y-2 text-label-sm text-secondary-text">
            <div className="flex items-center justify-between">
              <span>Confirmed</span>
              <strong className="text-on-surface font-medium">
                {draft.confirmedRequirements.length}
              </strong>
            </div>
            <div className="flex items-center justify-between">
              <span>Unresolved</span>
              <strong className="text-on-surface font-medium">
                {draft.unresolvedDecisions.length}
              </strong>
            </div>
            <div className="flex items-center justify-between">
              <span>Client questions</span>
              <strong className="text-on-surface font-medium">
                {draft.questionsForClient.length}
              </strong>
            </div>
            <div className="flex items-center justify-between">
              <span>Reviewed</span>
              <strong className="text-on-surface font-medium">
                {draft.totalRequirementCount - draft.unreviewedCount}/{draft.totalRequirementCount}
              </strong>
            </div>
          </div>

          <p className="mt-5 text-[11px] leading-relaxed text-secondary-text">
            Generated deterministically from stored requirements. Click any section on the sheet to
            edit before exporting.
          </p>
        </aside>

        {/* Center Editable Paper Sheet */}
        <div className="print-unconstrained flex-1 overflow-y-auto px-10 py-8">
          <article className="print-paper max-w-[820px] mx-auto bg-surface border border-outline rounded-lg shadow-xs px-12 py-11 space-y-8">
            {/* Document Masthead / Project Title */}
            <header className="pb-6 border-b border-outline space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="text-label-sm text-primary uppercase tracking-wider font-semibold">
                    {companyName} · Project Requirements Specification
                  </div>
                  <input
                    type="text"
                    value={draft.projectTitle}
                    onChange={(e) =>
                      updateDraft((prev) => ({ ...prev, projectTitle: e.target.value }))
                    }
                    aria-label="Project title"
                    className="print:hidden w-full mt-1.5 text-headline-lg text-on-surface bg-transparent hover:bg-background/60 focus:bg-surface border border-transparent hover:border-outline focus:border-primary rounded-sm px-1.5 -ml-1.5 py-0.5 focus:outline-none transition-colors"
                  />
                  <h1 className="hidden print:block text-headline-lg text-on-surface mt-1.5">
                    {draft.projectTitle || unresolvedLabel}
                  </h1>
                  <p className="text-body-sm text-secondary-text mt-1">
                    Prepared on {dateLabel} · Client approval: {draft.clientApproval || unresolvedLabel}
                  </p>
                </div>
              </div>

              <p className="px-3.5 py-2.5 rounded-md bg-surface-secondary/70 border border-outline text-body-sm text-on-surface-secondary">
                Items listed under <strong className="text-on-surface">Confirmed requirements</strong>{' '}
                were explicitly stated in client sources and do not imply formal client sign-off.
                Anything not established by a source reads{' '}
                <strong className="text-on-surface">{unresolvedLabel}</strong>. Unresolved items are
                separated below and are not agreed requirements.
              </p>
            </header>

            {/* 1. Client Information */}
            <section id="doc-client" className="print-avoid-break space-y-3">
              <h2 className="text-title-lg text-on-surface pb-1.5 border-b border-outline">
                1. Client information
              </h2>
              <div className="grid grid-cols-3 gap-4 bg-background/50 border border-outline rounded-md p-4">
                <div>
                  <div className="text-label-sm text-secondary-text mb-1">Client organization</div>
                  <input
                    type="text"
                    value={draft.clientOrganization}
                    onChange={(e) =>
                      updateDraft((prev) => ({ ...prev, clientOrganization: e.target.value }))
                    }
                    placeholder={unresolvedLabel}
                    className="print:hidden w-full px-2 py-1 -ml-2 rounded-sm bg-transparent hover:bg-surface focus:bg-surface border border-transparent hover:border-outline focus:border-primary text-body-sm font-medium text-on-surface focus:outline-none"
                  />
                  <div className="hidden print:block text-body-sm font-medium text-on-surface">
                    {draft.clientOrganization.trim() || unresolvedLabel}
                  </div>
                </div>

                <div>
                  <div className="text-label-sm text-secondary-text mb-1">Primary contact</div>
                  <input
                    type="text"
                    value={draft.primaryContact}
                    onChange={(e) =>
                      updateDraft((prev) => ({ ...prev, primaryContact: e.target.value }))
                    }
                    placeholder={unresolvedLabel}
                    className="print:hidden w-full px-2 py-1 -ml-2 rounded-sm bg-transparent hover:bg-surface focus:bg-surface border border-transparent hover:border-outline focus:border-primary text-body-sm font-medium text-on-surface focus:outline-none"
                  />
                  <div className="hidden print:block text-body-sm font-medium text-on-surface">
                    {draft.primaryContact.trim() || unresolvedLabel}
                  </div>
                </div>

                <div>
                  <div className="text-label-sm text-secondary-text mb-1">Client approval</div>
                  <input
                    type="text"
                    value={draft.clientApproval}
                    onChange={(e) =>
                      updateDraft((prev) => ({ ...prev, clientApproval: e.target.value }))
                    }
                    placeholder={unresolvedLabel}
                    className="print:hidden w-full px-2 py-1 -ml-2 rounded-sm bg-transparent hover:bg-surface focus:bg-surface border border-transparent hover:border-outline focus:border-primary text-body-sm text-secondary-text italic focus:not-italic focus:text-on-surface focus:outline-none"
                  />
                  <div className="hidden print:block text-body-sm text-secondary-text italic">
                    {draft.clientApproval.trim() || unresolvedLabel}
                  </div>
                </div>
              </div>
            </section>

            {/* 2. Project Overview */}
            <section id="doc-overview" className="print-avoid-break space-y-2.5">
              <h2 className="text-title-lg text-on-surface pb-1.5 border-b border-outline">
                2. Project overview
              </h2>
              <textarea
                rows={3}
                value={draft.projectOverview}
                onChange={(e) =>
                  updateDraft((prev) => ({ ...prev, projectOverview: e.target.value }))
                }
                placeholder={unresolvedLabel}
                className="print:hidden w-full px-3 py-2 -mx-3 rounded-md bg-transparent hover:bg-background/60 focus:bg-surface border border-transparent hover:border-outline focus:border-primary text-body-md text-on-surface focus:outline-none transition-colors resize-y"
              />
              <p className="hidden print:block text-body-md text-on-surface whitespace-pre-wrap">
                {draft.projectOverview.trim() || unresolvedLabel}
              </p>
            </section>

            {/* 3. Scope of Work (MUST read "Requirements confirmed so far cover...", NEVER "initial release") */}
            <section id="doc-scope" className="print-avoid-break space-y-2.5">
              <h2 className="text-title-lg text-on-surface pb-1.5 border-b border-outline">
                3. Scope of work
              </h2>
              <textarea
                rows={4}
                value={draft.scopeOfWork}
                onChange={(e) =>
                  updateDraft((prev) => ({ ...prev, scopeOfWork: e.target.value }))
                }
                placeholder="Requirements confirmed so far cover..."
                className="print:hidden w-full px-3 py-2 -mx-3 rounded-md bg-transparent hover:bg-background/60 focus:bg-surface border border-transparent hover:border-outline focus:border-primary text-body-md text-on-surface focus:outline-none transition-colors resize-y"
              />
              <p className="hidden print:block text-body-md text-on-surface whitespace-pre-wrap">
                {draft.scopeOfWork.trim() || unresolvedLabel}
              </p>
            </section>

            {/* 4. Confirmed Requirements (category === confirmed ONLY, with source citation) */}
            <section id="doc-confirmed" className="space-y-3">
              <div className="flex items-center justify-between pb-1.5 border-b border-outline">
                <h2 className="text-title-lg text-on-surface">4. Confirmed requirements</h2>
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((prev) => ({
                      ...prev,
                      confirmedRequirements: [
                        ...prev.confirmedRequirements,
                        {
                          id: `doc_conf_${Date.now()}`,
                          title: 'New confirmed requirement',
                          description: '',
                          sourceCitation: 'Manual note',
                        },
                      ],
                    }))
                  }
                  className="no-print inline-flex items-center gap-1 text-label-sm text-primary hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add item</span>
                </button>
              </div>

              {draft.confirmedRequirements.length === 0 ? (
                <p className="text-body-sm text-secondary-text italic">{unresolvedLabel}</p>
              ) : (
                <ul className="space-y-3">
                  {draft.confirmedRequirements.map((item, idx) => (
                    <li
                      key={item.id}
                      className="print-avoid-break p-3.5 rounded-md bg-background/45 border border-outline/80 space-y-1.5 group"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <input
                            type="text"
                            value={item.title}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                confirmedRequirements: prev.confirmedRequirements.map((c, i) =>
                                  i === idx ? { ...c, title: e.target.value } : c
                                ),
                              }))
                            }
                            className="print:hidden w-full font-medium text-body-md text-on-surface bg-transparent hover:bg-surface focus:bg-surface border border-transparent hover:border-outline focus:border-primary rounded-sm px-1.5 -ml-1.5 py-0.5 focus:outline-none"
                          />
                          <div className="hidden print:block font-medium text-body-md text-on-surface">
                            {item.title}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="text"
                            value={item.sourceCitation}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                confirmedRequirements: prev.confirmedRequirements.map((c, i) =>
                                  i === idx ? { ...c, sourceCitation: e.target.value } : c
                                ),
                              }))
                            }
                            aria-label="Source citation"
                            className="print:hidden text-right text-label-sm text-secondary-text bg-surface border border-outline rounded-sm px-2 py-0.5 w-44 focus:outline-none focus:border-primary"
                          />
                          <span className="hidden print:inline text-label-sm text-secondary-text">
                            Source: {item.sourceCitation}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                confirmedRequirements: prev.confirmedRequirements.filter(
                                  (_, i) => i !== idx
                                ),
                              }))
                            }
                            title="Remove from document"
                            className="no-print opacity-0 group-hover:opacity-100 p-1 rounded-sm text-secondary-text hover:text-error transition-opacity cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <textarea
                        rows={2}
                        value={item.description}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            confirmedRequirements: prev.confirmedRequirements.map((c, i) =>
                              i === idx ? { ...c, description: e.target.value } : c
                            ),
                          }))
                        }
                        placeholder="Add supporting detail..."
                        className="print:hidden w-full text-body-sm text-on-surface-secondary bg-transparent hover:bg-surface focus:bg-surface border border-transparent hover:border-outline focus:border-primary rounded-sm px-1.5 -ml-1.5 py-0.5 focus:outline-none resize-y"
                      />
                      {item.description.trim() && (
                        <p className="hidden print:block text-body-sm text-on-surface-secondary whitespace-pre-wrap">
                          {item.description}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 5. Role-Based Deliverables (confirmed items per section; empty sections read "To be confirmed") */}
            <section id="doc-deliverables" className="space-y-3">
              <h2 className="text-title-lg text-on-surface pb-1.5 border-b border-outline">
                5. Role-based deliverables
              </h2>
              {draft.roleDeliverables.length === 0 ? (
                <p className="text-body-sm text-secondary-text italic">{unresolvedLabel}</p>
              ) : (
                <div className="grid grid-cols-2 gap-4">
                  {draft.roleDeliverables.map((role, idx) => {
                    const isUnconfirmedText =
                      role.text.trim().toLowerCase() === unresolvedLabel.toLowerCase() ||
                      role.text.trim().length === 0;
                    return (
                      <div
                        key={role.sectionId}
                        className="print-avoid-break rounded-md border border-outline bg-background/40 p-4 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-title-md text-on-surface">
                            {role.sectionName}
                            {role.assigneeName && (
                              <span className="font-normal text-secondary-text">
                                {' '}
                                ({role.assigneeName})
                              </span>
                            )}
                          </h3>
                          {isUnconfirmedText && (
                            <span className="text-[11px] text-secondary-text italic">
                              {unresolvedLabel}
                            </span>
                          )}
                        </div>
                        <textarea
                          rows={3}
                          value={role.text}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              roleDeliverables: prev.roleDeliverables.map((r, i) =>
                                i === idx
                                  ? {
                                      ...r,
                                      text: e.target.value,
                                      isEmpty:
                                        e.target.value.trim().length === 0 ||
                                        e.target.value.trim().toLowerCase() ===
                                          unresolvedLabel.toLowerCase(),
                                    }
                                  : r
                              ),
                            }))
                          }
                          placeholder={unresolvedLabel}
                          className={`print:hidden w-full text-body-sm bg-transparent hover:bg-surface focus:bg-surface border border-transparent hover:border-outline focus:border-primary rounded-sm px-2 -mx-2 py-1 focus:outline-none resize-y ${
                            isUnconfirmedText
                              ? 'text-secondary-text italic focus:not-italic focus:text-on-surface'
                              : 'text-on-surface-secondary'
                          }`}
                        />
                        <div
                          className={`hidden print:block text-body-sm whitespace-pre-wrap ${
                            isUnconfirmedText
                              ? 'text-secondary-text italic'
                              : 'text-on-surface-secondary'
                          }`}
                        >
                          {role.text.trim() || unresolvedLabel}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 6. Constraints and Deadlines */}
            <section id="doc-constraints" className="print-avoid-break space-y-2.5">
              <h2 className="text-title-lg text-on-surface pb-1.5 border-b border-outline">
                6. Constraints and deadlines
              </h2>
              <textarea
                rows={2}
                value={draft.constraintsAndDeadlines}
                onChange={(e) =>
                  updateDraft((prev) => ({ ...prev, constraintsAndDeadlines: e.target.value }))
                }
                placeholder={unresolvedLabel}
                className={`print:hidden w-full px-3 py-2 -mx-3 rounded-md bg-transparent hover:bg-background/60 focus:bg-surface border border-transparent hover:border-outline focus:border-primary text-body-md focus:outline-none transition-colors resize-y ${
                  draft.constraintsAndDeadlines.trim().toLowerCase() ===
                  unresolvedLabel.toLowerCase()
                    ? 'text-secondary-text italic focus:not-italic focus:text-on-surface'
                    : 'text-on-surface'
                }`}
              />
              <p
                className={`hidden print:block text-body-md whitespace-pre-wrap ${
                  draft.constraintsAndDeadlines.trim().toLowerCase() ===
                  unresolvedLabel.toLowerCase()
                    ? 'text-secondary-text italic'
                    : 'text-on-surface'
                }`}
              >
                {draft.constraintsAndDeadlines.trim() || unresolvedLabel}
              </p>
            </section>

            {/* 7. Unresolved Decisions (unclear items ONLY — NEVER presented as agreed requirements) */}
            <section id="doc-unresolved" className="print-page-break space-y-3">
              <div className="flex items-center justify-between pb-1.5 border-b border-outline">
                <h2 className="text-title-lg text-on-surface">7. Unresolved decisions</h2>
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((prev) => ({
                      ...prev,
                      unresolvedDecisions: [
                        ...prev.unresolvedDecisions,
                        {
                          id: `doc_unres_${Date.now()}`,
                          title: 'Open decision',
                          detail: unresolvedLabel,
                          sourceCitation: '',
                        },
                      ],
                    }))
                  }
                  className="no-print inline-flex items-center gap-1 text-label-sm text-primary hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add decision</span>
                </button>
              </div>

              <div className="px-3.5 py-2 rounded-md bg-unclear-bg/70 border border-unclear/25 text-body-sm text-on-unclear-bg">
                These items were mentioned ambiguously or left undecided in client sources. They are{' '}
                <strong>not agreed requirements</strong> and require client decisions before build.
              </div>

              {draft.unresolvedDecisions.length === 0 ? (
                <p className="text-body-sm text-secondary-text italic">{unresolvedLabel}</p>
              ) : (
                <ul className="space-y-2.5">
                  {draft.unresolvedDecisions.map((item, idx) => (
                    <li
                      key={item.id}
                      className="print-avoid-break p-3.5 rounded-md bg-surface border border-outline space-y-1.5 group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          value={item.title}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              unresolvedDecisions: prev.unresolvedDecisions.map((u, i) =>
                                i === idx ? { ...u, title: e.target.value } : u
                              ),
                            }))
                          }
                          className="print:hidden flex-1 font-medium text-body-md text-on-surface bg-transparent hover:bg-background/60 focus:bg-surface border border-transparent hover:border-outline focus:border-primary rounded-sm px-1.5 -ml-1.5 py-0.5 focus:outline-none"
                        />
                        <div className="hidden print:block font-medium text-body-md text-on-surface">
                          {item.title}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {item.sourceCitation && (
                            <span className="text-label-sm text-secondary-text">
                              {item.sourceCitation}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                unresolvedDecisions: prev.unresolvedDecisions.filter(
                                  (_, i) => i !== idx
                                ),
                              }))
                            }
                            title="Remove decision"
                            className="no-print opacity-0 group-hover:opacity-100 p-1 rounded-sm text-secondary-text hover:text-error transition-opacity cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <textarea
                        rows={2}
                        value={item.detail}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            unresolvedDecisions: prev.unresolvedDecisions.map((u, i) =>
                              i === idx ? { ...u, detail: e.target.value } : u
                            ),
                          }))
                        }
                        className="print:hidden w-full text-body-sm text-on-surface-secondary bg-transparent hover:bg-background/60 focus:bg-surface border border-transparent hover:border-outline focus:border-primary rounded-sm px-1.5 -ml-1.5 py-0.5 focus:outline-none resize-y"
                      />
                      <p className="hidden print:block text-body-sm text-on-surface-secondary whitespace-pre-wrap">
                        {item.detail}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 8. Questions for the Client (unclear + missing items) */}
            <section id="doc-questions" className="space-y-3">
              <div className="flex items-center justify-between pb-1.5 border-b border-outline">
                <h2 className="text-title-lg text-on-surface">8. Questions for the client</h2>
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((prev) => ({
                      ...prev,
                      questionsForClient: [
                        ...prev.questionsForClient,
                        {
                          id: `doc_q_${Date.now()}`,
                          title: 'Follow-up question',
                          question: '',
                          category: 'missing',
                        },
                      ],
                    }))
                  }
                  className="no-print inline-flex items-center gap-1 text-label-sm text-primary hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add question</span>
                </button>
              </div>

              {draft.questionsForClient.length === 0 ? (
                <p className="text-body-sm text-secondary-text italic">{unresolvedLabel}</p>
              ) : (
                <ol className="space-y-2.5">
                  {draft.questionsForClient.map((q, idx) => (
                    <li
                      key={q.id}
                      className="print-avoid-break flex items-start gap-3 p-3 rounded-md bg-background/40 border border-outline/80 group"
                    >
                      <span className="w-6 h-6 rounded-full bg-surface border border-outline text-label-sm text-secondary-text flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <div className="flex-1 min-w-0 space-y-1">
                        <input
                          type="text"
                          value={q.title}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              questionsForClient: prev.questionsForClient.map((item, i) =>
                                i === idx ? { ...item, title: e.target.value } : item
                              ),
                            }))
                          }
                          className="print:hidden w-full font-medium text-body-sm text-on-surface bg-transparent hover:bg-surface focus:bg-surface border border-transparent hover:border-outline focus:border-primary rounded-sm px-1.5 -ml-1.5 py-0.5 focus:outline-none"
                        />
                        <textarea
                          rows={2}
                          value={q.question}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              questionsForClient: prev.questionsForClient.map((item, i) =>
                                i === idx ? { ...item, question: e.target.value } : item
                              ),
                            }))
                          }
                          placeholder="Write question for the client..."
                          className="print:hidden w-full text-body-sm text-on-surface-secondary bg-transparent hover:bg-surface focus:bg-surface border border-transparent hover:border-outline focus:border-primary rounded-sm px-1.5 -ml-1.5 py-0.5 focus:outline-none resize-y"
                        />
                        <div className="hidden print:block text-body-sm text-on-surface">
                          <span className="font-medium">{q.title}:</span>{' '}
                          <span className="text-on-surface-secondary">{q.question}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            questionsForClient: prev.questionsForClient.filter((_, i) => i !== idx),
                          }))
                        }
                        title="Remove question"
                        className="no-print opacity-0 group-hover:opacity-100 p-1 rounded-sm text-secondary-text hover:text-error transition-opacity cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {/* 9. Definition of Done (ONLY shown & exported when supplied) */}
            {showDodEditor || hasDefinitionOfDone ? (
              <section
                id="doc-dod"
                className={`print-avoid-break space-y-2.5 ${
                  hasDefinitionOfDone ? '' : 'print:hidden'
                }`}
              >
                <div className="flex items-center justify-between pb-1.5 border-b border-outline">
                  <h2 className="text-title-lg text-on-surface">9. Definition of done</h2>
                  <button
                    type="button"
                    onClick={() => {
                      updateDraft((prev) => ({ ...prev, definitionOfDone: '' }));
                      setShowDodEditor(false);
                    }}
                    className="no-print text-label-sm text-secondary-text hover:text-error cursor-pointer"
                  >
                    Remove section
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={draft.definitionOfDone}
                  onChange={(e) =>
                    updateDraft((prev) => ({ ...prev, definitionOfDone: e.target.value }))
                  }
                  placeholder="Enter acceptance criteria or definition of done (leave blank to omit from export)..."
                  className="print:hidden w-full px-3 py-2 -mx-3 rounded-md bg-transparent hover:bg-background/60 focus:bg-surface border border-transparent hover:border-outline focus:border-primary text-body-md text-on-surface focus:outline-none transition-colors resize-y"
                />
                {hasDefinitionOfDone && (
                  <p className="hidden print:block text-body-md text-on-surface whitespace-pre-wrap">
                    {draft.definitionOfDone}
                  </p>
                )}
              </section>
            ) : (
              <div className="no-print pt-2">
                <button
                  type="button"
                  onClick={() => setShowDodEditor(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-dashed border-outline-strong text-label-md text-secondary-text hover:text-on-surface hover:bg-surface-secondary/60 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add definition of done (optional)</span>
                </button>
              </div>
            )}

            {/* Print Footer */}
            <footer className="pt-6 border-t border-outline flex items-center justify-between text-label-sm text-secondary-text">
              <span>{footerText}</span>
              <span>{dateLabel}</span>
            </footer>
          </article>
        </div>
      </div>

      {/* Stitch-faithful Floating Glassmorphic Export Dialog */}
      {exportOpen && (
        <div
          className="no-print fixed inset-0 z-50 glass-backdrop flex items-center justify-center p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-dialog-title"
        >
          <div className="glass-dialog border border-outline rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-outline flex items-center justify-between">
              <div>
                <h2 id="export-dialog-title" className="text-title-lg text-on-surface">
                  Export document
                </h2>
                <p className="text-body-sm text-secondary-text mt-0.5">
                  Exports your current edited document content.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                className="p-1.5 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-3">
              {/* PDF Radio Card */}
              <label
                className={`flex items-center gap-3.5 p-4 rounded-md border cursor-pointer transition-colors ${
                  selectedFormat === 'pdf'
                    ? 'bg-primary-container/45 border-primary'
                    : 'bg-surface border-outline hover:border-outline-strong'
                }`}
              >
                <input
                  type="radio"
                  name="export-format"
                  value="pdf"
                  checked={selectedFormat === 'pdf'}
                  onChange={() => setSelectedFormat('pdf')}
                  className="accent-primary w-4 h-4 cursor-pointer"
                />
                <div className="w-9 h-9 rounded-md bg-primary-container text-primary flex items-center justify-center shrink-0">
                  <Printer className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-title-md text-on-surface">PDF</div>
                  <div className="text-body-sm text-secondary-text">
                    Formatted for client review
                  </div>
                </div>
              </label>

              {/* DOCX Radio Card */}
              <label
                className={`flex items-center gap-3.5 p-4 rounded-md border cursor-pointer transition-colors ${
                  selectedFormat === 'docx'
                    ? 'bg-primary-container/45 border-primary'
                    : 'bg-surface border-outline hover:border-outline-strong'
                }`}
              >
                <input
                  type="radio"
                  name="export-format"
                  value="docx"
                  checked={selectedFormat === 'docx'}
                  onChange={() => setSelectedFormat('docx')}
                  className="accent-primary w-4 h-4 cursor-pointer"
                />
                <div className="w-9 h-9 rounded-md bg-confirmed-bg text-confirmed flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-title-md text-on-surface">DOCX</div>
                  <div className="text-body-sm text-secondary-text">
                    Editable Word document
                  </div>
                </div>
              </label>

              {/* Save to Google Drive (DOCX) */}
              <div className="pt-3 mt-1 border-t border-outline space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-label-lg text-on-surface">Google Drive</div>
                    <div className="text-label-sm text-secondary-text">
                      {isGoogleSignedIn
                        ? 'Upload this DOCX directly to your Drive'
                        : 'Sign in with Google to use Drive'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!isGoogleSignedIn || driveSaving || driveReconnecting || exporting}
                    onClick={() => void handleSaveToDrive()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-outline-strong bg-surface text-label-md text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {driveSaving ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                        <span>Saving…</span>
                      </>
                    ) : (
                      <>
                        <HardDrive className="w-3.5 h-3.5 text-primary" />
                        <span>Save to Google Drive</span>
                      </>
                    )}
                  </button>
                </div>

                {driveSavedResult && (
                  <div className="flex items-center justify-between gap-3 p-3 rounded-md bg-confirmed-bg border border-confirmed/25 text-on-confirmed-bg text-body-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <Check className="w-4 h-4 text-confirmed shrink-0" />
                      <span className="truncate">Saved {driveSavedResult.name}</span>
                    </div>
                    <a
                      href={driveSavedResult.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-label-md text-primary font-medium hover:underline shrink-0"
                    >
                      <span>Open in Drive</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}

                {driveError && (
                  <div className="flex items-center justify-between gap-2.5 p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm">
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
                      <span>{driveError}</span>
                    </div>
                    {driveNeedsReconnect && isGoogleSignedIn && (
                      <button
                        type="button"
                        disabled={driveReconnecting}
                        onClick={() => void handleReconnectAndSaveToDrive()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-surface border border-error/30 text-label-sm text-on-error-bg hover:bg-error-bg cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        {driveReconnecting && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Reconnect</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-outline bg-surface-secondary/40 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={exporting}
                onClick={() => setExportOpen(false)}
                className="px-4 py-1.5 rounded-md border border-outline-strong bg-surface text-label-md text-on-surface hover:bg-surface-secondary cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportConfirm()}
                className="inline-flex items-center gap-2 px-4 py-1.5 rounded-md bg-primary text-on-primary text-label-md hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-60"
              >
                {exporting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Exporting…</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>{selectedFormat === 'pdf' ? 'Export PDF' : 'Export DOCX'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
