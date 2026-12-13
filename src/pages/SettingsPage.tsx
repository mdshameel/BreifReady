import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Building2,
  Check,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import { fetchGeminiHealth } from '../lib/api';
import {
  DEFAULT_WORKSPACE_NAME,
  DEFAULT_WORKSPACE_SETTINGS,
  type CurrencyCode,
  type DateFormatOption,
  type WorkspaceMode,
  type WorkspaceSettings,
} from '../lib/types';

interface SettingsPageProps {
  workspaceMode: WorkspaceMode;
  onChangeWorkspaceMode: (mode: WorkspaceMode) => void;
  storageMode: 'firestore' | 'memory';
  userDisplayName: string;
  userEmail: string | null;
  settings?: WorkspaceSettings;
  onSaveSettings?: (next: WorkspaceSettings) => Promise<void> | void;
}

const NAV_SECTIONS = [
  { id: 'settings-profile', label: 'Profile' },
  { id: 'settings-workspace', label: 'Workspace' },
  { id: 'settings-sections', label: 'Sections and roles' },
  { id: 'settings-analysis', label: 'Analysis and data' },
  { id: 'settings-document', label: 'Document defaults' },
] as const;

export const SettingsPage: React.FC<SettingsPageProps> = ({
  workspaceMode,
  onChangeWorkspaceMode,
  storageMode,
  userDisplayName,
  userEmail,
  settings = DEFAULT_WORKSPACE_SETTINGS,
  onSaveSettings,
}) => {
  const [activeNav, setActiveNav] = useState<string>('settings-workspace');

  // Local editable form state
  const [workspaceName, setWorkspaceName] = useState(settings.workspaceName);
  const [currency, setCurrency] = useState<CurrencyCode>(settings.currency);
  const [dateFormat, setDateFormat] = useState<DateFormatOption>(settings.dateFormat);
  const [defaultSections, setDefaultSections] = useState<string[]>(settings.defaultSections);
  const [newSectionInput, setNewSectionInput] = useState('');
  const [companyName, setCompanyName] = useState(settings.companyName);
  const [unresolvedLabel, setUnresolvedLabel] = useState(settings.unresolvedLabel);
  const [footerText, setFooterText] = useState(settings.footerText);

  // STITCH FIX #2: Settings model dropdown shows ONLY "Default (recommended)"
  const [selectedModel, setSelectedModel] = useState('default');

  // Live Gemini connection status from GET /api/gemini/health
  const [geminiStatus, setGeminiStatus] = useState<
    'loading' | 'connected' | 'not_configured' | 'error'
  >('loading');
  const [geminiReason, setGeminiReason] = useState<string | null>(null);
  const [geminiModel, setGeminiModel] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    setWorkspaceName(settings.workspaceName);
    setCurrency(settings.currency);
    setDateFormat(settings.dateFormat);
    setDefaultSections(settings.defaultSections);
    setCompanyName(settings.companyName);
    setUnresolvedLabel(settings.unresolvedLabel);
    setFooterText(settings.footerText);
  }, [settings]);

  const runGeminiHealthCheck = useCallback(async () => {
    setGeminiStatus('loading');
    setGeminiReason(null);
    try {
      const res = await fetchGeminiHealth();
      if (res.ok) {
        setGeminiStatus('connected');
        setGeminiModel(res.model);
        setGeminiReason(null);
      } else if (res.code === 'missing_key') {
        setGeminiStatus('not_configured');
        setGeminiModel(null);
        setGeminiReason(res.reason);
      } else {
        setGeminiStatus('error');
        setGeminiModel(null);
        setGeminiReason(res.reason);
      }
    } catch {
      setGeminiStatus('error');
      setGeminiModel(null);
      setGeminiReason('Network error reaching the server health endpoint.');
    }
  }, []);

  useEffect(() => {
    void runGeminiHealthCheck();
  }, [runGeminiHealthCheck]);

  const handleAddDefaultSection = () => {
    const trimmed = newSectionInput.trim();
    if (!trimmed) return;
    if (defaultSections.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setNewSectionInput('');
      return;
    }
    setDefaultSections((prev) => [...prev, trimmed]);
    setNewSectionInput('');
  };

  const handleRenameDefaultSection = (idx: number, nextVal: string) => {
    setDefaultSections((prev) => prev.map((s, i) => (i === idx ? nextVal : s)));
  };

  const handleMoveDefaultSection = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= defaultSections.length) return;
    setDefaultSections((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleDeleteDefaultSection = (idx: number) => {
    if (defaultSections.length <= 1) return;
    setDefaultSections((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSavePreferences = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSaveError(null);
    const nextWorkspaceName =
      workspaceName.trim().slice(0, 80) || settings.workspaceName || DEFAULT_WORKSPACE_NAME;
    const cleanedSections = defaultSections.map((s) => s.trim()).filter(Boolean);
    const trimmedCompany = companyName.trim();
    const nextCompanyName =
      !trimmedCompany || trimmedCompany === settings.workspaceName
        ? nextWorkspaceName
        : trimmedCompany;
    const trimmedFooter = footerText.trim();
    const defaultPrevFooter = `Prepared by ${settings.workspaceName} · Requirements specification`;
    const nextFooterText =
      !trimmedFooter || trimmedFooter === defaultPrevFooter
        ? `Prepared by ${nextWorkspaceName} · Requirements specification`
        : trimmedFooter;

    const nextSettings: WorkspaceSettings = {
      workspaceName: nextWorkspaceName,
      currency,
      dateFormat,
      defaultSections:
        cleanedSections.length > 0 ? cleanedSections : DEFAULT_WORKSPACE_SETTINGS.defaultSections,
      companyName: nextCompanyName,
      unresolvedLabel: unresolvedLabel.trim() || 'To be confirmed',
      footerText: nextFooterText,
    };

    setSaving(true);
    try {
      await onSaveSettings?.(nextSettings);
      setWorkspaceName(nextWorkspaceName);
      setCompanyName(nextCompanyName);
      setFooterText(nextFooterText);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2400);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const scrollToPanel = (id: string) => {
    setActiveNav(id);
    const el = window.document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const displayWorkspaceName =
    workspaceName.trim() || settings.workspaceName || DEFAULT_WORKSPACE_NAME;

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-background min-h-screen">
      {/* Sticky Header with single Save button matching Stitch Settings design */}
      <header className="bg-surface border-b border-outline px-8 py-5 sticky top-0 z-20">
        <div className="max-w-[1040px] mx-auto flex items-center justify-between gap-4">
          <div>
            <h1 className="text-headline-lg text-on-surface">Settings</h1>
            <p className="text-body-sm text-on-surface-secondary mt-0.5">
              Workspace configuration and document defaults for {displayWorkspaceName}.
            </p>
          </div>
          <div className="flex items-center gap-3">
            {saveError && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-error-bg text-on-error-bg text-label-md">
                <AlertCircle className="w-3.5 h-3.5 text-error" />
                {saveError}
              </span>
            )}
            {savedToast && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-confirmed-bg text-on-confirmed-bg text-label-md">
                <Check className="w-3.5 h-3.5 text-confirmed" />
                Saved
              </span>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSavePreferences()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary text-on-primary text-label-lg hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-60"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Save</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 px-8 py-8">
        <form
          onSubmit={handleSavePreferences}
          className="max-w-[1040px] mx-auto grid grid-cols-12 gap-8 items-start"
        >
          {/* Left Sticky Sub-navigation */}
          <aside className="col-span-3 sticky top-28 space-y-1">
            {NAV_SECTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToPanel(item.id)}
                className={`w-full text-left px-3 py-2 rounded-md text-label-lg transition-colors cursor-pointer ${
                  activeNav === item.id
                    ? 'bg-primary-container text-on-primary-container font-medium'
                    : 'text-on-surface-secondary hover:bg-surface-secondary hover:text-on-surface'
                }`}
              >
                {item.label}
              </button>
            ))}
          </aside>

          {/* Right Stacked Settings Cards */}
          <div className="col-span-9 space-y-6">
            {/* 1. Profile */}
            <section
              id="settings-profile"
              className="bg-surface border border-outline rounded-lg p-6 space-y-4 scroll-mt-28"
            >
              <div>
                <h2 className="text-title-lg text-on-surface">Profile</h2>
                <p className="text-body-sm text-secondary-text mt-0.5">
                  Active account and storage connection.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-label-md text-secondary-text mb-1">
                    Display name
                  </label>
                  <div className="px-3 py-2 rounded-md bg-surface-secondary/60 border border-outline text-body-md text-on-surface">
                    {userDisplayName}
                  </div>
                </div>
                <div>
                  <label className="block text-label-md text-secondary-text mb-1">Email</label>
                  <div className="px-3 py-2 rounded-md bg-surface-secondary/60 border border-outline text-body-md text-on-surface-secondary">
                    {userEmail || 'Local session'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1 text-body-sm text-on-surface-secondary">
                <Shield className="w-4 h-4 text-primary shrink-0" />
                <span>
                  Storage backend:{' '}
                  <strong className="text-on-surface font-medium">
                    {storageMode === 'firestore'
                      ? 'Cloud Firestore (synced across sessions)'
                      : 'In-memory session store'}
                  </strong>
                </span>
              </div>
            </section>

            {/* 2. Workspace */}
            <section
              id="settings-workspace"
              className="bg-surface border border-outline rounded-lg p-6 space-y-5 scroll-mt-28"
            >
              <div>
                <h2 className="text-title-lg text-on-surface">Workspace</h2>
                <p className="text-body-sm text-secondary-text mt-0.5">
                  Configure workspace mode, currency, and date formatting.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="settings-workspace-name"
                    className="block text-label-lg text-on-surface mb-1.5"
                  >
                    Workspace name
                  </label>
                  <input
                    id="settings-workspace-name"
                    type="text"
                    maxLength={80}
                    value={workspaceName}
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    placeholder={DEFAULT_WORKSPACE_NAME}
                    className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="block text-label-lg text-on-surface mb-1.5">
                    Workspace type
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-md bg-surface-secondary border border-outline">
                    <button
                      type="button"
                      onClick={() => onChangeWorkspaceMode('freelancer')}
                      className={`flex items-center justify-center gap-1.5 py-1.5 rounded-sm text-label-md cursor-pointer transition-colors ${
                        workspaceMode === 'freelancer'
                          ? 'bg-surface text-on-surface shadow-xs font-medium'
                          : 'text-on-surface-secondary hover:text-on-surface'
                      }`}
                    >
                      <User className="w-3.5 h-3.5" />
                      <span>Personal</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeWorkspaceMode('company')}
                      className={`flex items-center justify-center gap-1.5 py-1.5 rounded-sm text-label-md cursor-pointer transition-colors ${
                        workspaceMode === 'company'
                          ? 'bg-surface text-on-surface shadow-xs font-medium'
                          : 'text-on-surface-secondary hover:text-on-surface'
                      }`}
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Company</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="settings-currency" className="block text-label-lg text-on-surface mb-1.5">
                    Default currency
                  </label>
                  <select
                    id="settings-currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                    className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                    <option value="CAD">CAD ($)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="settings-date-format" className="block text-label-lg text-on-surface mb-1.5">
                    Date format
                  </label>
                  <select
                    id="settings-date-format"
                    value={dateFormat}
                    onChange={(e) => setDateFormat(e.target.value as DateFormatOption)}
                    className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option value="MMM D, YYYY">MMM D, YYYY (Oct 14, 2026)</option>
                    <option value="DD/MM/YYYY">DD/MM/YYYY (14/10/2026)</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD (2026-10-14)</option>
                  </select>
                </div>
              </div>
            </section>

            {/* 3. Sections and roles */}
            <section
              id="settings-sections"
              className="bg-surface border border-outline rounded-lg p-6 space-y-4 scroll-mt-28"
            >
              <div>
                <h2 className="text-title-lg text-on-surface">Sections and roles</h2>
                <p className="text-body-sm text-secondary-text mt-0.5">
                  Default sections automatically created for every new project.
                </p>
              </div>

              <div className="space-y-2">
                {defaultSections.map((secName, idx) => (
                  <div
                    key={`${idx}-${secName}`}
                    className="flex items-center gap-2 p-2 rounded-md bg-background/60 border border-outline"
                  >
                    <input
                      type="text"
                      value={secName}
                      onChange={(e) => handleRenameDefaultSection(idx, e.target.value)}
                      aria-label={`Default section ${idx + 1}`}
                      className="flex-1 px-2.5 py-1 rounded-sm bg-surface border border-outline text-body-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveDefaultSection(idx, -1)}
                      title="Move up"
                      className="p-1.5 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === defaultSections.length - 1}
                      onClick={() => handleMoveDefaultSection(idx, 1)}
                      title="Move down"
                      className="p-1.5 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={defaultSections.length <= 1}
                      onClick={() => handleDeleteDefaultSection(idx)}
                      title="Remove default section"
                      className="p-1.5 rounded-sm text-secondary-text hover:text-error hover:bg-error-bg/60 disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={newSectionInput}
                  onChange={(e) => setNewSectionInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddDefaultSection();
                    }
                  }}
                  placeholder="Add default section (e.g. QA, Copywriting)..."
                  className="flex-1 px-3 py-1.5 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={handleAddDefaultSection}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface border border-outline-strong text-label-md text-on-surface hover:bg-surface-secondary cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add section</span>
                </button>
              </div>
            </section>

            {/* 4. Analysis and data (STITCH FIX #2: ONLY "Default (recommended)") */}
            <section
              id="settings-analysis"
              className="bg-surface border border-outline rounded-lg p-6 space-y-4 scroll-mt-28"
            >
              <div className="flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-primary mt-1 shrink-0" />
                <div>
                  <h2 className="text-title-lg text-on-surface">Analysis and data</h2>
                  <p className="text-body-sm text-secondary-text mt-0.5">
                    Files you add are sent to Google Gemini for analysis.
                  </p>
                </div>
              </div>

              {/* Live Gemini Connection Row */}
              <div className="flex items-center justify-between gap-4 p-3.5 rounded-md bg-background/60 border border-outline">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-label-lg text-on-surface">Gemini connection</span>
                    {geminiStatus === 'loading' && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-secondary text-secondary-text text-label-sm">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Testing…
                      </span>
                    )}
                    {geminiStatus === 'connected' && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-confirmed-bg text-on-confirmed-bg text-label-sm">
                        <span className="w-1.5 h-1.5 rounded-full bg-confirmed" />
                        Connected
                      </span>
                    )}
                    {geminiStatus === 'not_configured' && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-unclear-bg text-on-unclear-bg text-label-sm">
                        <AlertCircle className="w-3 h-3 text-unclear" />
                        Not configured
                      </span>
                    )}
                    {geminiStatus === 'error' && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-error-bg text-on-error-bg text-label-sm">
                        <AlertCircle className="w-3 h-3 text-error" />
                        Error
                      </span>
                    )}
                  </div>

                  {geminiStatus === 'connected' && geminiModel && (
                    <p className="text-label-sm text-secondary-text">
                      Verified live response from model {geminiModel}.
                    </p>
                  )}
                  {(geminiStatus === 'not_configured' || geminiStatus === 'error') &&
                    geminiReason && (
                      <p
                        className={`text-label-sm ${
                          geminiStatus === 'error' ? 'text-on-error-bg' : 'text-on-unclear-bg'
                        }`}
                      >
                        {geminiReason}
                      </p>
                    )}
                </div>

                <button
                  type="button"
                  disabled={geminiStatus === 'loading'}
                  onClick={() => void runGeminiHealthCheck()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface border border-outline-strong text-label-md text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {geminiStatus === 'loading' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>{geminiStatus === 'loading' ? 'Testing…' : 'Test connection'}</span>
                </button>
              </div>

              <div className="max-w-sm">
                <label
                  htmlFor="settings-model-select"
                  className="block text-label-lg text-on-surface mb-1.5"
                >
                  Model
                </label>
                <select
                  id="settings-model-select"
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                >
                  <option value="default">Default (recommended)</option>
                </select>
              </div>
            </section>

            {/* 5. Document defaults */}
            <section
              id="settings-document"
              className="bg-surface border border-outline rounded-lg p-6 space-y-4 scroll-mt-28"
            >
              <div>
                <h2 className="text-title-lg text-on-surface">Document defaults</h2>
                <p className="text-body-sm text-secondary-text mt-0.5">
                  Applied to generated briefs, print PDFs, and exported DOCX files.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="settings-company-name"
                    className="block text-label-lg text-on-surface mb-1.5"
                  >
                    Company name
                  </label>
                  <input
                    id="settings-company-name"
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder={displayWorkspaceName}
                    className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label
                    htmlFor="settings-unresolved-label"
                    className="block text-label-lg text-on-surface mb-1.5"
                  >
                    Unresolved-information label
                  </label>
                  <input
                    id="settings-unresolved-label"
                    type="text"
                    value={unresolvedLabel}
                    onChange={(e) => setUnresolvedLabel(e.target.value)}
                    placeholder="To be confirmed"
                    className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="settings-footer-text"
                  className="block text-label-lg text-on-surface mb-1.5"
                >
                  Footer text
                </label>
                <input
                  id="settings-footer-text"
                  type="text"
                  value={footerText}
                  onChange={(e) => setFooterText(e.target.value)}
                  placeholder={`Prepared by ${displayWorkspaceName} · Requirements specification`}
                  className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
            </section>
          </div>
        </form>
      </main>
    </div>
  );
};
