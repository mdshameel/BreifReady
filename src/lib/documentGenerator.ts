import {
  DEFAULT_WORKSPACE_SETTINGS,
  getMemberById,
  type Project,
  type ProjectDocument,
  type Requirement,
  type Section,
  type Source,
  type StudioMember,
  type WorkspaceSettings,
} from './types';

export interface DocumentConfirmedItem {
  id: string;
  title: string;
  description: string;
  sourceCitation: string;
}

export interface DocumentRoleDeliverable {
  sectionId: string;
  sectionName: string;
  assigneeName: string | null;
  text: string;
  isEmpty: boolean;
}

export interface DocumentUnresolvedDecision {
  id: string;
  title: string;
  detail: string;
  sourceCitation: string;
}

export interface DocumentClientQuestion {
  id: string;
  title: string;
  question: string;
  category: 'unclear' | 'missing';
}

export interface GeneratedDocumentDraft {
  projectTitle: string;
  clientOrganization: string;
  primaryContact: string;
  clientApproval: string;
  projectOverview: string;
  scopeOfWork: string;
  confirmedRequirements: DocumentConfirmedItem[];
  roleDeliverables: DocumentRoleDeliverable[];
  constraintsAndDeadlines: string;
  unresolvedDecisions: DocumentUnresolvedDecision[];
  questionsForClient: DocumentClientQuestion[];
  definitionOfDone: string; // Empty string => omitted from UI preview and export
  unreviewedCount: number;
  totalRequirementCount: number;
}

export interface GenerateDocumentParams {
  project: Project;
  sources: Source[];
  sections: Section[];
  requirements: Requirement[];
  document: ProjectDocument;
  settings?: Partial<WorkspaceSettings>;
  members?: StudioMember[];
}

function cleanText(value: string | null | undefined): string {
  return (value ?? '').trim();
}

function isPlaceholder(value: string, unresolvedLabel: string): boolean {
  const lower = value.trim().toLowerCase();
  return (
    !lower ||
    lower === 'to be confirmed' ||
    lower === unresolvedLabel.trim().toLowerCase() ||
    lower === 'tbc' ||
    lower === 'tbd'
  );
}

function formatSourceCitation(req: Requirement, sourcesById: Map<string, Source>): string {
  const src = req.sourceId ? sourcesById.get(req.sourceId) : undefined;
  if (req.location && src) {
    // Avoid duplicating label if location already contains the source type/name
    if (req.location.toLowerCase().includes(src.name.toLowerCase())) {
      return req.location;
    }
    return `${src.name} (${req.location})`;
  }
  if (req.location) return req.location;
  if (src) return src.name;
  return 'Manual entry';
}

function buildDeterministicOverview(
  project: Project,
  sources: Source[],
  savedOverview: string,
  unresolvedLabel: string
): string {
  const saved = cleanText(savedOverview);
  if (saved && !isPlaceholder(saved, unresolvedLabel)) {
    return saved;
  }
  const desc = cleanText(project.description);
  const readySources = sources.filter((s) => s.status === 'ready');
  if (desc) {
    if (readySources.length > 0) {
      return `${desc} Consolidated from ${readySources.length} client ${
        readySources.length === 1 ? 'source' : 'sources'
      } for structured review prior to client confirmation.`;
    }
    return desc;
  }
  if (readySources.length > 0) {
    const names = readySources
      .slice(0, 3)
      .map((s) => s.name)
      .join(', ');
    return `Requirements brief for ${project.name} (${
      cleanText(project.clientName) || unresolvedLabel
    }), consolidated from ${names}.`;
  }
  return unresolvedLabel;
}

function buildDeterministicScope(
  confirmed: Requirement[],
  unclear: Requirement[],
  missing: Requirement[],
  savedScope: string,
  unresolvedLabel: string
): string {
  const saved = cleanText(savedScope);
  const isDefaultEmptyScope =
    saved.toLowerCase() === 'requirements confirmed so far cover no confirmed items yet.' ||
    saved.toLowerCase() === 'requirements confirmed so far cover no items yet.';

  // Respect non-default user-edited scope (guarding against accidental "initial release" phrasing)
  if (saved && !isPlaceholder(saved, unresolvedLabel) && !isDefaultEmptyScope) {
    return saved;
  }

  if (confirmed.length === 0) {
    return `Requirements confirmed so far cover no confirmed items yet. Scope remains ${unresolvedLabel.toLowerCase()} pending client input.`;
  }

  const confirmedTitles = confirmed.map((r) => r.title.trim()).filter(Boolean);
  const listSummary =
    confirmedTitles.length === 1
      ? confirmedTitles[0]
      : confirmedTitles.length === 2
      ? `${confirmedTitles[0]} and ${confirmedTitles[1]}`
      : `${confirmedTitles.slice(0, -1).join(', ')}, and ${confirmedTitles[confirmedTitles.length - 1]}`;

  const openCount = unclear.length + missing.length;
  const openSuffix =
    openCount > 0
      ? ` ${openCount} unresolved ${
          openCount === 1 ? 'item remains' : 'items remain'
        } ${unresolvedLabel.toLowerCase()} and ${
          openCount === 1 ? 'is' : 'are'
        } excluded from agreed scope until clarified by the client.`
      : '';

  return `Requirements confirmed so far cover ${listSummary}.${openSuffix}`;
}

function buildDeterministicConstraints(
  confirmed: Requirement[],
  savedTimeline: string,
  unresolvedLabel: string
): string {
  const saved = cleanText(savedTimeline);
  if (saved && !isPlaceholder(saved, unresolvedLabel)) {
    return saved;
  }
  // Only include constraints/deadlines that come from CONFIRMED requirements — never from unclear ones!
  const constraintPattern =
    /\b(deadline|launch|due|date|budget|constraint|compliance|gdpr|wcag|hipaa|browser|mobile|accessibility|limit|cap|milestone)\b/i;
  const confirmedConstraints = confirmed.filter(
    (r) => constraintPattern.test(r.title) || constraintPattern.test(r.description)
  );
  if (confirmedConstraints.length > 0) {
    return confirmedConstraints
      .map((r) => `${r.title}${r.description ? ` — ${r.description}` : ''}`)
      .join('\n');
  }
  return unresolvedLabel;
}

/**
 * Generates a structured, inline-editable project requirements document strictly
 * deterministically from stored project data (never calls Gemini).
 *
 * Guarantees:
 * - Confirmed requirements include ONLY category === 'confirmed' with source citations.
 * - Role-based deliverables include ONLY confirmed items per section; empty sections read "To be confirmed".
 * - Unresolved decisions (unclear) and missing items are never presented as agreed requirements.
 * - Scope starts with "Requirements confirmed so far cover..." (never "initial release").
 * - Anything not established by a source reads "To be confirmed" (or custom unresolvedLabel).
 * - Definition of done is included ONLY when explicitly supplied.
 */
export function generateProjectDocumentDraft({
  project,
  sources,
  sections,
  requirements,
  document,
  settings,
  members = [],
}: GenerateDocumentParams): GeneratedDocumentDraft {
  const unresolvedLabel =
    cleanText(settings?.unresolvedLabel) || DEFAULT_WORKSPACE_SETTINGS.unresolvedLabel;
  const isCompany = project.workspaceMode === 'company';

  const sourcesById = new Map<string, Source>(sources.map((s) => [s.id, s]));
  const orderedSections = [...sections].sort((a, b) => a.order - b.order);

  const confirmedReqs = requirements.filter((r) => r.category === 'confirmed');
  const unclearReqs = requirements.filter((r) => r.category === 'unclear');
  const missingReqs = requirements.filter((r) => r.category === 'missing');

  const clientOrganization = cleanText(project.clientName) || unresolvedLabel;
  const savedContact = cleanText(document.budget);
  const primaryContact =
    savedContact && !isPlaceholder(savedContact, unresolvedLabel)
      ? savedContact
      : unresolvedLabel;

  const projectOverview = buildDeterministicOverview(
    project,
    sources,
    document.overview,
    unresolvedLabel
  );

  const scopeOfWork = buildDeterministicScope(
    confirmedReqs,
    unclearReqs,
    missingReqs,
    document.scope,
    unresolvedLabel
  );

  const confirmedRequirements: DocumentConfirmedItem[] = confirmedReqs.map((r) => ({
    id: r.id,
    title: r.title,
    description: cleanText(r.description),
    sourceCitation: formatSourceCitation(r, sourcesById),
  }));

  const roleDeliverables: DocumentRoleDeliverable[] = orderedSections.map((sec) => {
    const sectionConfirmed = confirmedReqs.filter((r) => r.sectionId === sec.id);
    const assignee = isCompany ? getMemberById(sec.assigneeId, members) : null;

    if (sectionConfirmed.length === 0) {
      return {
        sectionId: sec.id,
        sectionName: sec.name,
        assigneeName: assignee ? assignee.name : null,
        text: unresolvedLabel,
        isEmpty: true,
      };
    }

    const lines = sectionConfirmed.map((r) =>
      r.description ? `${r.title}: ${r.description}` : r.title
    );

    return {
      sectionId: sec.id,
      sectionName: sec.name,
      assigneeName: assignee ? assignee.name : null,
      text: lines.join('\n'),
      isEmpty: false,
    };
  });

  const constraintsAndDeadlines = buildDeterministicConstraints(
    confirmedReqs,
    document.timeline,
    unresolvedLabel
  );

  const unresolvedDecisions: DocumentUnresolvedDecision[] = unclearReqs.map((r) => {
    const detail =
      cleanText(r.decisionNeeded) ||
      cleanText(r.description) ||
      `Clarification required from client (${unresolvedLabel.toLowerCase()}).`;
    return {
      id: r.id,
      title: r.title,
      detail,
      sourceCitation: formatSourceCitation(r, sourcesById),
    };
  });

  const questionsForClient: DocumentClientQuestion[] = [...unclearReqs, ...missingReqs].map(
    (r) => ({
      id: r.id,
      title: r.title,
      question:
        cleanText(r.questionForClient) ||
        `Please clarify requirements for: ${r.title.replace(/\?+$/, '')}?`,
      category: r.category === 'missing' ? 'missing' : 'unclear',
    })
  );

  const definitionOfDone = cleanText(document.customNotes);
  const unreviewedCount = requirements.filter((r) => !r.reviewed).length;

  return {
    projectTitle: cleanText(project.name) || unresolvedLabel,
    clientOrganization,
    primaryContact,
    clientApproval: unresolvedLabel,
    projectOverview,
    scopeOfWork,
    confirmedRequirements,
    roleDeliverables,
    constraintsAndDeadlines,
    unresolvedDecisions,
    questionsForClient,
    definitionOfDone,
    unreviewedCount,
    totalRequirementCount: requirements.length,
  };
}

export function formatDocumentDate(
  date: Date,
  format: WorkspaceSettings['dateFormat'] = DEFAULT_WORKSPACE_SETTINGS.dateFormat
): string {
  const year = date.getFullYear();
  const monthIdx = date.getMonth();
  const day = date.getDate();
  const mm = String(monthIdx + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];

  if (format === 'DD/MM/YYYY') return `${dd}/${mm}/${year}`;
  if (format === 'YYYY-MM-DD') return `${year}-${mm}-${dd}`;
  return `${months[monthIdx]} ${day}, ${year}`;
}
