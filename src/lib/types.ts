/**
 * Demo-only workspace name — used ONLY for the temporary in-memory demo session
 * and sample project fallback. Never used for signed-in Google accounts.
 */
export const FIXED_WORKSPACE_NAME = 'Vance Studio';

export const DEFAULT_WORKSPACE_NAME = 'My Workspace';

export type WorkspaceMode = 'company' | 'freelancer';
export type ProjectStatus = 'active' | 'draft' | 'archived';

export type SourceType = 'text' | 'file' | 'audio' | 'video' | 'transcript';
export type SourceStatus = 'uploaded' | 'processing' | 'ready' | 'failed';

/**
 * Strictly separated requirement state fields — never merge these four concepts:
 * 1. category: extraction category ("confirmed" | "unclear" | "missing") — never implies client approval
 * 2. reviewed: human verified the extraction
 * 3. completed: work done (checkbox disabled until reviewed === true)
 * 4. clientConfirmed: client sign-off status (only "not_sent" is displayed in this build)
 */
export type RequirementCategory = 'confirmed' | 'unclear' | 'missing';
export type ClientConfirmationStatus = 'not_sent' | 'awaiting' | 'confirmed';
export type RequirementOrigin = 'ai' | 'manual';

export type ProjectStep = 'sources' | 'analysis' | 'sections' | 'document';
export type AppRoute = 'dashboard' | 'project' | 'team' | 'settings';
export type SectionsSubView = 'board' | 'checklist';

export type AnalysisStatus = 'idle' | 'analyzing' | 'completed' | 'needs_attention' | 'failed';
export type ChecksRunStatus = 'done' | 'unavailable';

export type ExplicitCheckStatus = 'pass' | 'weak' | 'fail' | 'unavailable';
export type PlacementCheckStatus = 'suggested' | 'uncertain' | 'unavailable';

export interface RequirementChecks {
  explicit: ExplicitCheckStatus;
  vague: boolean | null;
  placement: PlacementCheckStatus;
}

export interface AnalysisRunState {
  status: AnalysisStatus;
  attentionCount: number;
  errorMessage: string | null;
  lastAnalyzedAt: string | null;
  analyzedSourceIds: string[];
  checksStatus?: ChecksRunStatus;
}

export interface SourceMeta {
  fileName?: string | null;
  fileSize?: string | null;
  duration?: string | null;
  pages?: string | null;
  channel?: string | null;
  sourceLabel?: string | null;
  errorMessage?: string | null;
}

export interface Source {
  id: string;
  projectId: string;
  type: SourceType;
  name: string;
  status: SourceStatus;
  text: string;
  meta: SourceMeta;
  createdAt: string;
  updatedAt: string;
}

export interface Section {
  id: string;
  projectId: string;
  name: string;
  order: number;
  assigneeId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Requirement {
  id: string;
  projectId: string;
  title: string;
  description: string;
  category: RequirementCategory;
  sourceId: string | null;
  location: string | null;
  quote: string | null;
  quoteVerified: boolean;
  decisionNeeded: string | null;
  questionForClient: string | null;
  sectionId: string | null; // null = Unassigned
  assigneeId: string | null;
  origin: RequirementOrigin;
  reviewed: boolean;
  completed: boolean;
  clientConfirmed: ClientConfirmationStatus;
  checks?: RequirementChecks | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDocument {
  id: string;
  projectId: string;
  overview: string;
  scope: string;
  timeline: string;
  budget: string;
  customNotes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  workspaceName: string;
  workspaceMode: WorkspaceMode;
  name: string;
  clientName: string;
  description: string;
  status: ProjectStatus;
  sourceCount: number;
  confirmedCount: number;
  unclearCount: number;
  missingCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectBundle {
  project: Project;
  sources: Source[];
  sections: Section[];
  requirements: Requirement[];
  document: ProjectDocument;
}

export interface StudioMember {
  id: string;
  name: string;
  initials: string;
  role: string;
  email: string;
  avatarBg: string;
  avatarText: string;
  isCollector: boolean;
  status: 'active' | 'invited';
  projectCount: number;
  isSample?: boolean;
}

export const DEFAULT_STUDIO_ROLES: string[] = [
  'Owner',
  'Designer',
  'UI/UX designer',
  'Frontend developer',
  'Backend developer',
  'Full-stack developer',
  'Project manager',
];

/**
 * Demo-only team roster — used ONLY for the temporary in-memory demo session
 * and unit tests that explicitly pass it. Never used for signed-in accounts.
 */
export const VANCE_STUDIO_MEMBERS: StudioMember[] = [
  {
    id: 'mem_elena',
    name: 'Elena Vance',
    initials: 'EV',
    role: 'Owner',
    email: 'elena@vancestudio.co',
    avatarBg: '#E9F1FF',
    avatarText: '#12324E',
    isCollector: true,
    status: 'active',
    projectCount: 3,
    isSample: false,
  },
  {
    id: 'mem_priya',
    name: 'Priya Nair',
    initials: 'PN',
    role: 'Designer',
    email: 'priya@vancestudio.co',
    avatarBg: '#EBF3EE',
    avatarText: '#193625',
    isCollector: false,
    status: 'active',
    projectCount: 3,
    isSample: false,
  },
  {
    id: 'mem_daniel',
    name: 'Daniel Okoye',
    initials: 'DO',
    role: 'Frontend developer',
    email: 'daniel@vancestudio.co',
    avatarBg: '#FDF5E7',
    avatarText: '#432C00',
    isCollector: false,
    status: 'active',
    projectCount: 2,
    isSample: false,
  },
  {
    id: 'mem_samira',
    name: 'Samira Haddad',
    initials: 'SH',
    role: 'Backend developer',
    email: 'samira@vancestudio.co',
    avatarBg: '#FCEEEB',
    avatarText: '#581D0D',
    isCollector: false,
    status: 'active',
    projectCount: 2,
    isSample: false,
  },
  {
    id: 'mem_tomas',
    name: 'Tomas Reyes',
    initials: 'TR',
    role: 'Project manager',
    email: 'tomas@vancestudio.co',
    avatarBg: '#F0EEE7',
    avatarText: '#292A27',
    isCollector: false,
    status: 'invited',
    projectCount: 0,
    isSample: false,
  },
];

/**
 * The 4 sample teammates added ONLY when a signed-in user clicks "Load sample project"
 * so assignee chips on the Meridian Online Store sample project resolve cleanly.
 */
export const SAMPLE_TEAMMATES: StudioMember[] = VANCE_STUDIO_MEMBERS.filter(
  (m) => m.id !== 'mem_elena'
).map((m) => ({
  ...m,
  projectCount: m.id === 'mem_tomas' ? 0 : 1,
  isSample: true,
}));

const LEGACY_MEMBER_ALIASES: Record<string, string> = {
  mem_maya: 'mem_priya',
  mem_david: 'mem_daniel',
  mem_sam: 'mem_samira',
};

export function getMemberById(
  memberId: string | null,
  members: StudioMember[] = []
): StudioMember | null {
  if (!memberId) return null;
  const resolvedId = LEGACY_MEMBER_ALIASES[memberId] ?? memberId;
  return members.find((m) => m.id === resolvedId) ?? null;
}

export type CurrencyCode = 'USD' | 'EUR' | 'GBP' | 'CAD';
export type DateFormatOption = 'MMM D, YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD';

export interface WorkspaceSettings {
  workspaceName: string;
  currency: CurrencyCode;
  dateFormat: DateFormatOption;
  defaultSections: string[];
  companyName: string;
  unresolvedLabel: string;
  footerText: string;
}

export interface WorkspaceProfile {
  ownerId: string;
  workspaceName: string;
  workspaceMode: WorkspaceMode;
  settings: WorkspaceSettings;
  teamMembers: StudioMember[];
  studioRoles: string[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceUserSeed {
  uid: string;
  displayName: string | null;
  email: string | null;
}

export type UpdateWorkspaceProfileInput = Partial<
  Pick<
    WorkspaceProfile,
    'workspaceName' | 'workspaceMode' | 'settings' | 'teamMembers' | 'studioRoles'
  >
>;

export function computeInitials(name: string | null | undefined, fallback = 'WS'): string {
  const parts = (name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase() || fallback;
}

export function deriveDefaultWorkspaceName(displayName: string | null | undefined): string {
  const firstName = (displayName ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)[0];
  if (!firstName) return DEFAULT_WORKSPACE_NAME;
  const candidate = `${firstName}'s Workspace`;
  return candidate.length <= 80 ? candidate : candidate.slice(0, 80).trim();
}

export function buildDefaultWorkspaceSettings(workspaceName: string): WorkspaceSettings {
  const cleanName = workspaceName.trim().slice(0, 80) || DEFAULT_WORKSPACE_NAME;
  return {
    workspaceName: cleanName,
    currency: 'USD',
    dateFormat: 'MMM D, YYYY',
    defaultSections: ['Designer', 'Frontend', 'Backend', 'Other'],
    companyName: cleanName,
    unresolvedLabel: 'To be confirmed',
    footerText: `Prepared by ${cleanName} · Requirements specification`,
  };
}

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings =
  buildDefaultWorkspaceSettings(DEFAULT_WORKSPACE_NAME);

export function buildNewUserWorkspaceProfile(user: WorkspaceUserSeed): WorkspaceProfile {
  const now = new Date().toISOString();
  const workspaceName = deriveDefaultWorkspaceName(user.displayName);
  const rawName = (user.displayName ?? '').trim();
  const rawEmail = (user.email ?? '').trim();
  const ownerName = (
    rawName ||
    (rawEmail ? rawEmail.split('@')[0] : '') ||
    'Workspace Owner'
  ).slice(0, 120);

  const ownerMember: StudioMember = {
    id: 'mem_owner',
    name: ownerName,
    initials: computeInitials(ownerName, 'WO'),
    role: 'Owner',
    email: rawEmail.slice(0, 254),
    avatarBg: '#E9F1FF',
    avatarText: '#12324E',
    isCollector: true,
    status: 'active',
    projectCount: 0,
    isSample: false,
  };

  return {
    ownerId: user.uid,
    workspaceName,
    workspaceMode: 'company',
    settings: buildDefaultWorkspaceSettings(workspaceName),
    teamMembers: [ownerMember],
    studioRoles: [...DEFAULT_STUDIO_ROLES],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Builds the temporary in-memory demo profile (keeps the Vance Studio identity
 * strictly for temporary in-memory sessions).
 */
export function buildDemoWorkspaceProfile(): WorkspaceProfile {
  const now = new Date().toISOString();
  return {
    ownerId: 'demo_local',
    workspaceName: FIXED_WORKSPACE_NAME,
    workspaceMode: 'company',
    settings: buildDefaultWorkspaceSettings(FIXED_WORKSPACE_NAME),
    teamMembers: VANCE_STUDIO_MEMBERS.map((m) => ({ ...m })),
    studioRoles: [...DEFAULT_STUDIO_ROLES],
    createdAt: now,
    updatedAt: now,
  };
}

export interface CreateProjectInput {
  name: string;
  clientName: string;
  description: string;
  workspaceMode: WorkspaceMode;
  workspaceName?: string;
  defaultSections?: string[];
}

export interface CreateSourceInput {
  type: SourceType;
  name: string;
  status: SourceStatus;
  text: string;
  meta: SourceMeta;
}

export interface CreateRequirementInput {
  title: string;
  description: string;
  category: RequirementCategory;
  sourceId: string | null;
  location: string | null;
  quote: string | null;
  quoteVerified: boolean;
  decisionNeeded: string | null;
  questionForClient: string | null;
  sectionId: string | null;
  assigneeId: string | null;
  origin: RequirementOrigin;
  reviewed: boolean;
  completed: boolean;
  clientConfirmed: ClientConfirmationStatus;
  checks?: RequirementChecks | null;
}

export type UpdateRequirementInput = Partial<
  Pick<
    Requirement,
    | 'title'
    | 'description'
    | 'category'
    | 'sourceId'
    | 'location'
    | 'quote'
    | 'quoteVerified'
    | 'decisionNeeded'
    | 'questionForClient'
    | 'sectionId'
    | 'assigneeId'
    | 'reviewed'
    | 'completed'
    | 'checks'
  >
>;
