import React from 'react';
import { AlertCircle, FileText, Loader2, ShieldCheck } from 'lucide-react';

interface AuthGateProps {
  loading: boolean;
  error: string | null;
  firebaseAvailable: boolean;
  onSignInWithGoogle: () => Promise<void>;
  onContinueInMemory: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  loading,
  error,
  firebaseAvailable,
  onSignInWithGoogle,
  onContinueInMemory,
}) => {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-8">
      <div className="w-full max-w-md bg-surface border border-outline rounded-lg p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-9 h-9 rounded-md bg-primary flex items-center justify-center text-on-primary">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-headline-md text-on-surface leading-tight">BriefReady</h1>
          </div>
        </div>

        <h2 className="text-title-lg text-on-surface">Sign in to your workspace</h2>
        <p className="text-body-sm text-on-surface-secondary mt-1.5">
          Turn scattered client briefs, messages, and transcripts into structured, human-verified
          project requirements stored securely in Cloud Firestore.
        </p>

        {error && (
          <div className="mt-4 flex items-start gap-2.5 p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm">
            <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-6 space-y-3">
          {firebaseAvailable && (
            <button
              type="button"
              disabled={loading}
              onClick={onSignInWithGoogle}
              className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-md bg-primary text-on-primary text-label-lg font-medium hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              <span>Sign in with Google</span>
            </button>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={onContinueInMemory}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-surface border border-outline-strong text-on-surface text-label-lg hover:bg-surface-secondary transition-colors cursor-pointer disabled:opacity-60"
          >
            <span>Continue in temporary session (in-memory)</span>
          </button>
        </div>

        <p className="mt-5 text-label-sm text-secondary-text">
          Google Sign-In syncs your projects to Cloud Firestore. Temporary sessions keep data in
          memory for the current tab only.
        </p>
      </div>
    </div>
  );
};
