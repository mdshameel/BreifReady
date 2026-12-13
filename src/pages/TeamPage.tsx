import React, { useState } from 'react';
import { Check, Plus, UserPlus, Users, X } from 'lucide-react';
import {
  DEFAULT_STUDIO_ROLES,
  type StudioMember,
} from '../lib/types';

interface TeamPageProps {
  workspaceName: string;
  members?: StudioMember[];
  roles?: string[];
  onToggleCollector?: (memberId: string) => void;
  onInviteMember?: (input: { name: string; email: string; role: string }) => void;
  onAddRole?: (roleName: string) => void;
}

export const TeamPage: React.FC<TeamPageProps> = ({
  workspaceName,
  members = [],
  roles = DEFAULT_STUDIO_ROLES,
  onToggleCollector,
  onInviteMember,
  onAddRole,
}) => {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState(roles[1] ?? 'Designer');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteToast, setInviteToast] = useState<string | null>(null);

  const [addingRole, setAddingRole] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');

  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    const trimmedEmail = inviteEmail.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setInviteError('Please enter a valid work email address.');
      return;
    }
    if (members.some((m) => m.email.toLowerCase() === trimmedEmail)) {
      setInviteError(`A team member with this email is already in ${workspaceName}.`);
      return;
    }

    const derivedName =
      inviteName.trim() ||
      trimmedEmail
        .split('@')[0]
        .split(/[._-]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');

    onInviteMember?.({
      name: derivedName || 'Team Member',
      email: trimmedEmail,
      role: inviteRole,
    });

    setInviteEmail('');
    setInviteName('');
    setInviteRole(roles[1] ?? 'Designer');
    setInviteOpen(false);
    setInviteToast(`Invitation sent to ${trimmedEmail}`);
    setTimeout(() => setInviteToast(null), 3000);
  };

  const handleCreateRole = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newRoleName.trim();
    if (!cleaned) return;
    if (!roles.some((r) => r.toLowerCase() === cleaned.toLowerCase())) {
      onAddRole?.(cleaned);
    }
    setNewRoleName('');
    setAddingRole(false);
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-background min-h-screen">
      {/* Header matching Stitch Team___Vance_Studio.html */}
      <header className="bg-surface border-b border-outline px-8 py-6">
        <div className="max-w-[1040px] mx-auto flex items-center justify-between gap-4">
          <div>
            <h1 className="text-headline-lg text-on-surface">Team</h1>
            <p className="text-body-sm text-on-surface-secondary mt-1">
              {workspaceName} · Manage workspace members, requirement collectors, and roles.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {inviteToast && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-confirmed-bg text-on-confirmed-bg text-label-md">
                <Check className="w-3.5 h-3.5 text-confirmed" />
                {inviteToast}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setInviteError(null);
                setInviteOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary text-on-primary text-label-lg hover:bg-primary/90 transition-colors cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Invite member</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 px-8 py-8">
        <div className="max-w-[1040px] mx-auto space-y-6">
          {/* Members Table */}
          <section className="bg-surface border border-outline rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-outline flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-primary" />
                <h2 className="text-title-md text-on-surface">Members ({members.length})</h2>
              </div>
              <span className="text-label-sm text-secondary-text">
                {members.filter((m) => m.status === 'active').length} active ·{' '}
                {members.filter((m) => m.status === 'invited').length} invited
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-outline bg-surface-secondary/40 text-label-sm text-secondary-text">
                    <th className="py-3 pl-6 pr-4 font-medium">Name</th>
                    <th className="py-3 px-4 font-medium">Role</th>
                    <th className="py-3 px-4 font-medium">Requirement collector</th>
                    <th className="py-3 px-4 font-medium text-right">Projects</th>
                    <th className="py-3 pl-4 pr-6 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline">
                  {members.map((member) => (
                    <tr key={member.id} className="hover:bg-background/50 transition-colors">
                      <td className="py-4 pl-6 pr-4">
                        <div className="flex items-center gap-3.5">
                          <div
                            style={{
                              backgroundColor: member.avatarBg,
                              color: member.avatarText,
                            }}
                            className="w-9 h-9 rounded-full flex items-center justify-center text-label-md font-semibold shrink-0"
                          >
                            {member.initials}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-title-md text-on-surface truncate">
                                {member.name}
                              </span>
                              {member.isSample && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-sm bg-surface-secondary border border-outline text-label-sm text-secondary-text shrink-0">
                                  Sample
                                </span>
                              )}
                            </div>
                            <div className="text-body-sm text-secondary-text truncate">
                              {member.email}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-4 px-4">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-sm bg-surface-secondary border border-outline text-label-sm text-on-surface-secondary">
                          {member.role}
                        </span>
                      </td>

                      <td className="py-4 px-4">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={member.isCollector}
                          aria-label={`Toggle requirement collector for ${member.name}`}
                          onClick={() => onToggleCollector?.(member.id)}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                            member.isCollector ? 'bg-primary' : 'bg-outline-strong/70'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-surface shadow-xs transition-transform ${
                              member.isCollector ? 'translate-x-4.5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </td>

                      <td className="py-4 px-4 text-right text-body-sm text-on-surface">
                        {member.projectCount}
                      </td>

                      <td className="py-4 pl-4 pr-6 text-right">
                        {member.status === 'active' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-confirmed-bg text-on-confirmed-bg text-label-sm">
                            <span className="w-1.5 h-1.5 rounded-full bg-confirmed" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-secondary border border-outline text-secondary-text text-label-sm">
                            Invited
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Roles Card matching Stitch */}
          <section className="bg-surface border border-outline rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-title-md text-on-surface">Roles</h2>
                <p className="text-body-sm text-secondary-text mt-0.5">
                  The requirement collector role is optional; team members can review and manage
                  their own sections directly.
                </p>
              </div>

              {addingRole ? (
                <form onSubmit={handleCreateRole} className="flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    autoFocus
                    value={newRoleName}
                    onChange={(e) => setNewRoleName(e.target.value)}
                    placeholder="Custom role name..."
                    className="px-3 py-1.5 rounded-md bg-surface border border-primary text-body-sm text-on-surface w-44 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-md bg-primary text-on-primary text-label-md cursor-pointer"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingRole(false);
                      setNewRoleName('');
                    }}
                    className="p-1.5 rounded-sm text-secondary-text hover:bg-surface-secondary cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingRole(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface border border-outline-strong text-label-md text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add custom role</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {roles.map((role) => (
                <span
                  key={role}
                  className="px-3 py-1.5 rounded-sm bg-surface-secondary/70 border border-outline text-label-md text-on-surface"
                >
                  {role}
                </span>
              ))}
            </div>
          </section>
        </div>
      </main>

      {/* Invite Member Glass Dialog */}
      {inviteOpen && (
        <div
          className="fixed inset-0 z-50 glass-backdrop flex items-center justify-center p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-member-title"
        >
          <div className="glass-dialog border border-outline rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-outline flex items-center justify-between">
              <div>
                <h2 id="invite-member-title" className="text-title-lg text-on-surface">
                  Invite member
                </h2>
                <p className="text-body-sm text-secondary-text mt-0.5">
                  Add a collaborator to {workspaceName}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="p-1.5 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleInviteSubmit} className="p-6 space-y-4">
              {inviteError && (
                <div className="p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm">
                  {inviteError}
                </div>
              )}

              <div>
                <label htmlFor="invite-email" className="block text-label-lg text-on-surface mb-1.5">
                  Email address
                </label>
                <input
                  id="invite-email"
                  type="email"
                  required
                  autoFocus
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label htmlFor="invite-name" className="block text-label-lg text-on-surface mb-1.5">
                  Full name <span className="text-secondary-text font-normal">(optional)</span>
                </label>
                <input
                  id="invite-name"
                  type="text"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="e.g. Jordan Kim"
                  className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label htmlFor="invite-role" className="block text-label-lg text-on-surface mb-1.5">
                  Role
                </label>
                <select
                  id="invite-role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                >
                  {roles.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  className="px-4 py-1.5 rounded-md border border-outline-strong bg-surface text-label-md text-on-surface hover:bg-surface-secondary cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-md bg-primary text-on-primary text-label-md hover:bg-primary/90 cursor-pointer"
                >
                  Send invite
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
