import React from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import type { Project, ProjectStep } from '../lib/types';

interface ProjectHeaderProps {
  project: Project;
  activeStep: ProjectStep;
  onSelectStep: (step: ProjectStep) => void;
  onBackToProjects: () => void;
  rightSlot?: React.ReactNode;
}

const STEPS: { id: ProjectStep; number: number; label: string }[] = [
  { id: 'sources', number: 1, label: 'Sources' },
  { id: 'analysis', number: 2, label: 'Analysis' },
  { id: 'sections', number: 3, label: 'Sections' },
  { id: 'document', number: 4, label: 'Document' },
];

export const ProjectHeader: React.FC<ProjectHeaderProps> = ({
  project,
  activeStep,
  onSelectStep,
  onBackToProjects,
  rightSlot,
}) => {
  const activeIdx = STEPS.findIndex((s) => s.id === activeStep);

  return (
    <header className="no-print bg-surface border-b border-outline px-8 py-4 shrink-0">
      <div className="flex items-center justify-between gap-6">
        {/* Left: Back link + Project Name */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToProjects}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm text-label-md text-on-surface-secondary hover:text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Projects</span>
          </button>
          <span className="text-outline-strong">/</span>
          <div className="min-w-0">
            <h1 className="text-title-lg text-on-surface truncate">{project.name}</h1>
            <p className="text-label-sm text-secondary-text truncate">
              {project.clientName} · {project.workspaceMode === 'company' ? 'Company' : 'Freelancer'}
            </p>
          </div>
        </div>

        {/* Center: 4-Step Workflow Bar (Strictly 4 steps: Sources, Analysis, Sections, Document) */}
        <nav aria-label="Project steps" className="flex items-center gap-1.5 shrink-0">
          {STEPS.map((step, index) => {
            const isCurrent = step.id === activeStep;
            const isPast = index < activeIdx;
            return (
              <React.Fragment key={step.id}>
                <button
                  type="button"
                  onClick={() => onSelectStep(step.id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-label-lg whitespace-nowrap transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-primary-container text-on-primary-container font-medium'
                      : 'text-on-surface-secondary hover:bg-surface-secondary hover:text-on-surface'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-label-sm font-semibold ${
                      isCurrent
                        ? 'bg-primary text-on-primary'
                        : isPast
                        ? 'bg-confirmed-bg text-on-confirmed-bg'
                        : 'bg-surface-secondary text-secondary-text border border-outline'
                    }`}
                  >
                    {isPast ? <Check className="w-3 h-3" /> : step.number}
                  </span>
                  <span>{step.label}</span>
                </button>
                {index < STEPS.length - 1 && (
                  <div className="w-4 h-px bg-outline-strong/60" />
                )}
              </React.Fragment>
            );
          })}
        </nav>

        {/* Right: Contextual Actions */}
        <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>
      </div>
    </header>
  );
};
