import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { createMeridianSampleBundle } from './sampleData';
import {
  DEFAULT_STUDIO_ROLES,
  DEFAULT_WORKSPACE_NAME,
  buildDefaultWorkspaceSettings,
  buildDemoWorkspaceProfile,
  buildNewUserWorkspaceProfile,
  type CreateProjectInput,
  type CreateRequirementInput,
  type CreateSourceInput,
  type Project,
  type ProjectBundle,
  type ProjectDocument,
  type Requirement,
  type Section,
  type Source,
  type StudioMember,
  type UpdateRequirementInput,
  type UpdateWorkspaceProfileInput,
  type WorkspaceMode,
  type WorkspaceProfile,
  type WorkspaceUserSeed,
} from './types';
import {
  SCHEMA_LIMITS,
  generateSafeId,
  sanitizeRequirementChecks,
  sanitizeStudioRoles,
  sanitizeTeamMembers,
  sanitizeWorkspaceSettings,
  validateDocumentPatch,
  validateProjectInput,
  validateRequirementInput,
  validateSectionName,
  validateSourceInput,
} from './validation';

/**
 * Single swappable persistence interface for BriefReady.
 * Cloud Firestore is accessed ONLY inside this module so storage can be swapped cleanly.
 */
export interface IBriefReadyStore {
  readonly mode: 'firestore' | 'memory';
  getOrCreateWorkspaceProfile(user: WorkspaceUserSeed): Promise<WorkspaceProfile>;
  updateWorkspaceProfile(patch: UpdateWorkspaceProfileInput): Promise<void>;

  listProjects(): Promise<Project[]>;
  getProjectBundle(projectId: string): Promise<ProjectBundle | null>;
  createProject(input: CreateProjectInput): Promise<ProjectBundle>;
  updateProject(
    projectId: string,
    patch: Partial<Pick<Project, 'name' | 'clientName' | 'description' | 'workspaceMode' | 'status'>>
  ): Promise<void>;
  deleteProject(projectId: string): Promise<void>;
  loadSampleProject(
    workspaceMode: WorkspaceMode,
    options?: { workspaceName?: string; ownerAssigneeId?: string }
  ): Promise<ProjectBundle>;

  addSource(projectId: string, input: CreateSourceInput): Promise<Source>;
  updateSource(
    projectId: string,
    sourceId: string,
    patch: Partial<Pick<Source, 'name' | 'text' | 'status' | 'meta'>>
  ): Promise<void>;
  deleteSource(projectId: string, sourceId: string): Promise<void>;

  addSection(
    projectId: string,
    input: { name: string; order: number; assigneeId: string | null }
  ): Promise<Section>;
  updateSection(
    projectId: string,
    sectionId: string,
    patch: Partial<Pick<Section, 'name' | 'order' | 'assigneeId'>>
  ): Promise<void>;
  reorderSections(projectId: string, orderedSectionIds: string[]): Promise<void>;
  deleteSection(projectId: string, sectionId: string): Promise<void>;

  addRequirement(projectId: string, input: CreateRequirementInput): Promise<Requirement>;
  updateRequirement(
    projectId: string,
    requirementId: string,
    patch: UpdateRequirementInput
  ): Promise<void>;
  deleteRequirement(projectId: string, requirementId: string): Promise<void>;

  updateDocument(
    projectId: string,
    patch: Partial<Pick<ProjectDocument, 'overview' | 'scope' | 'timeline' | 'budget' | 'customNotes'>>
  ): Promise<void>;
}

function toIsoString(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function sanitizeMeta(meta: Source['meta'] | undefined): Source['meta'] {
  const clean: Source['meta'] = {};
  if (!meta) return clean;
  if (meta.fileName !== undefined) clean.fileName = meta.fileName;
  if (meta.fileSize !== undefined) clean.fileSize = meta.fileSize;
  if (meta.duration !== undefined) clean.duration = meta.duration;
  if (meta.pages !== undefined) clean.pages = meta.pages;
  if (meta.channel !== undefined) clean.channel = meta.channel;
  if (meta.sourceLabel !== undefined) clean.sourceLabel = meta.sourceLabel;
  if (meta.errorMessage !== undefined) clean.errorMessage = meta.errorMessage;
  return clean;
}

/**
 * Cloud Firestore implementation of IBriefReadyStore.
 */
export class FirestoreBriefReadyStore implements IBriefReadyStore {
  readonly mode = 'firestore' as const;
  private readonly ownerId: string;

  constructor(ownerId: string) {
    this.ownerId = ownerId;
  }

  private getDb() {
    if (!db) {
      throw new Error('Cloud Firestore is not initialized.');
    }
    return db;
  }

  async getOrCreateWorkspaceProfile(user: WorkspaceUserSeed): Promise<WorkspaceProfile> {
    const firestore = this.getDb();
    const profilePath = `users/${this.ownerId}/workspace/main`;
    const ref = doc(firestore, profilePath);

    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data();
        const fallback = buildNewUserWorkspaceProfile({ ...user, uid: this.ownerId });
        const workspaceName =
          typeof data.workspaceName === 'string' && data.workspaceName.trim().length > 0
            ? data.workspaceName.trim().slice(0, SCHEMA_LIMITS.workspaceNameMax)
            : fallback.workspaceName;
        const workspaceMode: WorkspaceMode =
          data.workspaceMode === 'freelancer' ? 'freelancer' : 'company';
        const rawSettings =
          data.settings && typeof data.settings === 'object'
            ? (data.settings as Partial<WorkspaceProfile['settings']>)
            : {};
        const defaultSettings = buildDefaultWorkspaceSettings(workspaceName);
        const settings = sanitizeWorkspaceSettings({
          workspaceName:
            typeof rawSettings.workspaceName === 'string' && rawSettings.workspaceName.trim()
              ? rawSettings.workspaceName
              : workspaceName,
          currency: rawSettings.currency ?? defaultSettings.currency,
          dateFormat: rawSettings.dateFormat ?? defaultSettings.dateFormat,
          defaultSections: Array.isArray(rawSettings.defaultSections)
            ? rawSettings.defaultSections
            : defaultSettings.defaultSections,
          companyName:
            typeof rawSettings.companyName === 'string' && rawSettings.companyName.trim()
              ? rawSettings.companyName
              : defaultSettings.companyName,
          unresolvedLabel:
            typeof rawSettings.unresolvedLabel === 'string' && rawSettings.unresolvedLabel.trim()
              ? rawSettings.unresolvedLabel
              : defaultSettings.unresolvedLabel,
          footerText:
            typeof rawSettings.footerText === 'string'
              ? rawSettings.footerText
              : defaultSettings.footerText,
        });
        const rawMembers = Array.isArray(data.teamMembers)
          ? sanitizeTeamMembers(data.teamMembers as StudioMember[])
          : [];
        const teamMembers = rawMembers.length > 0 ? rawMembers : fallback.teamMembers;
        const studioRoles = Array.isArray(data.studioRoles)
          ? sanitizeStudioRoles(data.studioRoles as string[])
          : [...DEFAULT_STUDIO_ROLES];

        return {
          ownerId: this.ownerId,
          workspaceName,
          workspaceMode,
          settings,
          teamMembers,
          studioRoles,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      }

      const initial = buildNewUserWorkspaceProfile({ ...user, uid: this.ownerId });
      const cleanSettings = sanitizeWorkspaceSettings(initial.settings);
      const cleanMembers = sanitizeTeamMembers(initial.teamMembers);
      const cleanRoles = sanitizeStudioRoles(initial.studioRoles);

      await setDoc(ref, {
        ownerId: this.ownerId,
        workspaceName: cleanSettings.workspaceName,
        workspaceMode: initial.workspaceMode,
        settings: cleanSettings,
        teamMembers: cleanMembers,
        studioRoles: cleanRoles,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return {
        ...initial,
        workspaceName: cleanSettings.workspaceName,
        settings: cleanSettings,
        teamMembers: cleanMembers,
        studioRoles: cleanRoles,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, profilePath);
    }
  }

  async updateWorkspaceProfile(patch: UpdateWorkspaceProfileInput): Promise<void> {
    const firestore = this.getDb();
    const profilePath = `users/${this.ownerId}/workspace/main`;
    const cleanPatch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };

    if (patch.workspaceName !== undefined) {
      const trimmed = patch.workspaceName.trim().slice(0, SCHEMA_LIMITS.workspaceNameMax);
      if (!trimmed) {
        throw new Error('Workspace name is required.');
      }
      cleanPatch.workspaceName = trimmed;
    }
    if (patch.workspaceMode !== undefined) {
      cleanPatch.workspaceMode = patch.workspaceMode === 'freelancer' ? 'freelancer' : 'company';
    }
    if (patch.settings !== undefined) {
      const cleanSettings = sanitizeWorkspaceSettings(patch.settings);
      cleanPatch.settings = cleanSettings;
      if (cleanPatch.workspaceName === undefined) {
        cleanPatch.workspaceName = cleanSettings.workspaceName;
      }
    }
    if (patch.teamMembers !== undefined) {
      const cleanMembers = sanitizeTeamMembers(patch.teamMembers);
      if (cleanMembers.length === 0) {
        throw new Error('Workspace must have at least one team member.');
      }
      cleanPatch.teamMembers = cleanMembers;
    }
    if (patch.studioRoles !== undefined) {
      cleanPatch.studioRoles = sanitizeStudioRoles(patch.studioRoles);
    }

    try {
      await updateDoc(doc(firestore, profilePath), cleanPatch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, profilePath);
    }
  }

  private async syncProjectCounts(projectId: string): Promise<void> {
    const firestore = this.getDb();
    const sourcesPath = `projects/${projectId}/sources`;
    const reqsPath = `projects/${projectId}/requirements`;
    const projectPath = `projects/${projectId}`;

    try {
      const [srcSnap, reqSnap] = await Promise.all([
        getDocs(
          query(collection(firestore, sourcesPath), where('ownerId', '==', this.ownerId), limit(500))
        ),
        getDocs(
          query(collection(firestore, reqsPath), where('ownerId', '==', this.ownerId), limit(500))
        ),
      ]);

      let confirmedCount = 0;
      let unclearCount = 0;
      let missingCount = 0;
      reqSnap.forEach((d) => {
        const cat = d.data().category;
        if (cat === 'confirmed') confirmedCount += 1;
        else if (cat === 'unclear') unclearCount += 1;
        else if (cat === 'missing') missingCount += 1;
      });

      await updateDoc(doc(firestore, projectPath), {
        sourceCount: srcSnap.size,
        confirmedCount,
        unclearCount,
        missingCount,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, projectPath);
    }
  }

  async listProjects(): Promise<Project[]> {
    const firestore = this.getDb();
    const path = 'projects';
    try {
      const q = query(
        collection(firestore, path),
        where('ownerId', '==', this.ownerId),
        limit(100)
      );
      const snap = await getDocs(q);
      const projects: Project[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id ?? d.id),
          workspaceName: String(data.workspaceName ?? DEFAULT_WORKSPACE_NAME),
          workspaceMode: data.workspaceMode === 'freelancer' ? 'freelancer' : 'company',
          name: String(data.name ?? ''),
          clientName: String(data.clientName ?? ''),
          description: String(data.description ?? ''),
          status: data.status === 'draft' || data.status === 'archived' ? data.status : 'active',
          sourceCount: Number(data.sourceCount ?? 0),
          confirmedCount: Number(data.confirmedCount ?? 0),
          unclearCount: Number(data.unclearCount ?? 0),
          missingCount: Number(data.missingCount ?? 0),
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }

  async getProjectBundle(projectId: string): Promise<ProjectBundle | null> {
    const firestore = this.getDb();
    const projectPath = `projects/${projectId}`;
    try {
      const projectSnap = await getDoc(doc(firestore, projectPath));
      if (!projectSnap.exists()) return null;
      const pData = projectSnap.data();

      const [srcSnap, secSnap, reqSnap, docSnap] = await Promise.all([
        getDocs(
          query(
            collection(firestore, `${projectPath}/sources`),
            where('ownerId', '==', this.ownerId),
            limit(500)
          )
        ),
        getDocs(
          query(
            collection(firestore, `${projectPath}/sections`),
            where('ownerId', '==', this.ownerId),
            limit(200)
          )
        ),
        getDocs(
          query(
            collection(firestore, `${projectPath}/requirements`),
            where('ownerId', '==', this.ownerId),
            limit(500)
          )
        ),
        getDoc(doc(firestore, `${projectPath}/documents/main`)),
      ]);

      const sources: Source[] = srcSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            projectId,
            type: data.type,
            name: String(data.name ?? ''),
            status: data.status,
            text: String(data.text ?? ''),
            meta: sanitizeMeta(data.meta),
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        })
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

      const sections: Section[] = secSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            projectId,
            name: String(data.name ?? ''),
            order: Number(data.order ?? 0),
            assigneeId: data.assigneeId ?? null,
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        })
        .sort((a, b) => a.order - b.order);

      const requirements: Requirement[] = reqSnap.docs
        .map((d) => {
          const data = d.data();
          const checks =
            'checks' in data
              ? data.checks === null
                ? null
                : sanitizeRequirementChecks(data.checks)
              : undefined;
          return {
            id: String(data.id ?? d.id),
            projectId,
            title: String(data.title ?? ''),
            description: String(data.description ?? ''),
            category: data.category,
            sourceId: data.sourceId ?? null,
            location: data.location ?? null,
            quote: data.quote ?? null,
            quoteVerified: Boolean(data.quoteVerified),
            decisionNeeded: data.decisionNeeded ?? null,
            questionForClient: data.questionForClient ?? null,
            sectionId: data.sectionId ?? null,
            assigneeId: data.assigneeId ?? null,
            origin: (data.origin === 'manual' ? 'manual' : 'ai') as Requirement['origin'],
            reviewed: Boolean(data.reviewed),
            completed: Boolean(data.completed),
            clientConfirmed: (data.clientConfirmed ?? 'not_sent') as Requirement['clientConfirmed'],
            ...(checks !== undefined ? { checks } : {}),
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        })
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

      const now = new Date().toISOString();
      const docData = docSnap.exists() ? docSnap.data() : null;
      const document: ProjectDocument = docData
        ? {
            id: String(docData.id ?? 'main'),
            projectId,
            overview: String(docData.overview ?? ''),
            scope: String(docData.scope ?? ''),
            timeline: String(docData.timeline ?? 'To be confirmed'),
            budget: String(docData.budget ?? 'To be confirmed'),
            customNotes: String(docData.customNotes ?? ''),
            createdAt: toIsoString(docData.createdAt),
            updatedAt: toIsoString(docData.updatedAt),
          }
        : {
            id: 'main',
            projectId,
            overview: 'To be confirmed',
            scope: 'Requirements confirmed so far cover no items yet.',
            timeline: 'To be confirmed',
            budget: 'To be confirmed',
            customNotes: '',
            createdAt: now,
            updatedAt: now,
          };

      const project: Project = {
        id: String(pData.id ?? projectId),
        workspaceName: String(pData.workspaceName ?? DEFAULT_WORKSPACE_NAME),
        workspaceMode: pData.workspaceMode === 'freelancer' ? 'freelancer' : 'company',
        name: String(pData.name ?? ''),
        clientName: String(pData.clientName ?? ''),
        description: String(pData.description ?? ''),
        status: pData.status === 'draft' || pData.status === 'archived' ? pData.status : 'active',
        sourceCount: sources.length,
        confirmedCount: requirements.filter((r) => r.category === 'confirmed').length,
        unclearCount: requirements.filter((r) => r.category === 'unclear').length,
        missingCount: requirements.filter((r) => r.category === 'missing').length,
        createdAt: toIsoString(pData.createdAt),
        updatedAt: toIsoString(pData.updatedAt),
      };

      return { project, sources, sections, requirements, document };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, projectPath);
    }
  }

  async createProject(input: CreateProjectInput): Promise<ProjectBundle> {
    const err = validateProjectInput(input);
    if (err) throw new Error(err);

    const firestore = this.getDb();
    const projectId = generateSafeId('proj');
    const projectPath = `projects/${projectId}`;
    const now = new Date().toISOString();

    const defaultSectionNames =
      input.defaultSections && input.defaultSections.length > 0
        ? input.defaultSections.map((s) => s.trim()).filter(Boolean)
        : ['Designer', 'Frontend', 'Backend', 'Other'];
    const sections: Section[] = defaultSectionNames.map((name, idx) => ({
      id: generateSafeId('sec'),
      projectId,
      name,
      order: idx,
      assigneeId: null,
      createdAt: now,
      updatedAt: now,
    }));

    const document: ProjectDocument = {
      id: 'main',
      projectId,
      overview: input.description.trim() || 'To be confirmed',
      scope: 'Requirements confirmed so far cover no confirmed items yet.',
      timeline: 'To be confirmed',
      budget: 'To be confirmed',
      customNotes: '',
      createdAt: now,
      updatedAt: now,
    };

    const workspaceName =
      input.workspaceName?.trim().slice(0, SCHEMA_LIMITS.workspaceNameMax) || DEFAULT_WORKSPACE_NAME;

    try {
      // Create parent project doc first so subcollection Master Gate rules see parent existence
      await setDoc(doc(firestore, projectPath), {
        id: projectId,
        ownerId: this.ownerId,
        workspaceName,
        workspaceMode: input.workspaceMode,
        name: input.name.trim(),
        clientName: input.clientName.trim(),
        description: input.description.trim(),
        status: 'draft',
        sourceCount: 0,
        confirmedCount: 0,
        unclearCount: 0,
        missingCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const batch = writeBatch(firestore);
      for (const sec of sections) {
        batch.set(doc(firestore, `${projectPath}/sections/${sec.id}`), {
          id: sec.id,
          projectId,
          ownerId: this.ownerId,
          name: sec.name,
          order: sec.order,
          assigneeId: sec.assigneeId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(doc(firestore, `${projectPath}/documents/main`), {
        id: 'main',
        projectId,
        ownerId: this.ownerId,
        overview: document.overview,
        scope: document.scope,
        timeline: document.timeline,
        budget: document.budget,
        customNotes: document.customNotes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, projectPath);
    }

    return {
      project: {
        id: projectId,
        workspaceName,
        workspaceMode: input.workspaceMode,
        name: input.name.trim(),
        clientName: input.clientName.trim(),
        description: input.description.trim(),
        status: 'draft',
        sourceCount: 0,
        confirmedCount: 0,
        unclearCount: 0,
        missingCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      sources: [],
      sections,
      requirements: [],
      document,
    };
  }

  async updateProject(
    projectId: string,
    patch: Partial<Pick<Project, 'name' | 'clientName' | 'description' | 'workspaceMode' | 'status'>>
  ): Promise<void> {
    const firestore = this.getDb();
    const projectPath = `projects/${projectId}`;
    try {
      await updateDoc(doc(firestore, projectPath), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, projectPath);
    }
  }

  async deleteProject(projectId: string): Promise<void> {
    const firestore = this.getDb();
    const projectPath = `projects/${projectId}`;
    try {
      const [srcSnap, secSnap, reqSnap, docSnap] = await Promise.all([
        getDocs(
          query(collection(firestore, `${projectPath}/sources`), where('ownerId', '==', this.ownerId), limit(500))
        ),
        getDocs(
          query(collection(firestore, `${projectPath}/sections`), where('ownerId', '==', this.ownerId), limit(200))
        ),
        getDocs(
          query(
            collection(firestore, `${projectPath}/requirements`),
            where('ownerId', '==', this.ownerId),
            limit(500)
          )
        ),
        getDocs(
          query(collection(firestore, `${projectPath}/documents`), where('ownerId', '==', this.ownerId), limit(20))
        ),
      ]);

      const batch = writeBatch(firestore);
      srcSnap.forEach((d) => batch.delete(d.ref));
      secSnap.forEach((d) => batch.delete(d.ref));
      reqSnap.forEach((d) => batch.delete(d.ref));
      docSnap.forEach((d) => batch.delete(d.ref));
      batch.delete(doc(firestore, projectPath));
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, projectPath);
    }
  }

  async loadSampleProject(
    workspaceMode: WorkspaceMode,
    options?: { workspaceName?: string; ownerAssigneeId?: string }
  ): Promise<ProjectBundle> {
    const firestore = this.getDb();
    const bundle = createMeridianSampleBundle(workspaceMode, options);
    const projectId = bundle.project.id;
    const projectPath = `projects/${projectId}`;

    try {
      // Parent first for Master Gate rules
      await setDoc(doc(firestore, projectPath), {
        id: bundle.project.id,
        ownerId: this.ownerId,
        workspaceName: bundle.project.workspaceName,
        workspaceMode: bundle.project.workspaceMode,
        name: bundle.project.name,
        clientName: bundle.project.clientName,
        description: bundle.project.description,
        status: bundle.project.status,
        sourceCount: bundle.project.sourceCount,
        confirmedCount: bundle.project.confirmedCount,
        unclearCount: bundle.project.unclearCount,
        missingCount: bundle.project.missingCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const batch = writeBatch(firestore);
      for (const src of bundle.sources) {
        batch.set(doc(firestore, `${projectPath}/sources/${src.id}`), {
          id: src.id,
          projectId,
          ownerId: this.ownerId,
          type: src.type,
          name: src.name,
          status: src.status,
          text: src.text,
          meta: sanitizeMeta(src.meta),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      for (const sec of bundle.sections) {
        batch.set(doc(firestore, `${projectPath}/sections/${sec.id}`), {
          id: sec.id,
          projectId,
          ownerId: this.ownerId,
          name: sec.name,
          order: sec.order,
          assigneeId: sec.assigneeId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      for (const req of bundle.requirements) {
        batch.set(doc(firestore, `${projectPath}/requirements/${req.id}`), {
          id: req.id,
          projectId,
          ownerId: this.ownerId,
          title: req.title,
          description: req.description,
          category: req.category,
          sourceId: req.sourceId,
          location: req.location,
          quote: req.quote,
          quoteVerified: req.quoteVerified,
          decisionNeeded: req.decisionNeeded,
          questionForClient: req.questionForClient,
          sectionId: req.sectionId,
          assigneeId: req.assigneeId,
          origin: req.origin,
          reviewed: req.reviewed,
          completed: req.completed,
          clientConfirmed: req.clientConfirmed,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(doc(firestore, `${projectPath}/documents/main`), {
        id: 'main',
        projectId,
        ownerId: this.ownerId,
        overview: bundle.document.overview,
        scope: bundle.document.scope,
        timeline: bundle.document.timeline,
        budget: bundle.document.budget,
        customNotes: bundle.document.customNotes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      return bundle;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, projectPath);
    }
  }

  async addSource(projectId: string, input: CreateSourceInput): Promise<Source> {
    const err = validateSourceInput(input);
    if (err) throw new Error(err);

    const firestore = this.getDb();
    const id = generateSafeId('src');
    const path = `projects/${projectId}/sources/${id}`;
    const now = new Date().toISOString();
    const cleanMeta = sanitizeMeta(input.meta);

    try {
      await setDoc(doc(firestore, path), {
        id,
        projectId,
        ownerId: this.ownerId,
        type: input.type,
        name: input.name.trim(),
        status: input.status,
        text: input.text,
        meta: cleanMeta,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await this.syncProjectCounts(projectId);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }

    return {
      id,
      projectId,
      type: input.type,
      name: input.name.trim(),
      status: input.status,
      text: input.text,
      meta: cleanMeta,
      createdAt: now,
      updatedAt: now,
    };
  }

  async updateSource(
    projectId: string,
    sourceId: string,
    patch: Partial<Pick<Source, 'name' | 'text' | 'status' | 'meta'>>
  ): Promise<void> {
    const firestore = this.getDb();
    const path = `projects/${projectId}/sources/${sourceId}`;
    const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.name !== undefined) cleanPatch.name = patch.name.trim();
    if (patch.text !== undefined) cleanPatch.text = patch.text;
    if (patch.status !== undefined) cleanPatch.status = patch.status;
    if (patch.meta !== undefined) cleanPatch.meta = sanitizeMeta(patch.meta);

    try {
      await updateDoc(doc(firestore, path), cleanPatch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async deleteSource(projectId: string, sourceId: string): Promise<void> {
    const firestore = this.getDb();
    const path = `projects/${projectId}/sources/${sourceId}`;
    try {
      await deleteDoc(doc(firestore, path));
      await this.syncProjectCounts(projectId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  async addSection(
    projectId: string,
    input: { name: string; order: number; assigneeId: string | null }
  ): Promise<Section> {
    const err = validateSectionName(input.name);
    if (err) throw new Error(err);

    const firestore = this.getDb();
    const id = generateSafeId('sec');
    const path = `projects/${projectId}/sections/${id}`;
    const now = new Date().toISOString();

    try {
      await setDoc(doc(firestore, path), {
        id,
        projectId,
        ownerId: this.ownerId,
        name: input.name.trim(),
        order: input.order,
        assigneeId: input.assigneeId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }

    return {
      id,
      projectId,
      name: input.name.trim(),
      order: input.order,
      assigneeId: input.assigneeId,
      createdAt: now,
      updatedAt: now,
    };
  }

  async updateSection(
    projectId: string,
    sectionId: string,
    patch: Partial<Pick<Section, 'name' | 'order' | 'assigneeId'>>
  ): Promise<void> {
    if (patch.name !== undefined) {
      const err = validateSectionName(patch.name);
      if (err) throw new Error(err);
    }
    const firestore = this.getDb();
    const path = `projects/${projectId}/sections/${sectionId}`;
    const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.name !== undefined) cleanPatch.name = patch.name.trim();
    if (patch.order !== undefined) cleanPatch.order = patch.order;
    if (patch.assigneeId !== undefined) cleanPatch.assigneeId = patch.assigneeId;

    try {
      await updateDoc(doc(firestore, path), cleanPatch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async reorderSections(projectId: string, orderedSectionIds: string[]): Promise<void> {
    const firestore = this.getDb();
    const path = `projects/${projectId}/sections`;
    try {
      const batch = writeBatch(firestore);
      orderedSectionIds.forEach((secId, index) => {
        batch.update(doc(firestore, `${path}/${secId}`), {
          order: index,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async deleteSection(projectId: string, sectionId: string): Promise<void> {
    const firestore = this.getDb();
    const secPath = `projects/${projectId}/sections/${sectionId}`;
    const reqsPath = `projects/${projectId}/requirements`;
    try {
      const reqSnap = await getDocs(
        query(
          collection(firestore, reqsPath),
          where('ownerId', '==', this.ownerId),
          where('sectionId', '==', sectionId),
          limit(500)
        )
      );
      const batch = writeBatch(firestore);
      reqSnap.forEach((d) => {
        batch.update(d.ref, {
          sectionId: null,
          updatedAt: serverTimestamp(),
        });
      });
      batch.delete(doc(firestore, secPath));
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, secPath);
    }
  }

  async addRequirement(projectId: string, input: CreateRequirementInput): Promise<Requirement> {
    const cleanChecks =
      input.checks === undefined
        ? undefined
        : input.checks === null
          ? null
          : sanitizeRequirementChecks(input.checks);
    const normalized: CreateRequirementInput = {
      ...input,
      title: input.title.trim(),
      description: input.description.trim(),
      quote: input.category === 'missing' ? null : input.quote,
      sourceId: input.category === 'missing' ? null : input.sourceId,
      location: input.category === 'missing' ? null : input.location,
      quoteVerified: input.category === 'missing' ? false : input.quoteVerified,
      completed: input.reviewed ? input.completed : false,
      clientConfirmed: 'not_sent',
      ...(cleanChecks !== undefined ? { checks: cleanChecks } : {}),
    };
    const err = validateRequirementInput(normalized);
    if (err) throw new Error(err);

    const firestore = this.getDb();
    const id = generateSafeId('req');
    const path = `projects/${projectId}/requirements/${id}`;
    const now = new Date().toISOString();

    const docPayload: Record<string, unknown> = {
      id,
      projectId,
      ownerId: this.ownerId,
      title: normalized.title,
      description: normalized.description,
      category: normalized.category,
      sourceId: normalized.sourceId,
      location: normalized.location,
      quote: normalized.quote,
      quoteVerified: normalized.quoteVerified,
      decisionNeeded: normalized.decisionNeeded,
      questionForClient: normalized.questionForClient,
      sectionId: normalized.sectionId,
      assigneeId: normalized.assigneeId,
      origin: normalized.origin,
      reviewed: normalized.reviewed,
      completed: normalized.completed,
      clientConfirmed: normalized.clientConfirmed,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanChecks !== undefined) {
      docPayload.checks = cleanChecks;
    }

    try {
      await setDoc(doc(firestore, path), docPayload);
      await this.syncProjectCounts(projectId);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }

    return {
      id,
      projectId,
      ...normalized,
      createdAt: now,
      updatedAt: now,
    };
  }

  async updateRequirement(
    projectId: string,
    requirementId: string,
    patch: UpdateRequirementInput
  ): Promise<void> {
    const normalized: UpdateRequirementInput = { ...patch };
    if (normalized.title !== undefined) normalized.title = normalized.title.trim();
    if (normalized.description !== undefined) normalized.description = normalized.description.trim();
    if (normalized.reviewed === false) {
      normalized.completed = false;
    }
    if (normalized.category === 'missing') {
      normalized.quote = null;
      normalized.sourceId = null;
      normalized.location = null;
      normalized.quoteVerified = false;
    }
    if (normalized.checks !== undefined) {
      normalized.checks =
        normalized.checks === null ? null : sanitizeRequirementChecks(normalized.checks);
    }

    const err = validateRequirementInput(normalized);
    if (err) throw new Error(err);

    const firestore = this.getDb();
    const path = `projects/${projectId}/requirements/${requirementId}`;
    try {
      await updateDoc(doc(firestore, path), {
        ...normalized,
        updatedAt: serverTimestamp(),
      });
      if (normalized.category !== undefined) {
        await this.syncProjectCounts(projectId);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async deleteRequirement(projectId: string, requirementId: string): Promise<void> {
    const firestore = this.getDb();
    const path = `projects/${projectId}/requirements/${requirementId}`;
    try {
      await deleteDoc(doc(firestore, path));
      await this.syncProjectCounts(projectId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  async updateDocument(
    projectId: string,
    patch: Partial<Pick<ProjectDocument, 'overview' | 'scope' | 'timeline' | 'budget' | 'customNotes'>>
  ): Promise<void> {
    const err = validateDocumentPatch(patch);
    if (err) throw new Error(err);

    const firestore = this.getDb();
    const path = `projects/${projectId}/documents/main`;
    try {
      await updateDoc(doc(firestore, path), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

/**
 * In-memory fallback implementation behind the exact same IBriefReadyStore interface.
 * Used if Firebase cannot be enabled or when running in temporary local session mode.
 */
export class InMemoryBriefReadyStore implements IBriefReadyStore {
  readonly mode = 'memory' as const;
  private bundles = new Map<string, ProjectBundle>();
  private profile: WorkspaceProfile = buildDemoWorkspaceProfile();

  private clone<T>(data: T): T {
    return JSON.parse(JSON.stringify(data));
  }

  async getOrCreateWorkspaceProfile(_user: WorkspaceUserSeed): Promise<WorkspaceProfile> {
    return this.clone(this.profile);
  }

  async updateWorkspaceProfile(patch: UpdateWorkspaceProfileInput): Promise<void> {
    const now = new Date().toISOString();
    const nextSettings = patch.settings
      ? sanitizeWorkspaceSettings(patch.settings)
      : this.profile.settings;
    const nextWorkspaceName =
      patch.workspaceName !== undefined
        ? patch.workspaceName.trim().slice(0, SCHEMA_LIMITS.workspaceNameMax) ||
          this.profile.workspaceName
        : nextSettings.workspaceName;
    this.profile = {
      ...this.profile,
      workspaceName: nextWorkspaceName,
      workspaceMode: patch.workspaceMode ?? this.profile.workspaceMode,
      settings: {
        ...nextSettings,
        workspaceName: nextWorkspaceName,
      },
      teamMembers: patch.teamMembers
        ? sanitizeTeamMembers(patch.teamMembers)
        : this.profile.teamMembers,
      studioRoles: patch.studioRoles
        ? sanitizeStudioRoles(patch.studioRoles)
        : this.profile.studioRoles,
      updatedAt: now,
    };
  }

  private recomputeCounts(bundle: ProjectBundle) {
    bundle.project.sourceCount = bundle.sources.length;
    bundle.project.confirmedCount = bundle.requirements.filter((r) => r.category === 'confirmed').length;
    bundle.project.unclearCount = bundle.requirements.filter((r) => r.category === 'unclear').length;
    bundle.project.missingCount = bundle.requirements.filter((r) => r.category === 'missing').length;
    bundle.project.updatedAt = new Date().toISOString();
  }

  async listProjects(): Promise<Project[]> {
    return Array.from(this.bundles.values())
      .map((b) => this.clone(b.project))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getProjectBundle(projectId: string): Promise<ProjectBundle | null> {
    const found = this.bundles.get(projectId);
    return found ? this.clone(found) : null;
  }

  async createProject(input: CreateProjectInput): Promise<ProjectBundle> {
    const err = validateProjectInput(input);
    if (err) throw new Error(err);

    const projectId = generateSafeId('proj');
    const now = new Date().toISOString();
    const defaultSectionNames =
      input.defaultSections && input.defaultSections.length > 0
        ? input.defaultSections.map((s) => s.trim()).filter(Boolean)
        : ['Designer', 'Frontend', 'Backend', 'Other'];
    const sections: Section[] = defaultSectionNames.map((name, order) => ({
      id: generateSafeId('sec'),
      projectId,
      name,
      order,
      assigneeId: null,
      createdAt: now,
      updatedAt: now,
    }));

    const bundle: ProjectBundle = {
      project: {
        id: projectId,
        workspaceName:
          input.workspaceName?.trim().slice(0, SCHEMA_LIMITS.workspaceNameMax) ||
          this.profile.workspaceName,
        workspaceMode: input.workspaceMode,
        name: input.name.trim(),
        clientName: input.clientName.trim(),
        description: input.description.trim(),
        status: 'draft',
        sourceCount: 0,
        confirmedCount: 0,
        unclearCount: 0,
        missingCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      sources: [],
      sections,
      requirements: [],
      document: {
        id: 'main',
        projectId,
        overview: input.description.trim() || 'To be confirmed',
        scope: 'Requirements confirmed so far cover no confirmed items yet.',
        timeline: 'To be confirmed',
        budget: 'To be confirmed',
        customNotes: '',
        createdAt: now,
        updatedAt: now,
      },
    };
    this.bundles.set(projectId, bundle);
    return this.clone(bundle);
  }

  async updateProject(
    projectId: string,
    patch: Partial<Pick<Project, 'name' | 'clientName' | 'description' | 'workspaceMode' | 'status'>>
  ): Promise<void> {
    const b = this.bundles.get(projectId);
    if (!b) throw new Error('Project not found.');
    b.project = { ...b.project, ...patch, updatedAt: new Date().toISOString() };
  }

  async deleteProject(projectId: string): Promise<void> {
    this.bundles.delete(projectId);
  }

  async loadSampleProject(
    workspaceMode: WorkspaceMode,
    options?: { workspaceName?: string; ownerAssigneeId?: string }
  ): Promise<ProjectBundle> {
    const bundle = createMeridianSampleBundle(workspaceMode, {
      workspaceName: options?.workspaceName ?? this.profile.workspaceName,
      ownerAssigneeId: options?.ownerAssigneeId ?? 'mem_elena',
    });
    this.bundles.set(bundle.project.id, bundle);
    return this.clone(bundle);
  }

  async addSource(projectId: string, input: CreateSourceInput): Promise<Source> {
    const err = validateSourceInput(input);
    if (err) throw new Error(err);
    const b = this.bundles.get(projectId);
    if (!b) throw new Error('Project not found.');
    const now = new Date().toISOString();
    const src: Source = {
      id: generateSafeId('src'),
      projectId,
      type: input.type,
      name: input.name.trim(),
      status: input.status,
      text: input.text,
      meta: sanitizeMeta(input.meta),
      createdAt: now,
      updatedAt: now,
    };
    b.sources.push(src);
    this.recomputeCounts(b);
    return this.clone(src);
  }

  async updateSource(
    projectId: string,
    sourceId: string,
    patch: Partial<Pick<Source, 'name' | 'text' | 'status' | 'meta'>>
  ): Promise<void> {
    const b = this.bundles.get(projectId);
    if (!b) throw new Error('Project not found.');
    b.sources = b.sources.map((s) =>
      s.id === sourceId
        ? { ...s, ...patch, updatedAt: new Date().toISOString() }
        : s
    );
  }

  async deleteSource(projectId: string, sourceId: string): Promise<void> {
    const b = this.bundles.get(projectId);
    if (!b) throw new Error('Project not found.');
    b.sources = b.sources.filter((s) => s.id !== sourceId);
    this.recomputeCounts(b);
  }

  async addSection(
    projectId: string,
    input: { name: string; order: number; assigneeId: string | null }
  ): Promise<Section> {
    const err = validateSectionName(input.name);
    if (err) throw new Error(err);
    const b = this.bundles.get(projectId);
    if (!b) throw new Error('Project not found.');
    const now = new Date().toISOString();
    const sec: Section = {
      id: generateSafeId('sec'),
      projectId,
      name: input.name.trim(),
      order: input.order,
      assigneeId: input.assigneeId,
      createdAt: now,
      updatedAt: now,
    };
    b.sections.push(sec);
    return this.clone(sec);
  }

  async updateSection(
    projectId: string,
    sectionId: string,
    patch: Partial<Pick<Section, 'name' | 'order' | 'assigneeId'>>
  ): Promise<void> {
    if (patch.name !== undefined) {
      const err = validateSectionName(patch.name);
      if (err) throw new Error(err);
    }
    const b = this.bundles.get(projectId);
    if (!b) throw new Error('Project not found.');
    b.sections = b.sections.map((s) =>
      s.id === sectionId
        ? { ...s, ...patch, name: patch.name ? patch.name.trim() : s.name, updatedAt: new Date().toISOString() }
        : s
    );
  }

  async reorderSections(projectId: string, orderedSectionIds: string[]): Promise<void> {
    const b = this.bundles.get(projectId);
    if (!b) throw new Error('Project not found.');
    const orderMap = new Map(orderedSectionIds.map((id, i) => [id, i]));
    b.sections = b.sections
      .map((s) => ({
        ...s,
        order: orderMap.get(s.id) ?? s.order,
        updatedAt: new Date().toISOString(),
      }))
      .sort((a, bSec) => a.order - bSec.order);
  }

  async deleteSection(projectId: string, sectionId: string): Promise<void> {
    const b = this.bundles.get(projectId);
    if (!b) throw new Error('Project not found.');
    b.sections = b.sections.filter((s) => s.id !== sectionId);
    b.requirements = b.requirements.map((r) =>
      r.sectionId === sectionId ? { ...r, sectionId: null, updatedAt: new Date().toISOString() } : r
    );
  }

  async addRequirement(projectId: string, input: CreateRequirementInput): Promise<Requirement> {
    const cleanChecks =
      input.checks === undefined
        ? undefined
        : input.checks === null
          ? null
          : sanitizeRequirementChecks(input.checks);
    const normalized: CreateRequirementInput = {
      ...input,
      title: input.title.trim(),
      description: input.description.trim(),
      quote: input.category === 'missing' ? null : input.quote,
      sourceId: input.category === 'missing' ? null : input.sourceId,
      location: input.category === 'missing' ? null : input.location,
      quoteVerified: input.category === 'missing' ? false : input.quoteVerified,
      completed: input.reviewed ? input.completed : false,
      clientConfirmed: 'not_sent',
      ...(cleanChecks !== undefined ? { checks: cleanChecks } : {}),
    };
    const err = validateRequirementInput(normalized);
    if (err) throw new Error(err);
    const b = this.bundles.get(projectId);
    if (!b) throw new Error('Project not found.');
    const now = new Date().toISOString();
    const req: Requirement = {
      id: generateSafeId('req'),
      projectId,
      ...normalized,
      createdAt: now,
      updatedAt: now,
    };
    b.requirements.push(req);
    this.recomputeCounts(b);
    return this.clone(req);
  }

  async updateRequirement(
    projectId: string,
    requirementId: string,
    patch: UpdateRequirementInput
  ): Promise<void> {
    const normalized: UpdateRequirementInput = { ...patch };
    if (normalized.reviewed === false) normalized.completed = false;
    if (normalized.category === 'missing') {
      normalized.quote = null;
      normalized.sourceId = null;
      normalized.location = null;
      normalized.quoteVerified = false;
    }
    if (normalized.checks !== undefined) {
      normalized.checks =
        normalized.checks === null ? null : sanitizeRequirementChecks(normalized.checks);
    }
    const err = validateRequirementInput(normalized);
    if (err) throw new Error(err);
    const b = this.bundles.get(projectId);
    if (!b) throw new Error('Project not found.');
    b.requirements = b.requirements.map((r) =>
      r.id === requirementId ? { ...r, ...normalized, updatedAt: new Date().toISOString() } : r
    );
    this.recomputeCounts(b);
  }

  async deleteRequirement(projectId: string, requirementId: string): Promise<void> {
    const b = this.bundles.get(projectId);
    if (!b) throw new Error('Project not found.');
    b.requirements = b.requirements.filter((r) => r.id !== requirementId);
    this.recomputeCounts(b);
  }

  async updateDocument(
    projectId: string,
    patch: Partial<Pick<ProjectDocument, 'overview' | 'scope' | 'timeline' | 'budget' | 'customNotes'>>
  ): Promise<void> {
    const err = validateDocumentPatch(patch);
    if (err) throw new Error(err);
    const b = this.bundles.get(projectId);
    if (!b) throw new Error('Project not found.');
    b.document = { ...b.document, ...patch, updatedAt: new Date().toISOString() };
  }
}

export function createStore(ownerId: string | null): IBriefReadyStore {
  if (ownerId && db) {
    return new FirestoreBriefReadyStore(ownerId);
  }
  return new InMemoryBriefReadyStore();
}
