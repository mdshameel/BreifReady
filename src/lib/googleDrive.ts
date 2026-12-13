import { MAX_INGEST_BYTES } from './api';

export const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';
export const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const DRIVE_PICKER_MIME_TYPES = [
  'application/pdf',
  GOOGLE_DOC_MIME,
  'text/plain',
  'text/markdown',
  'text/csv',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/aac',
  'audio/flac',
  'audio/x-flac',
] as const;

const AUDIO_EXTENSIONS = ['.mp3', '.m4a', '.wav', '.ogg', '.aac', '.flac'];
const TEXT_EXTENSIONS = ['.txt', '.md', '.csv'];

export type DriveErrorCode =
  | 'token_missing'
  | 'token_expired'
  | 'forbidden'
  | 'not_found'
  | 'too_large'
  | 'empty_file'
  | 'unsupported'
  | 'picker_load_failed'
  | 'network'
  | 'unknown';

export class DriveApiError extends Error {
  readonly code: DriveErrorCode;

  constructor(code: DriveErrorCode, message: string) {
    super(message);
    this.name = 'DriveApiError';
    this.code = code;
  }
}

export interface PickedDriveFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
}

export type DrivePickerOutcome =
  | { status: 'picked'; file: PickedDriveFile }
  | { status: 'cancelled' };

export type DriveFileKind = 'pdf' | 'audio' | 'google_doc' | 'text';

export type DownloadedDriveFile =
  | {
      kind: 'pdf' | 'audio';
      file: File;
      fileName: string;
      sizeBytes: number;
    }
  | {
      kind: 'google_doc' | 'text';
      text: string;
      fileName: string;
      sizeBytes: number;
    };

export interface DriveUploadResult {
  fileId: string;
  name: string;
  webViewLink: string;
}

interface GooglePickerDoc {
  id?: string;
  name?: string;
  mimeType?: string;
  sizeBytes?: number;
}

interface GooglePickerResponse {
  action?: string;
  docs?: GooglePickerDoc[];
}

interface GooglePickerDocsView {
  setMimeTypes(mimeTypes: string): GooglePickerDocsView;
  setIncludeFolders(include: boolean): GooglePickerDocsView;
  setSelectFolderEnabled(enabled: boolean): GooglePickerDocsView;
}

interface GooglePickerInstance {
  setVisible(visible: boolean): void;
}

interface GooglePickerBuilder {
  addView(view: unknown): GooglePickerBuilder;
  setOAuthToken(token: string): GooglePickerBuilder;
  setCallback(callback: (data: GooglePickerResponse) => void): GooglePickerBuilder;
  setOrigin(origin: string): GooglePickerBuilder;
  setTitle(title: string): GooglePickerBuilder;
  build(): GooglePickerInstance;
}

declare global {
  interface Window {
    gapi?: {
      load: (apiName: string, options: { callback: () => void; onerror?: () => void }) => void;
    };
    google?: {
      picker?: {
        ViewId: {
          DOCS: string;
        };
        Action: {
          PICKED: string;
          CANCEL: string;
        };
        DocsView: new (viewId?: string) => GooglePickerDocsView;
        PickerBuilder: new () => GooglePickerBuilder;
      };
    };
  }
}

function formatDriveBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function hasAnyExtension(fileName: string, extensions: string[]): boolean {
  const lower = fileName.toLowerCase();
  return extensions.some((ext) => lower.endsWith(ext));
}

export function inferAudioMimeType(fileName: string, reportedMimeType: string): string {
  if (reportedMimeType && reportedMimeType.startsWith('audio/')) {
    return reportedMimeType;
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.flac')) return 'audio/flac';
  return 'audio/mpeg';
}

export function classifyDriveFile(file: PickedDriveFile): DriveFileKind {
  const mime = (file.mimeType || '').toLowerCase();
  const name = file.name || '';

  if (mime === GOOGLE_DOC_MIME) {
    return 'google_doc';
  }
  if (mime === 'application/pdf' || name.toLowerCase().endsWith('.pdf')) {
    return 'pdf';
  }
  if (mime.startsWith('audio/') || hasAnyExtension(name, AUDIO_EXTENSIONS)) {
    return 'audio';
  }
  if (mime.startsWith('text/') || hasAnyExtension(name, TEXT_EXTENSIONS)) {
    return 'text';
  }

  throw new DriveApiError(
    'unsupported',
    `"${name || 'Selected file'}" is not a supported type. Pick a PDF, audio (MP3, M4A, WAV, OGG, AAC, FLAC), Google Doc, or plain text file.`
  );
}

let pickerScriptPromise: Promise<void> | null = null;

function ensureGooglePickerLoaded(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(
      new DriveApiError('picker_load_failed', 'Google Picker is only available in the browser.')
    );
  }
  if (window.google?.picker?.PickerBuilder) {
    return Promise.resolve();
  }
  if (pickerScriptPromise) {
    return pickerScriptPromise;
  }

  pickerScriptPromise = new Promise<void>((resolve, reject) => {
    const loadPickerModule = () => {
      if (!window.gapi?.load) {
        pickerScriptPromise = null;
        reject(
          new DriveApiError(
            'picker_load_failed',
            'Could not initialize Google Picker. Please try again.'
          )
        );
        return;
      }
      window.gapi.load('picker', {
        callback: () => {
          if (window.google?.picker?.PickerBuilder) {
            resolve();
          } else {
            pickerScriptPromise = null;
            reject(
              new DriveApiError(
                'picker_load_failed',
                'Google Picker failed to load. Please try again.'
              )
            );
          }
        },
        onerror: () => {
          pickerScriptPromise = null;
          reject(
            new DriveApiError(
              'picker_load_failed',
              'Could not load Google Picker. Check your connection and try again.'
            )
          );
        },
      });
    };

    if (window.gapi?.load) {
      loadPickerModule();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://apis.google.com/js/api.js"]'
    );
    if (existing) {
      existing.addEventListener('load', loadPickerModule, { once: true });
      existing.addEventListener(
        'error',
        () => {
          pickerScriptPromise = null;
          reject(
            new DriveApiError(
              'picker_load_failed',
              'Could not load Google Picker script. Check your connection and try again.'
            )
          );
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.defer = true;
    script.onload = loadPickerModule;
    script.onerror = () => {
      pickerScriptPromise = null;
      reject(
        new DriveApiError(
          'picker_load_failed',
          'Could not load Google Picker script. Check your connection and try again.'
        )
      );
    };
    document.head.appendChild(script);
  });

  return pickerScriptPromise;
}

function getPickerOrigin(): string {
  const ancestors = window.location.ancestorOrigins;
  if (ancestors && ancestors.length > 0) {
    return ancestors[ancestors.length - 1];
  }
  return window.location.origin;
}

/**
 * Opens the Google Picker widget configured for PDF, supported audio, Google Docs, and plain text.
 * Follows the official AI Studio Picker pattern (OAuth token + origin, no developer key).
 */
export async function openGoogleDrivePicker(
  accessToken: string
): Promise<DrivePickerOutcome> {
  if (!accessToken) {
    throw new DriveApiError(
      'token_missing',
      'Google Drive authorization is needed. Reconnect Google Drive to continue.'
    );
  }

  await ensureGooglePickerLoaded();
  const pickerApi = window.google?.picker;
  if (!pickerApi) {
    throw new DriveApiError(
      'picker_load_failed',
      'Google Picker is unavailable right now. Please try again.'
    );
  }

  return new Promise<DrivePickerOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: DrivePickerOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    const view = new pickerApi.DocsView(pickerApi.ViewId.DOCS)
      .setMimeTypes(DRIVE_PICKER_MIME_TYPES.join(','))
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false);

    const picker = new pickerApi.PickerBuilder()
      .addView(view)
      .setOAuthToken(accessToken)
      .setOrigin(getPickerOrigin())
      .setTitle('Import source from Google Drive')
      .setCallback((data: GooglePickerResponse) => {
        if (data.action === pickerApi.Action.PICKED) {
          const doc = data.docs?.[0];
          if (!doc?.id) {
            finish({ status: 'cancelled' });
            return;
          }
          finish({
            status: 'picked',
            file: {
              id: doc.id,
              name: doc.name || 'Drive file',
              mimeType: doc.mimeType || '',
              sizeBytes: typeof doc.sizeBytes === 'number' ? doc.sizeBytes : undefined,
            },
          });
        } else if (data.action === pickerApi.Action.CANCEL) {
          finish({ status: 'cancelled' });
        }
      })
      .build();

    picker.setVisible(true);
  });
}

function mapDriveHttpError(status: number, actionLabel: string): DriveApiError {
  if (status === 401) {
    return new DriveApiError(
      'token_expired',
      'Your Google Drive session expired. Reconnect Google Drive and try again.'
    );
  }
  if (status === 403) {
    return new DriveApiError(
      'forbidden',
      'Google Drive permission was denied. Reconnect Google Drive and grant file access.'
    );
  }
  if (status === 404) {
    return new DriveApiError(
      'not_found',
      'Could not find or access that file in Google Drive. Try selecting it again.'
    );
  }
  return new DriveApiError(
    'unknown',
    `${actionLabel} failed (HTTP ${status}). Please try again.`
  );
}

/**
 * Fetches bytes (or exports plain text for Google Docs) for a file picked via Google Picker.
 * Enforces the 20 MB limit before and after download.
 */
export async function downloadDriveFile(
  accessToken: string,
  pickedFile: PickedDriveFile,
  fetchImpl: typeof fetch = fetch
): Promise<DownloadedDriveFile> {
  if (!accessToken) {
    throw new DriveApiError(
      'token_missing',
      'Google Drive authorization is needed. Reconnect Google Drive to continue.'
    );
  }

  const kind = classifyDriveFile(pickedFile);

  if (typeof pickedFile.sizeBytes === 'number' && pickedFile.sizeBytes > MAX_INGEST_BYTES) {
    throw new DriveApiError(
      'too_large',
      `"${pickedFile.name}" (${formatDriveBytes(pickedFile.sizeBytes)}) exceeds the 20 MB size limit.`
    );
  }

  const encodedId = encodeURIComponent(pickedFile.id);
  const url =
    kind === 'google_doc'
      ? `https://www.googleapis.com/drive/v3/files/${encodedId}/export?mimeType=text%2Fplain`
      : `https://www.googleapis.com/drive/v3/files/${encodedId}?alt=media`;

  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new DriveApiError(
      'network',
      'Could not reach Google Drive. Check your connection and try again.'
    );
  }

  if (!res.ok) {
    throw mapDriveHttpError(res.status, 'Google Drive download');
  }

  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_INGEST_BYTES) {
      throw new DriveApiError(
        'too_large',
        `"${pickedFile.name}" (${formatDriveBytes(contentLength)}) exceeds the 20 MB size limit.`
      );
    }
  }

  if (kind === 'google_doc' || kind === 'text') {
    const text = await res.text();
    const sizeBytes = new TextEncoder().encode(text).byteLength;
    if (sizeBytes > MAX_INGEST_BYTES) {
      throw new DriveApiError(
        'too_large',
        `"${pickedFile.name}" (${formatDriveBytes(sizeBytes)}) exceeds the 20 MB size limit.`
      );
    }
    if (!text.trim()) {
      throw new DriveApiError('empty_file', `"${pickedFile.name}" is empty.`);
    }
    return {
      kind,
      text: text.trim(),
      fileName: pickedFile.name,
      sizeBytes,
    };
  }

  const blob = await res.blob();
  if (blob.size === 0) {
    throw new DriveApiError('empty_file', `"${pickedFile.name}" is empty.`);
  }
  if (blob.size > MAX_INGEST_BYTES) {
    throw new DriveApiError(
      'too_large',
      `"${pickedFile.name}" (${formatDriveBytes(blob.size)}) exceeds the 20 MB size limit.`
    );
  }

  const normalizedMime =
    kind === 'pdf'
      ? 'application/pdf'
      : inferAudioMimeType(pickedFile.name, pickedFile.mimeType || blob.type);

  const file = new File([blob], pickedFile.name, { type: normalizedMime });
  return {
    kind,
    file,
    fileName: pickedFile.name,
    sizeBytes: blob.size,
  };
}

/**
 * Uploads the generated DOCX blob to Google Drive using Drive v3 multipart upload.
 */
export async function uploadDocxToGoogleDrive(
  accessToken: string,
  docxBlob: Blob,
  fileName: string,
  fetchImpl: typeof fetch = fetch
): Promise<DriveUploadResult> {
  if (!accessToken) {
    throw new DriveApiError(
      'token_missing',
      'Google Drive authorization is needed. Reconnect Google Drive to save.'
    );
  }

  const boundary = `briefready_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = JSON.stringify({
    name: fileName,
    mimeType: DOCX_MIME,
  });

  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
    `--${boundary}\r\nContent-Type: ${DOCX_MIME}\r\n\r\n`,
    docxBlob,
    `\r\n--${boundary}--`,
  ]);

  let res: Response;
  try {
    res = await fetchImpl(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    );
  } catch {
    throw new DriveApiError(
      'network',
      'Could not reach Google Drive. Your local export is still available.'
    );
  }

  if (!res.ok) {
    throw mapDriveHttpError(res.status, 'Saving to Google Drive');
  }

  let parsed: { id?: string; name?: string; webViewLink?: string };
  try {
    parsed = (await res.json()) as { id?: string; name?: string; webViewLink?: string };
  } catch {
    throw new DriveApiError(
      'unknown',
      'Google Drive returned an unexpected response. Please try again.'
    );
  }

  if (!parsed.id) {
    throw new DriveApiError(
      'unknown',
      'Google Drive did not return a file ID. Please try again.'
    );
  }

  return {
    fileId: parsed.id,
    name: parsed.name || fileName,
    webViewLink: parsed.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(parsed.id)}/view`,
  };
}
