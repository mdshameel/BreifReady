import React, { useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  FileText,
  FolderKanban,
  LogOut,
  Settings,
  User,
  Users,
} from 'lucide-react';
import {
  computeInitials,
  type AppRoute,
  type WorkspaceMode,
} from '../lib/types';

interface SidebarProps {
  activeRoute: AppRoute;
  workspaceName: string;
  workspaceMode: WorkspaceMode;
  onChangeWorkspaceMode: (mode: WorkspaceMode) => void;
  onNavigate: (route: AppRoute) => void;
  userDisplayName: string;
  userEmail: string | null;
  storageMode: 'firestore' | 'memory';
  onSignOut?: () => void;
  onSignInGoogle?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeRoute,
  workspaceName,
  workspaceMode,
  onChangeWorkspaceMode,
  onNavigate,
  userDisplayName,
  userEmail,
  storageMode,
  onSignOut,
  onSignInGoogle,
}) => {
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const navItems: { id: AppRoute; label: string; icon: React.ReactNode; visible: boolean }[] = [
    {
      id: 'dashboard',
      label: 'Projects',
      icon: <FolderKanban className="w-4 h-4" />,
      visible: true,
    },
    {
      id: 'team',
      label: 'Team',
      icon: <Users className="w-4 h-4" />,
      visible: workspaceMode === 'company',
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-4 h-4" />,
      visible: true,
    },
  ];

  const isNavActive = (id: AppRoute) => {
    if (id === 'dashboard') return activeRoute === 'dashboard' || activeRoute === 'project';
    return activeRoute === id;
  };

  return (
    <aside className="w-[240px] shrink-0 bg-surface border-r border-outline flex flex-col justify-between min-h-screen select-none">
      <div>
        {/* Brand Header */}
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-outline">
          <div className="w-7 h-7 rounded-sm bg-primary flex items-center justify-center text-on-primary shadow-xs">
            <FileText className="w-4 h-4" />
          </div>
          <span className="text-title-lg text-on-surface tracking-tight">BriefReady</span>
        </div>

        {/* Workspace Switcher (Company / Freelancer mode) */}
        <div className="px-3 pt-4 pb-2 relative">
          <button
            type="button"
            onClick={() => setSwitcherOpen((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md bg-surface-secondary/70 hover:bg-surface-secondary border border-outline transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-sm bg-primary-container text-on-primary-container flex items-center justify-center text-label-md font-semibold shrink-0">
                {computeInitials(workspaceName, 'WS')}
              </div>
              <div className="min-w-0">
                <div className="text-title-md text-on-surface truncate">{workspaceName}</div>
                <div className="text-label-sm text-secondary-text capitalize">
                  {workspaceMode === 'company' ? 'Company workspace' : 'Freelancer workspace'}
                </div>
              </div>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-secondary-text shrink-0 transition-transform ${
                switcherOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {switcherOpen && (
            <>
              <div
                className="fixed inset-0 z-20"
                onClick={() => setSwitcherOpen(false)}
              />
              <div className="absolute left-3 right-3 top-[72px] z-30 glass-dialog border border-outline rounded-md shadow-lg p-1.5">
                <div className="px-2.5 py-1.5 text-label-sm text-secondary-text uppercase tracking-wider">
                  Workspace mode
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onChangeWorkspaceMode('company');
                    setSwitcherOpen(false);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-sm hover:bg-surface-secondary text-left cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Building2 className="w-4 h-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <div className="text-label-lg text-on-surface truncate">{workspaceName}</div>
                      <div className="text-label-sm text-secondary-text">Company · Team & assignees</div>
                    </div>
                  </div>
                  {workspaceMode === 'company' && <Check className="w-4 h-4 text-primary shrink-0" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChangeWorkspaceMode('freelancer');
                    setSwitcherOpen(false);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-sm hover:bg-surface-secondary text-left cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <User className="w-4 h-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <div className="text-label-lg text-on-surface truncate">{workspaceName}</div>
                      <div className="text-label-sm text-secondary-text">Freelancer · Solo workflow</div>
                    </div>
                  </div>
                  {workspaceMode === 'freelancer' && <Check className="w-4 h-4 text-primary shrink-0" />}
                </button>
              </div>
            </>
          )}
        </div>

        {/* Main Navigation */}
        <nav className="px-3 py-2 space-y-1">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const active = isNavActive(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-label-lg transition-colors cursor-pointer ${
                    active
                      ? 'bg-primary-container text-on-primary-container font-medium'
                      : 'text-on-surface-secondary hover:bg-surface-secondary/70 hover:text-on-surface'
                  }`}
                >
                  <span className={active ? 'text-primary' : 'text-secondary-text'}>
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
        </nav>
      </div>

      {/* Bottom User Area */}
      <div className="p-3 border-t border-outline">
        <div className="flex items-center justify-between gap-2 px-2 py-2 rounded-md">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-surface-secondary border border-outline flex items-center justify-center text-label-md font-semibold text-on-surface shrink-0">
              {computeInitials(userDisplayName, 'AC')}
            </div>
            <div className="min-w-0">
              <div className="text-label-lg text-on-surface truncate">{userDisplayName}</div>
              <div className="text-label-sm text-secondary-text truncate">
                {userEmail ?? (storageMode === 'memory' ? 'In-memory session' : workspaceName)}
              </div>
            </div>
          </div>

          {storageMode === 'firestore' && onSignOut ? (
            <button
              type="button"
              onClick={onSignOut}
              title="Sign out"
              className="p-1.5 rounded-sm text-secondary-text hover:text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          ) : onSignInGoogle ? (
            <button
              type="button"
              onClick={onSignInGoogle}
              className="px-2 py-1 rounded-sm text-label-sm text-primary hover:bg-primary-container transition-colors cursor-pointer shrink-0"
            >
              Sign in
            </button>
          ) : null}
        </div>
      </div>
    </aside>
  );
};
