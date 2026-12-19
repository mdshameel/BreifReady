import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { AlertCircle, Loader2 } from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MergeAnalysisModal } from './components/MergeAnalysisModal';
import { ProjectHeader } from './components/ProjectHeader';
import { Sidebar } from './components/Sidebar';
import { AnalysisStatusBadge } from './components/StatusBadges';
import { analyzeProjectSources } from './lib/api';
import {
  auth,
  clearGoogleDriveAccessToken,
  getGoogleDriveAccessToken,
  googleProvider,
  isFirebaseReady,
  signInWithGoogleDrive,
  syncDriveTokenWithUser,
} from './lib/firebase';
import {
  buildAnalysisMergePlan,
  computeAttentionCount,
  draftToCreateInput,
  type AnalysisMergePlan,
} from './lib/mergeAnalysis';
import { createStore, type IBriefReadyStore } from './lib/store';
import {
  SAMPLE_TEAMMATES,
  computeInitials,
  type AnalysisRunState,
  type AppRoute,
  type CreateProjectInput,
  type CreateRequirementInput,
  type CreateSourceInput,
  type Project,
  type ProjectBundle,
  type ProjectDocument,
  type ProjectStep,
  type Requirement,
  type Section,
  type SectionsSubView,
  type Source,
  type StudioMember,
  type UpdateRequirementInput,
  type WorkspaceMode,
  type WorkspaceProfile,
  type WorkspaceSettings,
} from './lib/types';
import { generateSafeId, SCHEMA_LIMITS } from './lib/validation';
import { AnalysisPage } from './pages/AnalysisPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocumentPage } from './pages/DocumentPage';
import { SectionsPage } from './pages/SectionsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SourcesPage } from './pages/SourcesPage';
import { TeamPage } from './pages/TeamPage';

function initialAnalysisState(bundle: ProjectBundle | null): AnalysisRunState {
  if (!bundle || bundle.requirements.length === 0) {
    return {
      status: 'idle',
      attentionCount: 0,
      errorMessage: null,
      lastAnalyzedAt: null,
      analyzedSourceIds: [],
    };
  }
  const attention = computeAttentionCount(bundle.requirements);
  const citedReadyIds = Array.from(
    new Set(
      bundle.requirements
        .map((r) => r.sourceId)
        .filter((id): id is string =>
          Boolean(id && bundle.sources.some((s) => s.id === id && s.status === 'ready'))
        )
    )
  );
  const hasActiveChecks = bundle.requirements.some(
    (r) =>
      r.checks &&
      (r.checks.explicit !== 'unavailable' ||
        r.checks.placement !== 'unavailable' ||
        r.checks.vague !== null)
  );
  const hasAnyChecksField = bundle.requirements.some((r) => r.checks != null);

  return {
    status: attention > 0 ? 'needs_attention' : 'completed',
    attentionCount: attention,
    errorMessage: null,
    lastAnalyzedAt: bundle.project.updatedAt,
    analyzedSourceIds: citedReadyIds,
    ...(hasActiveChecks
      ? { checksStatus: 'done' as const }
      : hasAnyChecksField
        ? { checksStatus: 'unavailable' as const }
        : {}),
  };
}

function AppShell() {
  const firebaseAvailable = isFirebaseReady();

  // Auth & store mode
  const [authReady, setAuthReady] = useState(!firebaseAvailable);
  const [user, setUser] = useState<User | null>(null);
  const [useMemorySession, setUseMemorySession] = useState(!firebaseAvailable);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Navigation state
  const [activeRoute, setActiveRoute] = useState<AppRoute>('dashboard');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<ProjectStep>('sources');
  const [sectionsSubView, setSectionsSubView] = useState<SectionsSubView>('board');

  // Per-account workspace profile state
  const [workspaceProfile, setWorkspaceProfile] = useState<WorkspaceProfile | null>(null);
  const [profileSessionKey, setProfileSessionKey] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileReloadNonce, setProfileReloadNonce] = useState(0);

  // Data state
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);

  const [bundle, setBundle] = useState<ProjectBundle | null>(null);
  const [bundleLoading, setBundleLoading] = useState(false);
  const [bundleError, setBundleError] = useState<string | null>(null);

  // Analysis pipeline state & protected user-edited requirement IDs
  const [analysisState, setAnalysisState] = useState<AnalysisRunState>(initialAnalysisState(null));
  const [editedRequirementIds, setEditedRequirementIds] = useState<Set<string>>(new Set());
  const [pendingMergePlan, setPendingMergePlan] = useState<AnalysisMergePlan | null>(null);

  // Subscribe to Firebase Auth
  useEffect(() => {
    if (!firebaseAvailable || !auth) {
      setAuthReady(true);
      setUseMemorySession(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      syncDriveTokenWithUser(nextUser);
      setUser(nextUser);
      if (nextUser) {
        setUseMemorySession(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [firebaseAvailable]);

  const isAuthenticatedOrMemory = Boolean(user) || useMemorySession;
  const sessionKey = !authReady
    ? null
    : user
      ? user.uid
      : useMemorySession
        ? '__memory__'
        : null;

  // Single swappable store instance (Cloud Firestore when signed in, InMemory fallback otherwise)
  const store: IBriefReadyStore | null = useMemo(() => {
    if (!authReady || !isAuthenticatedOrMemory) return null;
    return createStore(user?.uid ?? null);
  }, [authReady, isAuthenticatedOrMemory, user?.uid]);

  const loadProjects = useCallback(async () => {
    if (!store) return;
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const list = await store.listProjects();
      setProjects(list);
    } catch (err) {
      setProjectsError(err instanceof Error ? err.message : 'Failed to load projects.');
    } finally {
      setProjectsLoading(false);
    }
  }, [store]);

  // Load workspace profile + projects scoped strictly to sessionKey; reset all per-user state on change
  useEffect(() => {
    setWorkspaceProfile(null);
    setProfileSessionKey(null);
    setProfileError(null);
    setActiveRoute('dashboard');
    setActiveProjectId(null);
    setActiveStep('sources');
    setSectionsSubView('board');
    setProjects([]);
    setProjectsError(null);
    setBundle(null);
    setBundleError(null);
    setAnalysisState(initialAnalysisState(null));
    setEditedRequirementIds(new Set());
    setPendingMergePlan(null);

    if (!store || !sessionKey) {
      setProfileLoading(false);
      setProjectsLoading(false);
      return;
    }

    let cancelled = false;
    setProfileLoading(true);
    setProjectsLoading(true);

    const userSeed = user
      ? {
          uid: user.uid,
          displayName: user.displayName,
          email: user.email,
        }
      : {
          uid: 'demo_local',
          displayName: null,
          email: null,
        };

    const profilePromise = store
      .getOrCreateWorkspaceProfile(userSeed)
      .then((loadedProfile) => {
        if (cancelled) return;
        setWorkspaceProfile(loadedProfile);
        setProfileSessionKey(sessionKey);
      })
      .catch((err) => {
        if (cancelled) return;
        setProfileError(
          err instanceof Error ? err.message : 'Failed to load workspace profile.'
        );
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false);
      });

    const projectsPromise = store
      .listProjects()
      .then((list) => {
        if (cancelled) return;
        setProjects(list);
      })
      .catch((err) => {
        if (cancelled) return;
        setProjectsError(err instanceof Error ? err.message : 'Failed to load projects.');
      })
      .finally(() => {
        if (!cancelled) setProjectsLoading(false);
      });

    void Promise.all([profilePromise, projectsPromise]);

    return () => {
      cancelled = true;
    };
  }, [store, sessionKey, profileReloadNonce]);

  // Never expose a previous account's profile while the next account is loading
  const activeProfile =
    sessionKey && profileSessionKey === sessionKey ? workspaceProfile : null;

  const loadProjectBundle = useCallback(
    async (projectId: string) => {
      if (!store) return;
      setBundleLoading(true);
      setBundleError(null);
      try {
        const loaded = await store.getProjectBundle(projectId);
        if (!loaded) {
          setBundleError('Project not found.');
          setBundle(null);
          return;
        }
        setBundle(loaded);
        setAnalysisState(initialAnalysisState(loaded));
        setEditedRequirementIds(new Set());
        setPendingMergePlan(null);
      } catch (err) {
        setBundleError(err instanceof Error ? err.message : 'Failed to load project.');
      } finally {
        setBundleLoading(false);
      }
    },
    [store]
  );

  // Keep attention count synced as user reviews/fixes items after analysis
  useEffect(() => {
    if (!bundle) return;
    setAnalysisState((prev) => {
      if (prev.status !== 'completed' && prev.status !== 'needs_attention') return prev;
      const attention = computeAttentionCount(bundle.requirements);
      const nextStatus = attention > 0 ? 'needs_attention' : 'completed';
      if (prev.attentionCount === attention && prev.status === nextStatus) return prev;
      return { ...prev, status: nextStatus, attentionCount: attention };
    });
  }, [bundle?.requirements]);

  const syncBundleProjectInList = useCallback((nextBundle: ProjectBundle) => {
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === nextBundle.project.id);
      if (!exists) return [nextBundle.project, ...prev];
      return prev.map((p) => (p.id === nextBundle.project.id ? nextBundle.project : p));
    });
  }, []);

  const handleSignInWithGoogle = async () => {
    if (!auth || !googleProvider) {
      setAuthError('Firebase Authentication is not configured.');
      return;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGoogleDrive();
      setUseMemorySession(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setAuthError(msg);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleReconnectGoogleDrive = useCallback(async (): Promise<string | null> => {
    const { accessToken } = await signInWithGoogleDrive();
    return accessToken;
  }, []);

  const handleSignOut = async () => {
    if (!auth) return;
    clearGoogleDriveAccessToken();
    setWorkspaceProfile(null);
    setProfileSessionKey(null);
    setActiveRoute('dashboard');
    setActiveProjectId(null);
    setBundle(null);
    setProjects([]);
    setEditedRequirementIds(new Set());
    setAnalysisState(initialAnalysisState(null));
    setPendingMergePlan(null);
    await signOut(auth);
  };

  const handleChangeWorkspaceMode = (mode: WorkspaceMode) => {
    if (!store || !activeProfile) return;
    if (mode === 'freelancer' && activeRoute === 'team') {
      setActiveRoute('dashboard');
    }
    const prevProfile = activeProfile;
    setWorkspaceProfile({
      ...activeProfile,
      workspaceMode: mode,
      updatedAt: new Date().toISOString(),
    });
    void store.updateWorkspaceProfile({ workspaceMode: mode }).catch(() => {
      setWorkspaceProfile(prevProfile);
    });
  };

  const handleNavigate = (route: AppRoute) => {
    setActiveRoute(route);
    if (route !== 'project') {
      setActiveProjectId(null);
    }
  };

  const handleOpenProject = async (projectId: string, initialStep: ProjectStep = 'sources') => {
    setActiveProjectId(projectId);
    setActiveStep(initialStep);
    setActiveRoute('project');
    await loadProjectBundle(projectId);
  };

  const handleCreateProject = async (input: CreateProjectInput) => {
    if (!store || !activeProfile) return;
    const created = await store.createProject({
      ...input,
      workspaceName: activeProfile.workspaceName,
      defaultSections: activeProfile.settings.defaultSections,
    });
    setProjects((prev) => [created.project, ...prev]);
    setBundle(created);
    setAnalysisState(initialAnalysisState(created));
    setEditedRequirementIds(new Set());
    setPendingMergePlan(null);
    setActiveProjectId(created.project.id);
    setActiveStep('sources');
    setActiveRoute('project');
  };

  const handleLoadSampleProject = async () => {
    if (!store || !activeProfile) return;

    let ownerAssigneeId = 'mem_elena';
    if (store.mode === 'firestore') {
      const existingIds = new Set(activeProfile.teamMembers.map((m) => m.id));
      const existingEmails = new Set(
        activeProfile.teamMembers.map((m) => m.email.toLowerCase()).filter(Boolean)
      );
      const missingSampleTeammates = SAMPLE_TEAMMATES.filter(
        (m) => !existingIds.has(m.id) && !existingEmails.has(m.email.toLowerCase())
      );

      let nextMembers = activeProfile.teamMembers;
      if (missingSampleTeammates.length > 0) {
        nextMembers = [...activeProfile.teamMembers, ...missingSampleTeammates].slice(
          0,
          SCHEMA_LIMITS.teamMembersMax
        );
        await store.updateWorkspaceProfile({ teamMembers: nextMembers });
        setWorkspaceProfile((prev) =>
          prev
            ? {
                ...prev,
                teamMembers: nextMembers,
                updatedAt: new Date().toISOString(),
              }
            : prev
        );
      }
      ownerAssigneeId = nextMembers[0]?.id ?? 'mem_owner';
    }

    const sample = await store.loadSampleProject(activeProfile.workspaceMode, {
      workspaceName: activeProfile.workspaceName,
      ownerAssigneeId,
    });
    setProjects((prev) => [sample.project, ...prev]);
    setBundle(sample);
    setAnalysisState(initialAnalysisState(sample));
    setEditedRequirementIds(new Set());
    setPendingMergePlan(null);
    setActiveProjectId(sample.project.id);
    setActiveStep('sources');
    setActiveRoute('project');
  };

  const handleDeleteProject = async (projectId: string) => {
    if (!store) return;
    await store.deleteProject(projectId);
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    if (activeProjectId === projectId) {
      setActiveProjectId(null);
      setBundle(null);
      setActiveRoute('dashboard');
    }
  };

  // --- Project Sub-entity Mutations ---
  const handleAddSource = async (input: CreateSourceInput): Promise<Source | null> => {
    if (!store || !bundle) return null;
    const created = await store.addSource(bundle.project.id, input);
    setBundle((prev) => {
      if (!prev) return prev;
      const nextSources = [...prev.sources, created];
      const nextBundle: ProjectBundle = {
        ...prev,
        sources: nextSources,
        project: {
          ...prev.project,
          sourceCount: nextSources.length,
          updatedAt: new Date().toISOString(),
        },
      };
      syncBundleProjectInList(nextBundle);
      return nextBundle;
    });
    return created;
  };

  const handleUpdateSource = async (
    sourceId: string,
    patch: Partial<Pick<Source, 'name' | 'text' | 'status' | 'meta'>>
  ) => {
    if (!store || !bundle) return;
    await store.updateSource(bundle.project.id, sourceId, patch);
    setBundle((prev) =>
      prev
        ? {
            ...prev,
            sources: prev.sources.map((s) =>
              s.id === sourceId ? { ...s, ...patch, updatedAt: new Date().toISOString() } : s
            ),
          }
        : prev
    );
    // If a source leaves Ready status, immediately remove it from analyzedSourceIds
    if (patch.status && patch.status !== 'ready') {
      setAnalysisState((prev) => ({
        ...prev,
        analyzedSourceIds: prev.analyzedSourceIds.filter((id) => id !== sourceId),
      }));
    }
  };

  const handleDeleteSource = async (sourceId: string) => {
    if (!store || !bundle) return;
    await store.deleteSource(bundle.project.id, sourceId);
    setBundle((prev) => {
      if (!prev) return prev;
      const nextSources = prev.sources.filter((s) => s.id !== sourceId);
      const nextBundle: ProjectBundle = {
        ...prev,
        sources: nextSources,
        project: {
          ...prev.project,
          sourceCount: nextSources.length,
          updatedAt: new Date().toISOString(),
        },
      };
      syncBundleProjectInList(nextBundle);
      return nextBundle;
    });
    setAnalysisState((prev) => ({
      ...prev,
      analyzedSourceIds: prev.analyzedSourceIds.filter((id) => id !== sourceId),
    }));
  };

  const handleAddSection = async (input: {
    name: string;
    order: number;
    assigneeId: string | null;
  }) => {
    if (!store || !bundle) return;
    const created = await store.addSection(bundle.project.id, input);
    setBundle((prev) => (prev ? { ...prev, sections: [...prev.sections, created] } : prev));
  };

  const handleUpdateSection = async (
    sectionId: string,
    patch: Partial<Pick<Section, 'name' | 'order' | 'assigneeId'>>
  ) => {
    if (!store || !bundle) return;
    await store.updateSection(bundle.project.id, sectionId, patch);
    setBundle((prev) =>
      prev
        ? {
            ...prev,
            sections: prev.sections.map((s) =>
              s.id === sectionId ? { ...s, ...patch, updatedAt: new Date().toISOString() } : s
            ),
          }
        : prev
    );
  };

  const handleReorderSections = async (orderedSectionIds: string[]) => {
    if (!store || !bundle) return;
    await store.reorderSections(bundle.project.id, orderedSectionIds);
    const orderMap = new Map(orderedSectionIds.map((id, idx) => [id, idx]));
    setBundle((prev) =>
      prev
        ? {
            ...prev,
            sections: prev.sections
              .map((s) => ({ ...s, order: orderMap.get(s.id) ?? s.order }))
              .sort((a, b) => a.order - b.order),
          }
        : prev
    );
  };

  const handleDeleteSection = async (sectionId: string) => {
    if (!store || !bundle) return;
    await store.deleteSection(bundle.project.id, sectionId);
    setBundle((prev) =>
      prev
        ? {
            ...prev,
            sections: prev.sections.filter((s) => s.id !== sectionId),
            requirements: prev.requirements.map((r) =>
              r.sectionId === sectionId ? { ...r, sectionId: null } : r
            ),
          }
        : prev
    );
  };

  const recomputeProjectFromReqs = (proj: Project, reqs: Requirement[]): Project => ({
    ...proj,
    confirmedCount: reqs.filter((r) => r.category === 'confirmed').length,
    unclearCount: reqs.filter((r) => r.category === 'unclear').length,
    missingCount: reqs.filter((r) => r.category === 'missing').length,
    updatedAt: new Date().toISOString(),
  });

  const handleAddRequirement = async (input: CreateRequirementInput) => {
    if (!store || !bundle) return;
    const created = await store.addRequirement(bundle.project.id, input);
    setBundle((prev) => {
      if (!prev) return prev;
      const nextReqs = [...prev.requirements, created];
      const nextBundle: ProjectBundle = {
        ...prev,
        requirements: nextReqs,
        project: recomputeProjectFromReqs(prev.project, nextReqs),
      };
      syncBundleProjectInList(nextBundle);
      return nextBundle;
    });
  };

  const handleUpdateRequirement = async (
    requirementId: string,
    patch: UpdateRequirementInput
  ) => {
    if (!store || !bundle) return;
    await store.updateRequirement(bundle.project.id, requirementId, patch);
    // Mark as user-edited so re-running Gemini analysis never overwrites or deletes it
    setEditedRequirementIds((prev) => {
      const next = new Set(prev);
      next.add(requirementId);
      return next;
    });
    const normalized: UpdateRequirementInput = { ...patch };
    if (normalized.reviewed === false) normalized.completed = false;
    if (normalized.category === 'missing') {
      normalized.quote = null;
      normalized.sourceId = null;
      normalized.location = null;
      normalized.quoteVerified = false;
    }
    setBundle((prev) => {
      if (!prev) return prev;
      const nextReqs = prev.requirements.map((r) =>
        r.id === requirementId
          ? { ...r, ...normalized, updatedAt: new Date().toISOString() }
          : r
      );
      const nextBundle: ProjectBundle = {
        ...prev,
        requirements: nextReqs,
        project: recomputeProjectFromReqs(prev.project, nextReqs),
      };
      syncBundleProjectInList(nextBundle);
      return nextBundle;
    });
  };

  const handleDeleteRequirement = async (requirementId: string) => {
    if (!store || !bundle) return;
    await store.deleteRequirement(bundle.project.id, requirementId);
    setBundle((prev) => {
      if (!prev) return prev;
      const nextReqs = prev.requirements.filter((r) => r.id !== requirementId);
      const nextBundle: ProjectBundle = {
        ...prev,
        requirements: nextReqs,
        project: recomputeProjectFromReqs(prev.project, nextReqs),
      };
      syncBundleProjectInList(nextBundle);
      return nextBundle;
    });
  };

  const handleUpdateDocument = async (
    patch: Partial<Pick<ProjectDocument, 'overview' | 'scope' | 'timeline' | 'budget' | 'customNotes'>>
  ) => {
    if (!store || !bundle) return;
    await store.updateDocument(bundle.project.id, patch);
    setBundle((prev) =>
      prev
        ? {
            ...prev,
            document: {
              ...prev.document,
              ...patch,
              updatedAt: new Date().toISOString(),
            },
          }
        : prev
    );
  };

  const handleUpdateProjectMeta = async (
    patch: Partial<Pick<Project, 'name' | 'clientName'>>
  ) => {
    if (!store || !bundle) return;
    await store.updateProject(bundle.project.id, patch);
    setBundle((prev) => {
      if (!prev) return prev;
      const nextBundle: ProjectBundle = {
        ...prev,
        project: {
          ...prev.project,
          ...patch,
          updatedAt: new Date().toISOString(),
        },
      };
      syncBundleProjectInList(nextBundle);
      return nextBundle;
    });
  };

  const handleSaveWorkspaceSettings = async (next: WorkspaceSettings) => {
    if (!store || !activeProfile) return;
    await store.updateWorkspaceProfile({
      workspaceName: next.workspaceName,
      settings: next,
    });
    setWorkspaceProfile((prev) =>
      prev
        ? {
            ...prev,
            workspaceName: next.workspaceName,
            settings: next,
            updatedAt: new Date().toISOString(),
          }
        : prev
    );
  };

  const handleToggleTeamCollector = (memberId: string) => {
    if (!store || !activeProfile) return;
    const prevProfile = activeProfile;
    const nextMembers = activeProfile.teamMembers.map((m) =>
      m.id === memberId ? { ...m, isCollector: !m.isCollector } : m
    );
    setWorkspaceProfile({
      ...activeProfile,
      teamMembers: nextMembers,
      updatedAt: new Date().toISOString(),
    });
    void store.updateWorkspaceProfile({ teamMembers: nextMembers }).catch(() => {
      setWorkspaceProfile(prevProfile);
    });
  };

  const handleInviteTeamMember = (input: { name: string; email: string; role: string }) => {
    if (!store || !activeProfile) return;
    if (activeProfile.teamMembers.length >= SCHEMA_LIMITS.teamMembersMax) return;
    const prevProfile = activeProfile;
    const newMember: StudioMember = {
      id: generateSafeId('mem'),
      name: input.name,
      initials: computeInitials(input.name, 'TM'),
      role: input.role,
      email: input.email,
      avatarBg: '#E9F1FF',
      avatarText: '#12324E',
      isCollector: false,
      status: 'invited',
      projectCount: 0,
      isSample: false,
    };
    const nextMembers = [...activeProfile.teamMembers, newMember];
    setWorkspaceProfile({
      ...activeProfile,
      teamMembers: nextMembers,
      updatedAt: new Date().toISOString(),
    });
    void store.updateWorkspaceProfile({ teamMembers: nextMembers }).catch(() => {
      setWorkspaceProfile(prevProfile);
    });
  };

  const handleAddStudioRole = (roleName: string) => {
    if (!store || !activeProfile) return;
    if (activeProfile.studioRoles.length >= SCHEMA_LIMITS.studioRolesMax) return;
    const prevProfile = activeProfile;
    const nextRoles = [...activeProfile.studioRoles, roleName];
    setWorkspaceProfile({
      ...activeProfile,
      studioRoles: nextRoles,
      updatedAt: new Date().toISOString(),
    });
    void store.updateWorkspaceProfile({ studioRoles: nextRoles }).catch(() => {
      setWorkspaceProfile(prevProfile);
    });
  };

  // --- Gemini Analysis Pipeline (Server-side) ---
  const handleRunAnalysis = async () => {
    if (!store || !bundle) return;
    const allReady =
      bundle.sources.length > 0 && bundle.sources.every((s) => s.status === 'ready');
    if (!allReady) return;

    setAnalysisState((prev) => ({
      ...prev,
      status: 'analyzing',
      errorMessage: null,
    }));

    try {
      const readySourceIds = bundle.sources.map((s) => s.id);
      const response = await analyzeProjectSources({
        projectName: bundle.project.name,
        clientName: bundle.project.clientName,
        sources: bundle.sources,
        sectionNames: bundle.sections.map((s) => s.name),
      });

      // If existing requirements exist, open diff-safe merge confirmation modal before mutating
      if (bundle.requirements.length > 0) {
        const plan = buildAnalysisMergePlan({
          existing: bundle.requirements,
          editedRequirementIds,
          drafts: response.requirements,
          sections: bundle.sections,
          summary: response.summary,
          analyzedSourceIds: readySourceIds,
          checksStatus: response.checksStatus,
        });
        setPendingMergePlan(plan);
        setAnalysisState((prev) => ({
          ...prev,
          status:
            computeAttentionCount(bundle.requirements) > 0 ? 'needs_attention' : 'completed',
          attentionCount: computeAttentionCount(bundle.requirements),
          errorMessage: null,
        }));
        return;
      }

      // First analysis run on empty project: save all verified AI items directly
      const saved: Requirement[] = [];
      for (const draft of response.requirements) {
        const created = await store.addRequirement(
          bundle.project.id,
          draftToCreateInput(draft, bundle.sections)
        );
        saved.push(created);
      }

      const nextBundle: ProjectBundle = {
        ...bundle,
        requirements: saved,
        project: recomputeProjectFromReqs(bundle.project, saved),
      };
      setBundle(nextBundle);
      syncBundleProjectInList(nextBundle);

      const attention = computeAttentionCount(saved);
      setAnalysisState({
        status: attention > 0 ? 'needs_attention' : 'completed',
        attentionCount: attention,
        errorMessage: null,
        lastAnalyzedAt: new Date().toISOString(),
        analyzedSourceIds: readySourceIds,
        checksStatus: response.checksStatus,
      });
      setActiveStep('analysis');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini analysis failed.';
      setAnalysisState((prev) => ({
        ...prev,
        status: 'failed',
        errorMessage: msg,
      }));
    }
  };

  const handleApplyMerge = async (strategy: 'safe_merge' | 'append_only') => {
    if (!store || !bundle || !pendingMergePlan) return;

    try {
      // Save incoming items FIRST so a write error can never leave existing requirements deleted
      const added: Requirement[] = [];
      for (const input of pendingMergePlan.incomingNew) {
        const created = await store.addRequirement(bundle.project.id, input);
        added.push(created);
      }

      let remainingReqs = [...bundle.requirements];
      if (strategy === 'safe_merge') {
        // Delete ONLY untouched, unreviewed AI drafts; manual/reviewed/edited are NEVER deleted
        const removeIds = new Set(pendingMergePlan.replaceableAi.map((r) => r.id));
        for (const req of pendingMergePlan.replaceableAi) {
          await store.deleteRequirement(bundle.project.id, req.id);
        }
        remainingReqs = remainingReqs.filter((r) => !removeIds.has(r.id));
      }

      const finalReqs = [...remainingReqs, ...added];
      const nextBundle: ProjectBundle = {
        ...bundle,
        requirements: finalReqs,
        project: recomputeProjectFromReqs(bundle.project, finalReqs),
      };
      setBundle(nextBundle);
      syncBundleProjectInList(nextBundle);

      const attention = computeAttentionCount(finalReqs);
      setAnalysisState((prev) => ({
        status: attention > 0 ? 'needs_attention' : 'completed',
        attentionCount: attention,
        errorMessage: null,
        lastAnalyzedAt: new Date().toISOString(),
        analyzedSourceIds: pendingMergePlan.analyzedSourceIds,
        ...(pendingMergePlan.checksStatus !== undefined
          ? { checksStatus: pendingMergePlan.checksStatus }
          : prev.checksStatus !== undefined
            ? { checksStatus: prev.checksStatus }
            : {}),
      }));
      setPendingMergePlan(null);
      setActiveStep('analysis');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save merged requirements.';
      setPendingMergePlan(null);
      setAnalysisState((prev) => ({
        ...prev,
        status: 'failed',
        errorMessage: msg,
      }));
    }
  };

  // Auth loading state
  if (!authReady) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-body-sm text-on-surface-secondary">
          <Loader2 className="w-5 h-5 text-primary animate-spin" />
          <span>Initializing BriefReady…</span>
        </div>
      </div>
    );
  }

  // Google Sign-In Gate
  if (!isAuthenticatedOrMemory) {
    return (
      <AuthGate
        loading={authLoading}
        error={authError}
        firebaseAvailable={firebaseAvailable}
        onSignInWithGoogle={handleSignInWithGoogle}
        onContinueInMemory={() => setUseMemorySession(true)}
      />
    );
  }

  // Workspace profile loading or error state (never render previous user's data while loading)
  if (profileLoading || !activeProfile) {
    if (profileError) {
      return (
        <div className="min-h-screen bg-background flex items-center justify-center p-8">
          <div className="max-w-md w-full bg-surface border border-outline rounded-lg p-6 space-y-3 shadow-sm">
            <div className="flex items-center gap-2 text-error">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h2 className="text-title-md text-on-surface">Unable to load workspace</h2>
            </div>
            <p className="text-body-sm text-on-surface-secondary">{profileError}</p>
            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setProfileReloadNonce((n) => n + 1)}
                className="px-3.5 py-1.5 rounded-md bg-primary text-on-primary text-label-md cursor-pointer"
              >
                Retry
              </button>
              {user && (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="px-3.5 py-1.5 rounded-md border border-outline-strong bg-surface text-label-md text-on-surface cursor-pointer"
                >
                  Sign out
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-body-sm text-on-surface-secondary">
          <Loader2 className="w-5 h-5 text-primary animate-spin" />
          <span>Loading your workspace…</span>
        </div>
      </div>
    );
  }

  const workspaceName = activeProfile.workspaceName;
  const workspaceMode = activeProfile.workspaceMode;
  const workspaceSettings = activeProfile.settings;
  const teamMembers = activeProfile.teamMembers;
  const studioRoles = activeProfile.studioRoles;

  const userDisplayName = user
    ? user.displayName?.trim() ||
      teamMembers[0]?.name ||
      user.email?.split('@')[0] ||
      'Account'
    : teamMembers[0]?.name || 'Elena Vance';
  const userEmail = user ? (user.email ?? null) : (teamMembers[0]?.email ?? null);

  return (
    <div className="min-h-screen w-full bg-background text-on-surface flex">
      <Sidebar
        activeRoute={activeRoute}
        workspaceName={workspaceName}
        workspaceMode={workspaceMode}
        onChangeWorkspaceMode={handleChangeWorkspaceMode}
        onNavigate={handleNavigate}
        userDisplayName={userDisplayName}
        userEmail={userEmail}
        storageMode={store?.mode ?? 'memory'}
        onSignOut={user ? handleSignOut : undefined}
        onSignInGoogle={!user && firebaseAvailable ? handleSignInWithGoogle : undefined}
      />

      {/* Main Content Area */}
      {activeRoute === 'dashboard' && (
        <DashboardPage
          projects={projects}
          loading={projectsLoading}
          error={projectsError}
          workspaceName={workspaceName}
          workspaceMode={workspaceMode}
          members={teamMembers}
          onOpenProject={(id) => void handleOpenProject(id, 'sources')}
          onCreateProject={handleCreateProject}
          onLoadSampleProject={handleLoadSampleProject}
          onDeleteProject={handleDeleteProject}
          onRetryLoad={loadProjects}
        />
      )}

      {activeRoute === 'team' && (
        <TeamPage
          workspaceName={workspaceName}
          members={teamMembers}
          roles={studioRoles}
          onToggleCollector={handleToggleTeamCollector}
          onInviteMember={handleInviteTeamMember}
          onAddRole={handleAddStudioRole}
        />
      )}

      {activeRoute === 'settings' && (
        <SettingsPage
          workspaceMode={workspaceMode}
          onChangeWorkspaceMode={handleChangeWorkspaceMode}
          storageMode={store?.mode ?? 'memory'}
          userDisplayName={userDisplayName}
          userEmail={userEmail}
          settings={workspaceSettings}
          onSaveSettings={handleSaveWorkspaceSettings}
        />
      )}

      {activeRoute === 'project' && (
        <div className="print-unconstrained flex-1 min-w-0 h-screen flex flex-col overflow-hidden">
          {bundleLoading ? (
            <div className="flex-1 flex items-center justify-center gap-2.5 text-body-sm text-on-surface-secondary">
              <Loader2 className="w-5 h-5 text-primary animate-spin" />
              <span>Loading project…</span>
            </div>
          ) : bundleError || !bundle ? (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="max-w-md w-full bg-surface border border-outline rounded-lg p-6 space-y-3">
                <div className="flex items-center gap-2 text-error">
                  <AlertCircle className="w-5 h-5" />
                  <h2 className="text-title-md text-on-surface">Unable to open project</h2>
                </div>
                <p className="text-body-sm text-on-surface-secondary">
                  {bundleError ?? 'The selected project could not be loaded.'}
                </p>
                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => handleNavigate('dashboard')}
                    className="px-3.5 py-1.5 rounded-md border border-outline-strong bg-surface text-label-md text-on-surface cursor-pointer"
                  >
                    Back to Projects
                  </button>
                  {activeProjectId && (
                    <button
                      type="button"
                      onClick={() => void loadProjectBundle(activeProjectId)}
                      className="px-3.5 py-1.5 rounded-md bg-primary text-on-primary text-label-md cursor-pointer"
                    >
                      Retry
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <>
              <ProjectHeader
                project={bundle.project}
                activeStep={activeStep}
                onSelectStep={setActiveStep}
                onBackToProjects={() => handleNavigate('dashboard')}
                rightSlot={<AnalysisStatusBadge state={analysisState} />}
              />

              {activeStep === 'sources' && (
                <SourcesPage
                  project={bundle.project}
                  sources={bundle.sources}
                  requirementCount={bundle.requirements.length}
                  analysisState={analysisState}
                  isGoogleSignedIn={Boolean(user)}
                  getDriveAccessToken={getGoogleDriveAccessToken}
                  onReconnectDrive={handleReconnectGoogleDrive}
                  onAddSource={handleAddSource}
                  onUpdateSource={handleUpdateSource}
                  onDeleteSource={handleDeleteSource}
                  onRunAnalysis={handleRunAnalysis}
                  onGoToAnalysis={() => setActiveStep('analysis')}
                />
              )}

              {activeStep === 'analysis' && (
                <AnalysisPage
                  project={bundle.project}
                  sources={bundle.sources}
                  sections={bundle.sections}
                  requirements={bundle.requirements}
                  members={teamMembers}
                  checksStatus={analysisState.checksStatus}
                  onAddRequirement={handleAddRequirement}
                  onUpdateRequirement={handleUpdateRequirement}
                  onDeleteRequirement={handleDeleteRequirement}
                  onGoToSections={() => setActiveStep('sections')}
                />
              )}

              {activeStep === 'sections' && (
                <SectionsPage
                  project={bundle.project}
                  sources={bundle.sources}
                  sections={bundle.sections}
                  requirements={bundle.requirements}
                  members={teamMembers}
                  subView={sectionsSubView}
                  onChangeSubView={setSectionsSubView}
                  onAddSection={handleAddSection}
                  onUpdateSection={handleUpdateSection}
                  onReorderSections={handleReorderSections}
                  onDeleteSection={handleDeleteSection}
                  onAddRequirement={handleAddRequirement}
                  onUpdateRequirement={handleUpdateRequirement}
                  onDeleteRequirement={handleDeleteRequirement}
                  onGoToDocument={() => setActiveStep('document')}
                />
              )}

              {activeStep === 'document' && (
                <DocumentPage
                  project={bundle.project}
                  sources={bundle.sources}
                  sections={bundle.sections}
                  requirements={bundle.requirements}
                  document={bundle.document}
                  workspaceSettings={workspaceSettings}
                  members={teamMembers}
                  isGoogleSignedIn={Boolean(user)}
                  getDriveAccessToken={getGoogleDriveAccessToken}
                  onReconnectDrive={handleReconnectGoogleDrive}
                  onUpdateDocument={handleUpdateDocument}
                  onUpdateProject={handleUpdateProjectMeta}
                />
              )}
            </>
          )}
        </div>
      )}

      {/* Diff-Safe Re-Analysis Merge Dialog */}
      {pendingMergePlan && (
        <MergeAnalysisModal
          plan={pendingMergePlan}
          onApplyMerge={handleApplyMerge}
          onCancel={() => setPendingMergePlan(null)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
