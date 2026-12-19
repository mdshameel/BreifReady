import {
  DEFAULT_STUDIO_ROLES,
  DEFAULT_WORKSPACE_NAME,
  computeInitials,
  type CreateProjectInput,
  type CreateRequirementInput,
  type CreateSourceInput,
  type ProjectDocument,
  type RequirementChecks,
  type StudioMember,
  type UpdateRequirementInput,
  type WorkspaceSettings,
} from './types';

/**
 * Synchronized verbatim with firebase-blueprint.json & firestore.rules.
 */
export const SCHEMA_LIMITS = {
  idPattern: /^[a-zA-Z0-9_-]{1,128}$/,
  workspaceNameMax: 80,
  companyNameMax: 120,
  unresolvedLabelMax: 80,
  footerTextMax: 240,
  teamMembersMax: 50,
  studioRolesMax: 30,
  defaultSectionsMax: 20,
  memberNameMax: 120,
  memberRoleMax: 80,
  memberEmailMax: 254,
  projectNameMax: 140,
  clientNameMax: 140,
  projectDescriptionMax: 2000,
  sourceNameMax: 200,
  sourceTextMax: 200000,
  sectionNameMax: 80,
  reqTitleMax: 240,
  reqDescriptionMax: 4000,
  reqLocationMax: 160,
  reqQuoteMax: 2000,
  reqDecisionMax: 1000,
  reqQuestionMax: 1000,
  docOverviewMax: 10000,
  docScopeMax: 10000,
  docTimelineMax: 2000,
  docBudgetMax: 2000,
  docNotesMax: 10000,
} as const;

export function generateSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function sanitizeWorkspaceSettings(input: WorkspaceSettings): WorkspaceSettings {
  const workspaceName =
    input.workspaceName.trim().slice(0, SCHEMA_LIMITS.workspaceNameMax) || DEFAULT_WORKSPACE_NAME;
  const companyName =
    input.companyName.trim().slice(0, SCHEMA_LIMITS.companyNameMax) || workspaceName;
  const unresolvedLabel =
    input.unresolvedLabel.trim().slice(0, SCHEMA_LIMITS.unresolvedLabelMax) || 'To be confirmed';
  const footerText = input.footerText.trim().slice(0, SCHEMA_LIMITS.footerTextMax);
  const rawSections = Array.isArray(input.defaultSections)
    ? input.defaultSections
        .map((s) => String(s ?? '').trim().slice(0, SCHEMA_LIMITS.sectionNameMax))
        .filter(Boolean)
        .slice(0, SCHEMA_LIMITS.defaultSectionsMax)
    : [];
  const defaultSections =
    rawSections.length > 0 ? rawSections : ['Designer', 'Frontend', 'Backend', 'Other'];
  const currency: WorkspaceSettings['currency'] =
    input.currency === 'EUR' || input.currency === 'GBP' || input.currency === 'CAD'
      ? input.currency
      : 'USD';
  const dateFormat: WorkspaceSettings['dateFormat'] =
    input.dateFormat === 'DD/MM/YYYY' || input.dateFormat === 'YYYY-MM-DD'
      ? input.dateFormat
      : 'MMM D, YYYY';

  return {
    workspaceName,
    currency,
    dateFormat,
    defaultSections,
    companyName,
    unresolvedLabel,
    footerText,
  };
}

export function sanitizeTeamMembers(members: StudioMember[]): StudioMember[] {
  return members.slice(0, SCHEMA_LIMITS.teamMembersMax).map((m, idx) => {
    const cleanId = SCHEMA_LIMITS.idPattern.test(m.id) ? m.id : `mem_${idx + 1}`;
    const cleanName = m.name.trim().slice(0, SCHEMA_LIMITS.memberNameMax) || 'Team Member';
    return {
      id: cleanId,
      name: cleanName,
      initials: (m.initials.trim() || computeInitials(cleanName, 'TM')).slice(0, 4).toUpperCase(),
      role: m.role.trim().slice(0, SCHEMA_LIMITS.memberRoleMax) || 'Member',
      email: m.email.trim().slice(0, SCHEMA_LIMITS.memberEmailMax),
      avatarBg: (m.avatarBg || '#E9F1FF').slice(0, 20),
      avatarText: (m.avatarText || '#12324E').slice(0, 20),
      isCollector: Boolean(m.isCollector),
      status: m.status === 'invited' ? 'invited' : 'active',
      projectCount: Math.max(0, Math.min(1000, Math.floor(Number(m.projectCount) || 0))),
      isSample: Boolean(m.isSample),
    };
  });
}

export function sanitizeStudioRoles(roles: string[]): string[] {
  const cleaned = roles
    .map((r) => String(r ?? '').trim().slice(0, SCHEMA_LIMITS.memberRoleMax))
    .filter(Boolean)
    .slice(0, SCHEMA_LIMITS.studioRolesMax);
  return cleaned.length > 0 ? cleaned : [...DEFAULT_STUDIO_ROLES];
}

export function sanitizeRequirementChecks(raw: unknown): RequirementChecks | null {
  if (raw === null || raw === undefined || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const explicit: RequirementChecks['explicit'] =
    obj.explicit === 'pass' ||
    obj.explicit === 'weak' ||
    obj.explicit === 'fail' ||
    obj.explicit === 'unavailable'
      ? obj.explicit
      : 'unavailable';
  const vague: boolean | null =
    typeof obj.vague === 'boolean' ? obj.vague : null;
  const placement: RequirementChecks['placement'] =
    obj.placement === 'suggested' ||
    obj.placement === 'uncertain' ||
    obj.placement === 'unavailable'
      ? obj.placement
      : 'unavailable';
  return { explicit, vague, placement };
}

export function validateProjectInput(input: CreateProjectInput): string | null {
  const name = input.name.trim();
  const clientName = input.clientName.trim();
  const description = input.description.trim();

  if (!name) return 'Project name is required.';
  if (name.length > SCHEMA_LIMITS.projectNameMax) {
    return `Project name must be ${SCHEMA_LIMITS.projectNameMax} characters or fewer.`;
  }
  if (!clientName) return 'Client name is required.';
  if (clientName.length > SCHEMA_LIMITS.clientNameMax) {
    return `Client name must be ${SCHEMA_LIMITS.clientNameMax} characters or fewer.`;
  }
  if (description.length > SCHEMA_LIMITS.projectDescriptionMax) {
    return `Description must be ${SCHEMA_LIMITS.projectDescriptionMax} characters or fewer.`;
  }
  return null;
}

export function validateSourceInput(input: CreateSourceInput): string | null {
  const name = input.name.trim();
  if (!name) return 'Source title is required.';
  if (name.length > SCHEMA_LIMITS.sourceNameMax) {
    return `Source title must be ${SCHEMA_LIMITS.sourceNameMax} characters or fewer.`;
  }
  if (input.text.length > SCHEMA_LIMITS.sourceTextMax) {
    return `Source text exceeds the maximum allowed length (${SCHEMA_LIMITS.sourceTextMax.toLocaleString()} characters).`;
  }
  return null;
}

export function validateSectionName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Section name is required.';
  if (trimmed.length > SCHEMA_LIMITS.sectionNameMax) {
    return `Section name must be ${SCHEMA_LIMITS.sectionNameMax} characters or fewer.`;
  }
  if (trimmed.toLowerCase() === 'unassigned') {
    return '"Unassigned" is reserved for requirements without a section.';
  }
  return null;
}

export function validateRequirementInput(
  input: CreateRequirementInput | UpdateRequirementInput
): string | null {
  if ('title' in input && input.title !== undefined) {
    const title = input.title.trim();
    if (!title) return 'Requirement title is required.';
    if (title.length > SCHEMA_LIMITS.reqTitleMax) {
      return `Title must be ${SCHEMA_LIMITS.reqTitleMax} characters or fewer.`;
    }
  }
  if ('description' in input && input.description !== undefined) {
    if (input.description.length > SCHEMA_LIMITS.reqDescriptionMax) {
      return `Description must be ${SCHEMA_LIMITS.reqDescriptionMax} characters or fewer.`;
    }
  }
  if ('quote' in input && input.quote && input.quote.length > SCHEMA_LIMITS.reqQuoteMax) {
    return `Quote must be ${SCHEMA_LIMITS.reqQuoteMax} characters or fewer.`;
  }
  if (
    'decisionNeeded' in input &&
    input.decisionNeeded &&
    input.decisionNeeded.length > SCHEMA_LIMITS.reqDecisionMax
  ) {
    return `Decision needed must be ${SCHEMA_LIMITS.reqDecisionMax} characters or fewer.`;
  }
  if (
    'questionForClient' in input &&
    input.questionForClient &&
    input.questionForClient.length > SCHEMA_LIMITS.reqQuestionMax
  ) {
    return `Question for client must be ${SCHEMA_LIMITS.reqQuestionMax} characters or fewer.`;
  }
  if (input.completed === true && input.reviewed === false) {
    return 'A requirement must be reviewed before it can be marked completed.';
  }
  if (input.category === 'missing' && input.quote) {
    return 'Missing requirements cannot have a source quote.';
  }
  if ('checks' in input && input.checks !== undefined && input.checks !== null) {
    const c = input.checks as unknown as Record<string, unknown>;
    if (
      typeof c !== 'object' ||
      !(
        c.explicit === 'pass' ||
        c.explicit === 'weak' ||
        c.explicit === 'fail' ||
        c.explicit === 'unavailable'
      ) ||
      !(c.vague === null || typeof c.vague === 'boolean') ||
      !(
        c.placement === 'suggested' ||
        c.placement === 'uncertain' ||
        c.placement === 'unavailable'
      )
    ) {
      return 'Invalid automated check metadata on requirement.';
    }
  }
  return null;
}

export function validateDocumentPatch(
  patch: Partial<Pick<ProjectDocument, 'overview' | 'scope' | 'timeline' | 'budget' | 'customNotes'>>
): string | null {
  if (patch.overview !== undefined && patch.overview.length > SCHEMA_LIMITS.docOverviewMax) {
    return `Overview exceeds ${SCHEMA_LIMITS.docOverviewMax} characters.`;
  }
  if (patch.scope !== undefined && patch.scope.length > SCHEMA_LIMITS.docScopeMax) {
    return `Scope exceeds ${SCHEMA_LIMITS.docScopeMax} characters.`;
  }
  if (patch.timeline !== undefined && patch.timeline.length > SCHEMA_LIMITS.docTimelineMax) {
    return `Timeline exceeds ${SCHEMA_LIMITS.docTimelineMax} characters.`;
  }
  if (patch.budget !== undefined && patch.budget.length > SCHEMA_LIMITS.docBudgetMax) {
    return `Budget exceeds ${SCHEMA_LIMITS.docBudgetMax} characters.`;
  }
  if (patch.customNotes !== undefined && patch.customNotes.length > SCHEMA_LIMITS.docNotesMax) {
    return `Notes exceed ${SCHEMA_LIMITS.docNotesMax} characters.`;
  }
  return null;
}
