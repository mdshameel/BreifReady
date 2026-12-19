import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileAudio,
  FileText,
  FileUp,
  FileVideo,
  HardDrive,
  Info,
  Loader2,
  MessageSquareText,
  Mic,
  RefreshCw,
  ScrollText,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { AnalysisStatusBadge, SourceStatusBadge } from '../components/StatusBadges';
import { ingestAudioFile, ingestPdfFile, MAX_INGEST_BYTES } from '../lib/api';
import {
  downloadDriveFile,
  DriveApiError,
  openGoogleDrivePicker,
} from '../lib/googleDrive';
import type {
  AnalysisRunState,
  CreateSourceInput,
  Project,
  Source,
  SourceType,
} from '../lib/types';
import { validateSourceInput } from '../lib/validation';

interface SourcesPageProps {
  project: Project;
  sources: Source[];
  requirementCount: number;
  analysisState: AnalysisRunState;
  isGoogleSignedIn: boolean;
  getDriveAccessToken: () => string | null;
  onReconnectDrive: () => Promise<string | null>;
  onAddSource: (input: CreateSourceInput) => Promise<Source | null>;
  onUpdateSource: (
    sourceId: string,
    patch: Partial<Pick<Source, 'name' | 'text' | 'status' | 'meta'>>
  ) => Promise<void>;
  onDeleteSource: (sourceId: string) => Promise<void>;
  onRunAnalysis: () => Promise<void>;
  onGoToAnalysis: () => void;
}

const INPUT_MODES: { id: SourceType; label: string; icon: React.ReactNode; hint: string }[] = [
  {
    id: 'text',
    label: 'Text',
    icon: <MessageSquareText className="w-4 h-4" />,
    hint: 'Paste WhatsApp threads, client emails, Slack messages, or meeting notes. Stored as-is.',
  },
  {
    id: 'file',
    label: 'Files',
    icon: <FileUp className="w-4 h-4" />,
    hint: 'Upload PDF briefs (extracted natively by Gemini with [Page N] markers) or plain text files (.txt, .md, .csv). Max 20 MB.',
  },
  {
    id: 'audio',
    label: 'Audio',
    icon: <FileAudio className="w-4 h-4" />,
    hint: 'Upload client voice notes or call recordings (.mp3, .m4a, .wav, .ogg, .webm). Gemini transcribes with speaker & timestamp lines. Max 20 MB.',
  },
  {
    id: 'video',
    label: 'Video',
    icon: <FileVideo className="w-4 h-4" />,
    hint: 'Video ingestion is not enabled in this build.',
  },
  {
    id: 'transcript',
    label: 'Transcript',
    icon: <ScrollText className="w-4 h-4" />,
    hint: 'Paste timestamped voice-note or call transcripts with speaker labels. Stored as-is.',
  },
];

const ACCEPTED_AUDIO_EXTENSIONS = ['.mp3', '.m4a', '.wav', '.ogg', '.webm', '.aac', '.flac'];
const ACCEPTED_FILE_EXTENSIONS = ['.pdf', '.txt', '.md', '.csv'];
const MAX_AUDIO_DURATION_SECONDS = 30 * 60; // 30 minutes max for diarization + timestamps
const RECORDING_AUTO_STOP_BYTES = MAX_INGEST_BYTES - 128 * 1024;

function sourceIcon(type: SourceType) {
  switch (type) {
    case 'text':
      return <MessageSquareText className="w-4 h-4 text-primary" />;
    case 'file':
      return <FileText className="w-4 h-4 text-primary" />;
    case 'audio':
      return <FileAudio className="w-4 h-4 text-primary" />;
    case 'video':
      return <FileVideo className="w-4 h-4 text-primary" />;
    case 'transcript':
      return <ScrollText className="w-4 h-4 text-primary" />;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatRecordingFileName(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const datePart = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const timePart = `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
  return `Recording ${datePart} ${timePart}.webm`;
}

function readBrowserAudioDuration(file: File): Promise<number | null> {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;
    const finish = (val: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.src = '';
      URL.revokeObjectURL(objectUrl);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), 1200);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      finish(Number.isFinite(audio.duration) ? audio.duration : null);
    };
    audio.onerror = () => finish(null);
    audio.src = objectUrl;
  });
}

function hasExtension(fileName: string, allowed: string[]): boolean {
  const lower = fileName.toLowerCase();
  return allowed.some((ext) => lower.endsWith(ext));
}

export const SourcesPage: React.FC<SourcesPageProps> = ({
  sources,
  requirementCount,
  analysisState,
  isGoogleSignedIn,
  getDriveAccessToken,
  onReconnectDrive,
  onAddSource,
  onUpdateSource,
  onDeleteSource,
  onRunAnalysis,
  onGoToAnalysis,
}) => {
  const [activeMode, setActiveMode] = useState<SourceType>('text');
  const [title, setTitle] = useState('');
  const [channel, setChannel] = useState('WhatsApp');
  const [textBody, setTextBody] = useState('');
  const [duration, setDuration] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [busySourceIds, setBusySourceIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);

  // Google Drive import state
  const [driveImporting, setDriveImporting] = useState(false);
  const [driveNotice, setDriveNotice] = useState<string | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveNeedsReconnect, setDriveNeedsReconnect] = useState(false);
  const [driveReconnecting, setDriveReconnecting] = useState(false);

  // Audio recording state (MediaRecorder: idle -> recording -> uploading -> idle)
  const [recorderState, setRecorderState] = useState<'idle' | 'recording' | 'uploading'>('idle');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordNotice, setRecordNotice] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Retain raw File objects in memory for independent retry without re-picking
  const fileCacheRef = useRef<Map<string, File>>(new Map());
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordBytesRef = useRef(0);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartMsRef = useRef(0);
  const discardRecordingRef = useRef(false);

  const cleanupRecorderResources = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  useEffect(() => {
    return () => {
      discardRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore errors when tearing down during unmount
        }
      }
      cleanupRecorderResources();
    };
  }, []);

  const allSourcesReady = sources.length > 0 && sources.every((s) => s.status === 'ready');
  const isAnalyzing = analysisState.status === 'analyzing';

  const setSourceBusy = (id: string, busy: boolean) => {
    setBusySourceIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const resetForm = () => {
    setTitle('');
    setTextBody('');
    setDuration('');
    setSelectedFile(null);
    setError(null);
    setDriveNotice(null);
    setDriveError(null);
    setDriveNeedsReconnect(false);
    setRecordNotice(null);
    setRecordError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleModeSwitch = (mode: SourceType) => {
    if (recorderState === 'recording') {
      discardRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore errors on tab switch teardown
        }
      }
      cleanupRecorderResources();
      setRecorderState('idle');
      setRecordingSeconds(0);
    }
    setActiveMode(mode);
    resetForm();
  };

  const validateSelectedFile = (file: File, mode: SourceType): string | null => {
    if (file.size === 0) {
      return `"${file.name}" is empty.`;
    }
    if (file.size > MAX_INGEST_BYTES) {
      return `"${file.name}" (${formatBytes(file.size)}) exceeds the 20 MB size limit.`;
    }
    if (mode === 'file' && !hasExtension(file.name, ACCEPTED_FILE_EXTENSIONS) && file.type !== 'application/pdf' && !file.type.startsWith('text/')) {
      return `Unsupported file type "${file.name}". Upload a PDF, TXT, MD, or CSV file.`;
    }
    if (mode === 'audio' && !file.type.startsWith('audio/') && !hasExtension(file.name, ACCEPTED_AUDIO_EXTENSIONS)) {
      return `Unsupported audio format "${file.name}". Upload MP3, M4A, WAV, OGG, WEBM, AAC, or FLAC.`;
    }
    return null;
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }

    const validationError = validateSelectedFile(file, activeMode);
    if (validationError) {
      setError(validationError);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (activeMode === 'audio') {
      const audioDuration = await readBrowserAudioDuration(file);
      if (audioDuration !== null && audioDuration > MAX_AUDIO_DURATION_SECONDS) {
        setError(
          `"${file.name}" (${formatDurationClock(audioDuration)}) exceeds the 30-minute maximum duration for speaker diarization and timestamps.`
        );
        setSelectedFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
    }

    setSelectedFile(file);
    if (!title.trim()) {
      setTitle(file.name);
    }

    // Plain text files read directly in-browser
    const lower = file.name.toLowerCase();
    if (
      activeMode === 'file' &&
      !lower.endsWith('.pdf') &&
      file.type !== 'application/pdf'
    ) {
      try {
        const content = await file.text();
        setTextBody(content);
      } catch {
        setError(`Could not read text from "${file.name}".`);
      }
    }
  };

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        cleanupRecorderResources();
        setRecorderState('idle');
      }
    } else {
      cleanupRecorderResources();
      setRecorderState('idle');
    }
  };

  const handleStartRecording = async () => {
    if (recorderState !== 'idle') return;
    setError(null);
    setRecordError(null);
    setRecordNotice(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setRecordError('Audio recording is not supported in this browser. Upload an audio file instead.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const errName = err instanceof DOMException ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setRecordError(
          'Microphone permission was denied. Allow microphone access in your browser settings and try again.'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setRecordError('No microphone was found on this device.');
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setRecordError('Microphone is currently in use by another application.');
      } else {
        setRecordError(
          err instanceof Error ? err.message : 'Could not access your microphone.'
        );
      }
      return;
    }

    try {
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : undefined;

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      recordChunksRef.current = [];
      recordBytesRef.current = 0;
      discardRecordingRef.current = false;
      recordStartMsRef.current = Date.now();
      setRecordingSeconds(0);
      setRecorderState('recording');

      let autoStopped = false;

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (!ev.data || ev.data.size === 0) return;
        const nextBytes = recordBytesRef.current + ev.data.size;
        if (nextBytes <= MAX_INGEST_BYTES) {
          recordChunksRef.current.push(ev.data);
          recordBytesRef.current = nextBytes;
        }
        if (!autoStopped && nextBytes >= RECORDING_AUTO_STOP_BYTES) {
          autoStopped = true;
          setRecordNotice('Recording reached the 20 MB limit and stopped automatically.');
          stopRecording();
        }
      };

      recorder.onerror = () => {
        discardRecordingRef.current = true;
        cleanupRecorderResources();
        setRecorderState('idle');
        setRecordingSeconds(0);
        setRecordError('Audio recording failed unexpectedly. Please try again.');
      };

      recorder.onstop = () => {
        const elapsedSecs = Math.max(
          1,
          Math.round((Date.now() - recordStartMsRef.current) / 1000)
        );
        const chunks = [...recordChunksRef.current];
        recordChunksRef.current = [];
        recordBytesRef.current = 0;
        cleanupRecorderResources();

        if (discardRecordingRef.current) {
          discardRecordingRef.current = false;
          setRecorderState('idle');
          setRecordingSeconds(0);
          return;
        }

        const blob = new Blob(chunks, { type: 'audio/webm' });
        if (blob.size === 0) {
          setRecorderState('idle');
          setRecordingSeconds(0);
          setRecordError('Recorded audio was empty. Try recording a slightly longer clip.');
          return;
        }
        if (blob.size > MAX_INGEST_BYTES) {
          setRecorderState('idle');
          setRecordingSeconds(0);
          setRecordError('Recording exceeded the 20 MB maximum file size limit.');
          return;
        }

        const recordingFile = new File([blob], formatRecordingFileName(new Date()), {
          type: 'audio/webm',
        });

        setRecorderState('uploading');
        void (async () => {
          try {
            const input: CreateSourceInput = {
              type: 'audio',
              name: recordingFile.name,
              status: 'uploaded',
              text: '',
              meta: {
                fileName: recordingFile.name,
                fileSize: formatBytes(recordingFile.size),
                duration: formatDurationClock(elapsedSecs),
                sourceLabel: 'Audio',
                errorMessage: null,
              },
            };
            const validationErr = validateSourceInput(input);
            if (validationErr) {
              setRecordError(validationErr);
              return;
            }
            const created = await onAddSource(input);
            if (created) {
              fileCacheRef.current.set(created.id, recordingFile);
              await runGeminiIngest(created, recordingFile);
            }
          } catch (err) {
            setRecordError(
              err instanceof Error ? err.message : 'Could not save audio recording.'
            );
          } finally {
            setRecorderState('idle');
            setRecordingSeconds(0);
          }
        })();
      };

      recordTimerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - recordStartMsRef.current) / 1000);
        setRecordingSeconds(secs);
        if (!autoStopped && secs >= MAX_AUDIO_DURATION_SECONDS) {
          autoStopped = true;
          setRecordNotice('Recording reached the 30-minute limit and stopped automatically.');
          stopRecording();
        }
      }, 500);

      recorder.start(1000);
    } catch (err) {
      stream.getTracks().forEach((track) => track.stop());
      cleanupRecorderResources();
      setRecorderState('idle');
      setRecordError(
        err instanceof Error ? err.message : 'Could not start audio recording.'
      );
    }
  };

  /**
   * Independent per-source Gemini ingestion pipeline:
   * Uploaded -> Processing -> Ready (or Failed with clear error message).
   * One failure never blocks other sources.
   */
  const runGeminiIngest = async (source: Source, file: File) => {
    setSourceBusy(source.id, true);
    try {
      await onUpdateSource(source.id, {
        status: 'processing',
        meta: { ...source.meta, errorMessage: null },
      });

      if (source.type === 'file') {
        const result = await ingestPdfFile(file);
        await onUpdateSource(source.id, {
          status: 'ready',
          text: result.text,
          meta: {
            ...source.meta,
            pages: `${result.pageCount} ${result.pageCount === 1 ? 'page' : 'pages'}`,
            sourceLabel: source.meta.sourceLabel === 'Google Drive' ? 'Google Drive' : 'PDF',
            errorMessage: null,
          },
        });
      } else if (source.type === 'audio') {
        const result = await ingestAudioFile(file);
        await onUpdateSource(source.id, {
          status: 'ready',
          text: result.text,
          meta: {
            ...source.meta,
            duration: result.lastTimestamp ?? source.meta.duration ?? null,
            sourceLabel: source.meta.sourceLabel === 'Google Drive' ? 'Google Drive' : 'Audio',
            errorMessage: null,
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Source ingestion failed.';
      await onUpdateSource(source.id, {
        status: 'failed',
        meta: {
          ...source.meta,
          errorMessage: msg,
        },
      }).catch(() => undefined);
    } finally {
      setSourceBusy(source.id, false);
    }
  };

  const runDriveImportWithToken = async (accessToken: string) => {
    setDriveError(null);
    setDriveNotice(null);
    setDriveNeedsReconnect(false);
    setDriveImporting(true);
    try {
      const outcome = await openGoogleDrivePicker(accessToken);
      if (outcome.status === 'cancelled') {
        setDriveNotice('Google Drive picker closed without selecting a file.');
        return;
      }

      const downloaded = await downloadDriveFile(accessToken, outcome.file);

      if ('file' in downloaded) {
        const sourceType: SourceType = downloaded.kind === 'pdf' ? 'file' : 'audio';
        const input: CreateSourceInput = {
          type: sourceType,
          name: downloaded.fileName,
          status: 'uploaded',
          text: '',
          meta: {
            fileName: downloaded.fileName,
            fileSize: formatBytes(downloaded.sizeBytes),
            duration: null,
            sourceLabel: 'Google Drive',
            errorMessage: null,
          },
        };
        const validationError = validateSourceInput(input);
        if (validationError) {
          setDriveError(validationError);
          return;
        }
        const created = await onAddSource(input);
        if (created) {
          fileCacheRef.current.set(created.id, downloaded.file);
          void runGeminiIngest(created, downloaded.file);
        }
      } else {
        const input: CreateSourceInput = {
          type: 'text',
          name: downloaded.fileName,
          status: 'ready',
          text: downloaded.text,
          meta: {
            fileName: downloaded.fileName,
            fileSize: formatBytes(downloaded.sizeBytes),
            channel: 'Google Drive',
            sourceLabel: 'Google Drive',
            errorMessage: null,
          },
        };
        const validationError = validateSourceInput(input);
        if (validationError) {
          setDriveError(validationError);
          return;
        }
        await onAddSource(input);
      }
    } catch (err) {
      if (err instanceof DriveApiError) {
        if (
          err.code === 'token_missing' ||
          err.code === 'token_expired' ||
          err.code === 'forbidden'
        ) {
          setDriveNeedsReconnect(true);
        }
        setDriveError(err.message);
      } else {
        setDriveError(
          err instanceof Error ? err.message : 'Could not import file from Google Drive.'
        );
      }
    } finally {
      setDriveImporting(false);
    }
  };

  const handleImportFromDrive = async () => {
    if (!isGoogleSignedIn) return;
    setError(null);
    setDriveError(null);
    setDriveNotice(null);
    const token = getDriveAccessToken();
    if (!token) {
      setDriveNeedsReconnect(true);
      setDriveError('Google Drive authorization is needed to open the file picker.');
      return;
    }
    await runDriveImportWithToken(token);
  };

  const handleReconnectAndImport = async () => {
    setDriveReconnecting(true);
    setDriveError(null);
    setDriveNotice(null);
    try {
      const freshToken = await onReconnectDrive();
      if (!freshToken) {
        setDriveNeedsReconnect(true);
        setDriveError('Google Drive authorization was not granted. Please try again.');
        return;
      }
      setDriveNeedsReconnect(false);
      await runDriveImportWithToken(freshToken);
    } catch (err) {
      setDriveNeedsReconnect(true);
      setDriveError(
        err instanceof Error ? err.message : 'Could not reconnect Google Drive.'
      );
    } finally {
      setDriveReconnecting(false);
    }
  };

  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (activeMode === 'video') {
      setError('Video ingestion is not enabled in this build.');
      return;
    }

    const computedName =
      title.trim() ||
      selectedFile?.name ||
      (activeMode === 'text' ? `${channel} notes` : `${activeMode} source`);

    if (activeMode === 'text' || activeMode === 'transcript') {
      if (!textBody.trim()) {
        setError(
          activeMode === 'text'
            ? 'Paste the client message or notes text before adding.'
            : 'Paste the transcript text before adding.'
        );
        return;
      }

      const input: CreateSourceInput = {
        type: activeMode,
        name: computedName,
        status: 'ready',
        text: textBody.trim(),
        meta: {
          channel: activeMode === 'text' ? channel : null,
          duration: activeMode === 'transcript' ? duration.trim() || null : null,
          sourceLabel: activeMode === 'text' ? channel : 'Transcript',
          errorMessage: null,
        },
      };

      const validationError = validateSourceInput(input);
      if (validationError) {
        setError(validationError);
        return;
      }

      setSubmitting(true);
      try {
        await onAddSource(input);
        resetForm();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not add source.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Files (PDF / text) & Audio
    if (!selectedFile) {
      setError(`Choose a ${activeMode === 'file' ? 'PDF or text' : 'audio'} file (max 20 MB).`);
      return;
    }

    const fileErr = validateSelectedFile(selectedFile, activeMode);
    if (fileErr) {
      setError(fileErr);
      return;
    }

    const isPdf =
      activeMode === 'file' &&
      (selectedFile.type === 'application/pdf' || selectedFile.name.toLowerCase().endsWith('.pdf'));
    const needsGeminiIngest = isPdf || activeMode === 'audio';

    const input: CreateSourceInput = {
      type: activeMode,
      name: computedName,
      status: needsGeminiIngest ? 'uploaded' : 'ready',
      text: needsGeminiIngest ? '' : textBody.trim(),
      meta: {
        fileName: selectedFile.name,
        fileSize: formatBytes(selectedFile.size),
        duration: activeMode === 'audio' ? duration.trim() || null : null,
        sourceLabel: isPdf ? 'PDF' : activeMode === 'audio' ? 'Audio' : 'Document',
        errorMessage: null,
      },
    };

    const validationError = validateSourceInput(input);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      const fileToIngest = selectedFile;
      const created = await onAddSource(input);
      resetForm();

      if (created && needsGeminiIngest) {
        fileCacheRef.current.set(created.id, fileToIngest);
        // Fire independently so other uploads are never blocked
        void runGeminiIngest(created, fileToIngest);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add source.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetrySource = async (source: Source) => {
    setError(null);
    const cachedFile = fileCacheRef.current.get(source.id);
    if (cachedFile) {
      void runGeminiIngest(source, cachedFile);
      return;
    }

    // If source already has text (e.g. from another session), recover cleanly to ready
    if (source.text.trim()) {
      setSourceBusy(source.id, true);
      try {
        await onUpdateSource(source.id, {
          status: 'ready',
          meta: { ...source.meta, errorMessage: null },
        });
      } finally {
        setSourceBusy(source.id, false);
      }
      return;
    }

    setError(
      `Original binary for "${source.name}" is no longer in browser memory. Remove this failed source and upload the file again.`
    );
  };

  const handleRemoveSource = async (sourceId: string) => {
    setSourceBusy(sourceId, true);
    setError(null);
    try {
      fileCacheRef.current.delete(sourceId);
      await onDeleteSource(sourceId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove source.');
    } finally {
      setSourceBusy(sourceId, false);
    }
  };

  const activeModeConfig = INPUT_MODES.find((m) => m.id === activeMode)!;

  return (
    <div className="flex-1 overflow-y-auto px-8 py-8">
      <div className="max-w-[1140px] mx-auto grid grid-cols-12 gap-8 items-start">
        {/* Left Column: Input Mode Switcher & Panel (7 cols) */}
        <section className="col-span-7 bg-surface border border-outline rounded-lg overflow-hidden">
          <div className="px-6 pt-5 pb-4 border-b border-outline">
            <h2 className="text-title-lg text-on-surface">Add client sources</h2>
            <p className="text-body-sm text-on-surface-secondary mt-0.5">
              Collect every brief, message thread, PDF, or audio recording before running Gemini
              analysis.
            </p>

            {/* 5 Source Mode Tabs */}
            <div className="mt-4 flex items-center gap-1.5 p-1 rounded-md bg-surface-secondary border border-outline">
              {INPUT_MODES.map((m) => {
                const active = m.id === activeMode;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleModeSwitch(m.id)}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sm text-label-lg transition-colors cursor-pointer ${
                      active
                        ? 'bg-surface text-on-surface shadow-xs font-medium'
                        : 'text-on-surface-secondary hover:text-on-surface'
                    }`}
                  >
                    <span className={active ? 'text-primary' : 'text-secondary-text'}>
                      {m.icon}
                    </span>
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleAddSource} className="p-6 space-y-4">
            <p className="text-body-sm text-secondary-text">{activeModeConfig.hint}</p>

            {error && (
              <div className="flex items-start gap-2.5 p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm">
                <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Video Mode: UI intact, explicitly marked Not enabled in this build */}
            {activeMode === 'video' ? (
              <div className="space-y-4">
                <div className="border-2 border-dashed border-outline rounded-lg p-8 text-center bg-surface-secondary/50">
                  <div className="w-10 h-10 rounded-md bg-surface border border-outline flex items-center justify-center mx-auto mb-3 text-secondary-text">
                    <FileVideo className="w-5 h-5" />
                  </div>
                  <p className="text-title-md text-on-surface">Not enabled in this build</p>
                  <p className="text-body-sm text-secondary-text mt-1 max-w-md mx-auto">
                    Video file ingestion is disabled for this prototype. Extract the audio track and
                    upload it in the <strong>Audio</strong> tab, or paste the call notes in{' '}
                    <strong>Transcript</strong>.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {/* Mode-Specific Fields */}
                <div className="grid grid-cols-12 gap-4">
                  <div className={activeMode === 'text' ? 'col-span-8' : 'col-span-12'}>
                    <label className="block text-label-lg text-on-surface mb-1.5">
                      Source title <span className="text-error">*</span>
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={
                        activeMode === 'text'
                          ? 'e.g., WhatsApp thread — Sarah (Client)'
                          : activeMode === 'file'
                          ? 'e.g., Meridian_Store_Brief.pdf'
                          : activeMode === 'audio'
                          ? 'e.g., Kickoff_Voice_Note.m4a'
                          : 'e.g., Discovery Call Transcript'
                      }
                      className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>

                  {activeMode === 'text' && (
                    <div className="col-span-4">
                      <label className="block text-label-lg text-on-surface mb-1.5">Channel</label>
                      <select
                        value={channel}
                        onChange={(e) => setChannel(e.target.value)}
                        className="w-full px-3 py-2 rounded-md bg-surface border border-outline-strong text-body-md text-on-surface focus:outline-none focus:border-primary"
                      >
                        <option value="WhatsApp">WhatsApp</option>
                        <option value="Email">Email</option>
                        <option value="Slack">Slack</option>
                        <option value="Notes">Meeting notes</option>
                      </select>
                    </div>
                  )}
                </div>

                {/* File / Audio Upload Dropzone (+ Google Drive in Files mode, Record button in Audio mode) */}
                {(activeMode === 'file' || activeMode === 'audio') && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-12 gap-3 items-stretch">
                      <div
                        onClick={() => fileInputRef.current?.click()}
                        className="col-span-7 border-2 border-dashed border-outline-strong/80 hover:border-primary/60 rounded-lg p-6 text-center bg-background/60 cursor-pointer transition-colors flex flex-col items-center justify-center"
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept={
                            activeMode === 'file'
                              ? '.pdf,.txt,.md,.csv,application/pdf,text/plain'
                              : 'audio/*,.m4a,.mp3,.wav,.ogg,.webm,.aac,.flac'
                          }
                          onChange={handleFileChange}
                          className="hidden"
                        />
                        <div className="w-10 h-10 rounded-md bg-surface border border-outline flex items-center justify-center mx-auto mb-2.5 text-primary">
                          {activeModeConfig.icon}
                        </div>
                        {selectedFile ? (
                          <div>
                            <p className="text-title-md text-on-surface">{selectedFile.name}</p>
                            <p className="text-label-sm text-secondary-text mt-0.5">
                              {formatBytes(selectedFile.size)} · Click to choose another file
                            </p>
                          </div>
                        ) : (
                          <div>
                            <p className="text-title-md text-on-surface">
                              Click to choose a {activeMode === 'file' ? 'PDF or text' : 'audio'} file
                            </p>
                            <p className="text-label-sm text-secondary-text mt-0.5">
                              {activeMode === 'file'
                                ? 'PDF (native Gemini extraction), TXT, MD, or CSV · Max 20 MB'
                                : 'MP3, M4A, WAV, OGG, WEBM, AAC, or FLAC · Max 20 MB'}
                            </p>
                          </div>
                        )}
                      </div>

                      {activeMode === 'file' && (
                        <div className="col-span-5 rounded-lg border border-outline bg-surface-secondary/45 p-5 flex flex-col items-center justify-center text-center gap-2.5">
                          <div className="w-10 h-10 rounded-md bg-surface border border-outline flex items-center justify-center text-primary">
                            <HardDrive className="w-4 h-4" />
                          </div>
                          <div>
                            <p className="text-title-md text-on-surface">Google Drive</p>
                            <p className="text-label-sm text-secondary-text mt-0.5">
                              PDF, audio, Google Docs, or plain text · Max 20 MB
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={!isGoogleSignedIn || driveImporting || driveReconnecting}
                            onClick={() => void handleImportFromDrive()}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md bg-surface border border-outline-strong text-label-md text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {driveImporting ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                                <span>Importing…</span>
                              </>
                            ) : (
                              <span>Import from Google Drive</span>
                            )}
                          </button>
                          {!isGoogleSignedIn && (
                            <p className="text-label-sm text-secondary-text">
                              Sign in with Google to use Drive
                            </p>
                          )}
                        </div>
                      )}

                      {activeMode === 'audio' && (
                        <div className="col-span-5 rounded-lg border border-outline bg-surface-secondary/45 p-5 flex flex-col items-center justify-center text-center gap-2.5">
                          <div
                            className={`w-10 h-10 rounded-md bg-surface border flex items-center justify-center ${
                              recorderState === 'recording'
                                ? 'border-error/40 text-error'
                                : 'border-outline text-primary'
                            }`}
                          >
                            <Mic className="w-4 h-4" />
                          </div>
                          <div>
                            <p className="text-title-md text-on-surface">
                              {recorderState === 'recording'
                                ? `Recording · ${formatDurationClock(recordingSeconds)}`
                                : recorderState === 'uploading'
                                ? 'Uploading recording'
                                : 'Record voice note'}
                            </p>
                            <p className="text-label-sm text-secondary-text mt-0.5">
                              {recorderState === 'recording'
                                ? 'Auto-stops at 30:00 or 20 MB'
                                : recorderState === 'uploading'
                                ? 'Sending audio to Gemini Transcribe…'
                                : 'Microphone · Max 30 min / 20 MB'}
                            </p>
                          </div>
                          {recorderState === 'recording' ? (
                            <button
                              type="button"
                              onClick={stopRecording}
                              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md bg-error text-on-primary text-label-md hover:bg-error/90 transition-colors cursor-pointer"
                            >
                              <Square className="w-3.5 h-3.5 fill-current" />
                              <span>Stop</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={recorderState === 'uploading'}
                              onClick={() => void handleStartRecording()}
                              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md bg-surface border border-outline-strong text-label-md text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {recorderState === 'uploading' ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                                  <span>Uploading…</span>
                                </>
                              ) : (
                                <>
                                  <Mic className="w-3.5 h-3.5 text-primary" />
                                  <span>Record</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {activeMode === 'file' && driveNotice && (
                      <div className="flex items-center gap-2 p-2.5 rounded-md bg-surface-secondary/70 border border-outline text-label-md text-on-surface-secondary">
                        <Info className="w-4 h-4 text-primary shrink-0" />
                        <span>{driveNotice}</span>
                      </div>
                    )}

                    {activeMode === 'file' && driveError && (
                      <div className="flex items-center justify-between gap-3 p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm">
                        <div className="flex items-start gap-2 min-w-0">
                          <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
                          <span>{driveError}</span>
                        </div>
                        {driveNeedsReconnect && isGoogleSignedIn && (
                          <button
                            type="button"
                            disabled={driveReconnecting}
                            onClick={() => void handleReconnectAndImport()}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-surface border border-error/30 text-label-sm text-on-error-bg hover:bg-error-bg cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            {driveReconnecting && <Loader2 className="w-3 h-3 animate-spin" />}
                            <span>Reconnect Drive</span>
                          </button>
                        )}
                      </div>
                    )}

                    {activeMode === 'audio' && recordNotice && (
                      <div className="flex items-center gap-2 p-2.5 rounded-md bg-surface-secondary/70 border border-outline text-label-md text-on-surface-secondary">
                        <Info className="w-4 h-4 text-primary shrink-0" />
                        <span>{recordNotice}</span>
                      </div>
                    )}

                    {activeMode === 'audio' && recordError && (
                      <div className="flex items-start gap-2 p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm">
                        <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
                        <span>{recordError}</span>
                      </div>
                    )}

                    {activeMode === 'audio' && (
                      <div className="w-52">
                        <label className="block text-label-md text-on-surface mb-1">
                          Duration (optional)
                        </label>
                        <input
                          type="text"
                          value={duration}
                          onChange={(e) => setDuration(e.target.value)}
                          placeholder="e.g., 2:15"
                          className="w-full px-3 py-1.5 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Transcript duration optional */}
                {activeMode === 'transcript' && (
                  <div className="w-52">
                    <label className="block text-label-md text-on-surface mb-1">
                      Recording duration (optional)
                    </label>
                    <input
                      type="text"
                      value={duration}
                      onChange={(e) => setDuration(e.target.value)}
                      placeholder="e.g., 14:30"
                      className="w-full px-3 py-1.5 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>
                )}

                {/* Text Content Area (shown for Text, Transcript, and plain-text File uploads) */}
                {(activeMode === 'text' ||
                  activeMode === 'transcript' ||
                  (activeMode === 'file' &&
                    selectedFile &&
                    !selectedFile.name.toLowerCase().endsWith('.pdf') &&
                    selectedFile.type !== 'application/pdf')) && (
                  <div>
                    <label className="block text-label-lg text-on-surface mb-1.5">
                      {activeMode === 'text'
                        ? 'Message or notes content'
                        : activeMode === 'transcript'
                        ? 'Transcript text'
                        : 'Extracted plain text preview'}
                      {(activeMode === 'text' || activeMode === 'transcript') && (
                        <span className="text-error"> *</span>
                      )}
                    </label>
                    <textarea
                      rows={7}
                      value={textBody}
                      onChange={(e) => setTextBody(e.target.value)}
                      placeholder={
                        activeMode === 'transcript'
                          ? '[0:00] Sarah: We need the navigation to highlight three main categories...'
                          : 'Paste client requirements, email copy, or WhatsApp messages here...'
                      }
                      className="w-full px-3.5 py-2.5 rounded-md bg-surface border border-outline-strong text-body-sm text-on-surface focus:outline-none focus:border-primary resize-y"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between pt-2">
                  <span className="text-label-sm text-secondary-text">
                    {activeMode === 'audio' ||
                    (activeMode === 'file' &&
                      selectedFile?.name.toLowerCase().endsWith('.pdf'))
                      ? 'Uploaded → Processing with Gemini → Ready'
                      : textBody.trim().length > 0
                      ? `${textBody.trim().length.toLocaleString()} characters`
                      : 'Stored verbatim as-is'}
                  </span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-on-primary text-label-lg hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {activeMode === 'audio'
                        ? 'Upload & transcribe'
                        : activeMode === 'file' &&
                          selectedFile?.name.toLowerCase().endsWith('.pdf')
                        ? 'Upload & extract PDF'
                        : 'Add source'}
                    </span>
                  </button>
                </div>
              </>
            )}
          </form>
        </section>

        {/* Right Column: Source List + Gemini Analysis Card (5 cols) */}
        <section className="col-span-5 space-y-5">
          <div className="bg-surface border border-outline rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-outline flex items-center justify-between">
              <div>
                <h2 className="text-title-lg text-on-surface">
                  Project sources ({sources.length})
                </h2>
                <p className="text-label-sm text-secondary-text mt-0.5">
                  Each source ingests independently. All must be Ready to analyze.
                </p>
              </div>
            </div>

            {sources.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-body-sm text-on-surface-secondary">
                  No sources added yet. Add text, a PDF, audio recording, or transcript on the left.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-outline">
                {sources.map((src) => {
                  const isBusy = busySourceIds.has(src.id);
                  const isExpanded = expandedSourceId === src.id;
                  // Rule: Never show a recording/source as analyzed before its source is Ready
                  const isAnalyzed =
                    src.status === 'ready' &&
                    analysisState.analyzedSourceIds.includes(src.id);

                  return (
                    <div key={src.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-sm bg-surface-secondary border border-outline flex items-center justify-center shrink-0 mt-0.5">
                            {sourceIcon(src.type)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSourceId(isExpanded ? null : src.id)
                                }
                                className="text-title-md text-on-surface hover:text-primary text-left truncate block max-w-full cursor-pointer"
                              >
                                {src.name}
                              </button>
                              {src.meta.sourceLabel === 'Google Drive' && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-sm bg-primary-container/60 border border-primary/20 text-on-primary-container text-label-sm shrink-0">
                                  Drive
                                </span>
                              )}
                            </div>
                            <div className="text-label-sm text-secondary-text flex items-center gap-2 mt-0.5 flex-wrap">
                              <span className="capitalize">{src.type}</span>
                              {src.meta.fileSize && <span>· {src.meta.fileSize}</span>}
                              {src.meta.duration && <span>· {src.meta.duration}</span>}
                              {src.meta.pages && <span>· {src.meta.pages}</span>}
                              {isAnalyzed && (
                                <span className="inline-flex items-center gap-1 text-on-confirmed-bg">
                                  · <CheckCircle2 className="w-3 h-3 text-confirmed" /> Analyzed
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <SourceStatusBadge status={src.status} />
                          <button
                            type="button"
                            disabled={isBusy || isAnalyzing}
                            onClick={() => handleRemoveSource(src.id)}
                            title="Remove source"
                            className="p-1.5 rounded-sm text-secondary-text hover:text-error hover:bg-error-bg/60 transition-colors cursor-pointer disabled:opacity-40"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {src.status === 'failed' && src.meta.errorMessage && (
                        <p className="text-label-sm text-on-error-bg bg-error-bg/70 border border-error/25 rounded-sm px-2.5 py-1.5">
                          {src.meta.errorMessage}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-2 pl-10">
                        <div>
                          {(src.status === 'failed' || src.status === 'uploaded') && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRetrySource(src)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-primary-container text-on-primary-container text-label-sm hover:bg-primary-container/80 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                              <span>{src.status === 'failed' ? 'Retry' : 'Ingest now'}</span>
                            </button>
                          )}
                        </div>

                        {src.text && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSourceId(isExpanded ? null : src.id)
                            }
                            className="text-label-sm text-primary hover:underline cursor-pointer"
                          >
                            {isExpanded ? 'Hide extracted text' : 'Preview text'}
                          </button>
                        )}
                      </div>

                      {isExpanded && src.text && (
                        <div className="ml-10 p-3 rounded-md bg-background border border-outline text-body-sm text-on-surface-secondary whitespace-pre-wrap max-h-52 overflow-y-auto">
                          {src.text}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Analyze with Gemini Card */}
          <div className="bg-surface border border-outline rounded-lg p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-title-md text-on-surface">Gemini analysis</span>
              <AnalysisStatusBadge state={analysisState} />
            </div>

            <button
              type="button"
              disabled={!allSourcesReady || isAnalyzing}
              onClick={() => void onRunAnalysis()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-primary text-on-primary text-label-lg font-medium hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isAnalyzing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>
                {isAnalyzing
                  ? 'Analyzing sources…'
                  : requirementCount > 0
                  ? 'Re-analyze with Gemini'
                  : 'Analyze with Gemini'}
              </span>
            </button>

            {!allSourcesReady && (
              <p className="text-label-sm text-secondary-text text-center">
                {sources.length === 0
                  ? 'Add at least one source to enable analysis.'
                  : 'All sources must have status Ready before analyzing.'}
              </p>
            )}

            {analysisState.status === 'failed' && analysisState.errorMessage && (
              <div className="space-y-2 p-3 rounded-md bg-error-bg border border-error/25 text-on-error-bg text-body-sm">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
                  <span>{analysisState.errorMessage}</span>
                </div>
                {allSourcesReady && (
                  <button
                    type="button"
                    onClick={() => void onRunAnalysis()}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-sm bg-surface border border-error/30 text-label-md text-on-error-bg hover:bg-error-bg cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry analysis</span>
                  </button>
                )}
              </div>
            )}

            {(analysisState.status === 'completed' ||
              analysisState.status === 'needs_attention') && (
              <div className="flex items-start gap-2 p-3 rounded-md bg-surface-secondary/70 border border-outline text-body-sm text-on-surface-secondary">
                <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <span>
                  {analysisState.status === 'needs_attention'
                    ? `Analysis finished with ${analysisState.attentionCount} item${
                        analysisState.attentionCount === 1 ? '' : 's'
                      } needing human attention (unclear, missing, or unverified quotes).`
                    : 'All extracted requirements verified cleanly against source quotes.'}
                </span>
              </div>
            )}

            {requirementCount > 0 && (
              <button
                type="button"
                onClick={onGoToAnalysis}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-surface border border-outline-strong text-label-lg text-on-surface hover:bg-surface-secondary transition-colors cursor-pointer"
              >
                <span>Open Analysis ({requirementCount} requirements)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
