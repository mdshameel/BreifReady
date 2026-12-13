import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_INGEST_BYTES } from './api';
import {
  classifyDriveFile,
  DOCX_MIME,
  downloadDriveFile,
  DriveApiError,
  GOOGLE_DOC_MIME,
  inferAudioMimeType,
  uploadDocxToGoogleDrive,
} from './googleDrive';

describe('googleDrive.classifyDriveFile', () => {
  it('classifies PDF files by MIME type or extension', () => {
    assert.equal(
      classifyDriveFile({
        id: 'pdf-1',
        name: 'Meridian_Brief_v2.pdf',
        mimeType: 'application/pdf',
      }),
      'pdf'
    );
    assert.equal(
      classifyDriveFile({
        id: 'pdf-2',
        name: 'ClientBrief.PDF',
        mimeType: 'application/octet-stream',
      }),
      'pdf'
    );
  });

  it('classifies supported audio formats including M4A, MP3, WAV, OGG, AAC, FLAC', () => {
    const cases = [
      { name: 'Client_call_voicenote.m4a', mimeType: 'audio/x-m4a' },
      { name: 'Kickoff.mp3', mimeType: 'audio/mpeg' },
      { name: 'Interview.wav', mimeType: 'audio/wav' },
      { name: 'Notes.ogg', mimeType: 'audio/ogg' },
      { name: 'Briefing.aac', mimeType: 'audio/aac' },
      { name: 'Studio.flac', mimeType: 'audio/flac' },
      { name: 'Fallback.m4a', mimeType: '' },
    ];
    for (const c of cases) {
      assert.equal(
        classifyDriveFile({ id: 'a1', name: c.name, mimeType: c.mimeType }),
        'audio'
      );
    }
    assert.equal(inferAudioMimeType('Client_call_voicenote.m4a', ''), 'audio/mp4');
    assert.equal(inferAudioMimeType('Client_call_voicenote.m4a', 'audio/x-m4a'), 'audio/x-m4a');
  });

  it('classifies Google Docs and plain text files', () => {
    assert.equal(
      classifyDriveFile({
        id: 'doc-1',
        name: 'Discovery Notes',
        mimeType: GOOGLE_DOC_MIME,
      }),
      'google_doc'
    );
    assert.equal(
      classifyDriveFile({
        id: 'txt-1',
        name: 'requirements.txt',
        mimeType: 'text/plain',
      }),
      'text'
    );
  });

  it('rejects unsupported file types with a clear DriveApiError', () => {
    assert.throws(
      () =>
        classifyDriveFile({
          id: 'sheet-1',
          name: 'Budget.xlsx',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      (err: unknown) =>
        err instanceof DriveApiError &&
        err.code === 'unsupported' &&
        err.message.includes('Budget.xlsx')
    );
  });
});

describe('googleDrive.downloadDriveFile', () => {
  it('exports Google Docs as plain text using Drive v3 export endpoint', async () => {
    let requestedUrl = '';
    let authHeader = '';

    const mockFetch: typeof fetch = async (input, init) => {
      requestedUrl = String(input);
      const headers = new Headers(init?.headers);
      authHeader = headers.get('Authorization') || '';
      return new Response('  Project kickoff summary\nLaunch date: Oct 15  ', {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    };

    const result = await downloadDriveFile(
      'test-access-token',
      {
        id: 'gdoc-123',
        name: 'Discovery Notes',
        mimeType: GOOGLE_DOC_MIME,
      },
      mockFetch
    );

    assert.equal(
      requestedUrl,
      'https://www.googleapis.com/drive/v3/files/gdoc-123/export?mimeType=text%2Fplain'
    );
    assert.equal(authHeader, 'Bearer test-access-token');
    assert.equal(result.kind, 'google_doc');
    if (result.kind === 'google_doc') {
      assert.equal(result.text, 'Project kickoff summary\nLaunch date: Oct 15');
      assert.equal(result.fileName, 'Discovery Notes');
    }
  });

  it('downloads PDF and audio as raw media (alt=media) and wraps them in a File', async () => {
    const urls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      urls.push(String(input));
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
      });
    };

    const pdfResult = await downloadDriveFile(
      'tok',
      {
        id: 'pdf-99',
        name: 'Meridian_Brief_v2.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 4,
      },
      mockFetch
    );

    assert.equal(pdfResult.kind, 'pdf');
    if (pdfResult.kind === 'pdf') {
      assert.equal(pdfResult.file.name, 'Meridian_Brief_v2.pdf');
      assert.equal(pdfResult.file.type, 'application/pdf');
      assert.equal(pdfResult.sizeBytes, 4);
    }

    const audioResult = await downloadDriveFile(
      'tok',
      {
        id: 'aud-77',
        name: 'Client_call_voicenote.m4a',
        mimeType: 'audio/mp4',
        sizeBytes: 4,
      },
      mockFetch
    );

    assert.equal(audioResult.kind, 'audio');
    if (audioResult.kind === 'audio') {
      assert.equal(audioResult.file.name, 'Client_call_voicenote.m4a');
      assert.equal(audioResult.file.type, 'audio/mp4');
    }

    assert.deepEqual(urls, [
      'https://www.googleapis.com/drive/v3/files/pdf-99?alt=media',
      'https://www.googleapis.com/drive/v3/files/aud-77?alt=media',
    ]);
  });

  it('enforces the 20 MB limit before downloading when Picker reports sizeBytes', async () => {
    let fetchCalled = false;
    const mockFetch: typeof fetch = async () => {
      fetchCalled = true;
      return new Response('', { status: 200 });
    };

    await assert.rejects(
      () =>
        downloadDriveFile(
          'tok',
          {
            id: 'huge-1',
            name: 'HugeBrief.pdf',
            mimeType: 'application/pdf',
            sizeBytes: MAX_INGEST_BYTES + 1,
          },
          mockFetch
        ),
      (err: unknown) =>
        err instanceof DriveApiError &&
        err.code === 'too_large' &&
        err.message.includes('20 MB')
    );
    assert.equal(fetchCalled, false);
  });

  it('enforces the 20 MB limit via Content-Length response header', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(new Uint8Array([1]), {
        status: 200,
        headers: { 'content-length': String(MAX_INGEST_BYTES + 512) },
      });

    await assert.rejects(
      () =>
        downloadDriveFile(
          'tok',
          {
            id: 'huge-2',
            name: 'LargeRecording.m4a',
            mimeType: 'audio/mp4',
          },
          mockFetch
        ),
      (err: unknown) => err instanceof DriveApiError && err.code === 'too_large'
    );
  });

  it('maps 401/403/404 and missing token to clean messages without raw JSON', async () => {
    await assert.rejects(
      () =>
        downloadDriveFile('', {
          id: 'x',
          name: 'a.pdf',
          mimeType: 'application/pdf',
        }),
      (err: unknown) => err instanceof DriveApiError && err.code === 'token_missing'
    );

    const statusCases: Array<{ status: number; expectedCode: DriveApiError['code'] }> = [
      { status: 401, expectedCode: 'token_expired' },
      { status: 403, expectedCode: 'forbidden' },
      { status: 404, expectedCode: 'not_found' },
    ];

    for (const sc of statusCases) {
      const mockFetch: typeof fetch = async () =>
        new Response('{"error":{"code":401,"message":"Invalid Credentials"}}', {
          status: sc.status,
          headers: { 'content-type': 'application/json' },
        });

      await assert.rejects(
        () =>
          downloadDriveFile(
            'expired-tok',
            { id: 'f1', name: 'Brief.pdf', mimeType: 'application/pdf' },
            mockFetch
          ),
        (err: unknown) =>
          err instanceof DriveApiError &&
          err.code === sc.expectedCode &&
          !err.message.includes('{')
      );
    }
  });
});

describe('googleDrive.uploadDocxToGoogleDrive', () => {
  it('uploads DOCX via Drive v3 multipart endpoint and returns webViewLink', async () => {
    let capturedUrl = '';
    let capturedMethod = '';
    let capturedAuth = '';
    let capturedContentType = '';
    let capturedBodyText = '';

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedMethod = init?.method || '';
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get('Authorization') || '';
      capturedContentType = headers.get('Content-Type') || '';
      if (init?.body instanceof Blob) {
        capturedBodyText = await init.body.text();
      }
      return new Response(
        JSON.stringify({
          id: 'drive-file-42',
          name: 'Meridian_Requirements_Brief.docx',
          webViewLink: 'https://drive.google.com/file/d/drive-file-42/view',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const docxBlob = new Blob(['PK\x03\x04mock-docx-bytes'], { type: DOCX_MIME });
    const result = await uploadDocxToGoogleDrive(
      'live-token',
      docxBlob,
      'Meridian_Requirements_Brief.docx',
      mockFetch
    );

    assert.equal(
      capturedUrl,
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink'
    );
    assert.equal(capturedMethod, 'POST');
    assert.equal(capturedAuth, 'Bearer live-token');
    assert.ok(capturedContentType.startsWith('multipart/related; boundary=briefready_'));
    assert.ok(capturedBodyText.includes('"name":"Meridian_Requirements_Brief.docx"'));
    assert.ok(capturedBodyText.includes(DOCX_MIME));

    assert.deepEqual(result, {
      fileId: 'drive-file-42',
      name: 'Meridian_Requirements_Brief.docx',
      webViewLink: 'https://drive.google.com/file/d/drive-file-42/view',
    });
  });

  it('handles missing token, 401 expiry, and network failure gracefully', async () => {
    const docxBlob = new Blob(['mock'], { type: DOCX_MIME });

    await assert.rejects(
      () => uploadDocxToGoogleDrive('', docxBlob, 'Brief.docx'),
      (err: unknown) => err instanceof DriveApiError && err.code === 'token_missing'
    );

    await assert.rejects(
      () =>
        uploadDocxToGoogleDrive('tok', docxBlob, 'Brief.docx', async () =>
          new Response('{}', { status: 401 })
        ),
      (err: unknown) => err instanceof DriveApiError && err.code === 'token_expired'
    );

    await assert.rejects(
      () =>
        uploadDocxToGoogleDrive('tok', docxBlob, 'Brief.docx', async () => {
          throw new TypeError('Failed to fetch');
        }),
      (err: unknown) =>
        err instanceof DriveApiError &&
        err.code === 'network' &&
        err.message.includes('local export')
    );
  });
});
