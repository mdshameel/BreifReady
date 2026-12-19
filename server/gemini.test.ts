import assert from 'node:assert/strict';
import test from 'node:test';
import {
  estimateAudioDurationSeconds,
  extractWordInfoAnnotations,
  formatGroupedSegments,
  GeminiApiError,
  groupWordsIntoSegments,
  mapTranscribeSpeaker,
  parseModelJsonResponse,
  parseOffsetSeconds,
  runAudioIngestPipeline,
  sanitizeSnippet,
  stripMarkdownCodeFences,
  TRANSCRIBE_MODEL,
  type TranscribeWordInfo,
} from './gemini.ts';

const isReqsPayload = (v: unknown): v is { requirements: Array<{ title: string }> } => {
  if (!v || typeof v !== 'object') return false;
  const obj = v as { requirements?: unknown };
  return (
    Array.isArray(obj.requirements) &&
    obj.requirements.every(
      (r) => r !== null && typeof r === 'object' && typeof (r as { title?: unknown }).title === 'string'
    )
  );
};

test('stripMarkdownCodeFences removes ```json fences cleanly', () => {
  assert.equal(stripMarkdownCodeFences('```json\n{"ok":true}\n```'), '{"ok":true}');
  assert.equal(stripMarkdownCodeFences('```\n[1,2,3]\n```'), '[1,2,3]');
  assert.equal(stripMarkdownCodeFences('{"plain":1}'), '{"plain":1}');
});

test('sanitizeSnippet redacts API keys and truncates to 200 chars', () => {
  const raw = 'Error calling endpoint with AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123456 ' + 'x'.repeat(250);
  const cleaned = sanitizeSnippet(raw);
  assert.ok(!cleaned.includes('AIzaSy'));
  assert.ok(cleaned.includes('[REDACTED_KEY]'));
  assert.ok(cleaned.length <= 200);
});

test('parseModelJsonResponse parses valid fenced JSON and validates schema', () => {
  const result = parseModelJsonResponse(
    {
      text: '```json\n{"requirements":[{"title":"Use Stripe Checkout"}]}\n```',
      candidates: [{ finishReason: 'STOP' as never }],
    },
    isReqsPayload
  );
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.requirements[0].title, 'Use Stripe Checkout');
  }
});

test('parseModelJsonResponse marks invalid JSON as retryable invalid_model_output', () => {
  const result = parseModelJsonResponse(
    {
      text: '<!DOCTYPE html><html>Error</html>',
      candidates: [{ finishReason: 'STOP' as never }],
    },
    isReqsPayload
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.retryable, true);
    assert.equal(result.code, 'invalid_model_output');
  }
});

test('parseModelJsonResponse marks schema mismatch as retryable invalid_model_output', () => {
  const result = parseModelJsonResponse(
    {
      text: '{"wrongKey": 123}',
      candidates: [{ finishReason: 'STOP' as never }],
    },
    isReqsPayload
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.retryable, true);
    assert.equal(result.code, 'invalid_model_output');
  }
});

test('parseModelJsonResponse returns non-retryable response_blocked on prompt blockReason', () => {
  const result = parseModelJsonResponse(
    {
      text: '',
      promptFeedback: { blockReason: 'SAFETY' as never },
      candidates: [],
    },
    isReqsPayload
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.retryable, false);
    assert.equal(result.code, 'response_blocked');
    assert.ok(result.message.includes('SAFETY'));
  }
});

test('parseModelJsonResponse returns non-retryable response_blocked on empty SAFETY finishReason', () => {
  const result = parseModelJsonResponse(
    {
      text: '',
      candidates: [{ finishReason: 'SAFETY' as never }],
    },
    isReqsPayload
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.retryable, false);
    assert.equal(result.code, 'response_blocked');
    assert.ok(result.message.includes('SAFETY'));
  }
});

test('parseModelJsonResponse detects truncated MAX_TOKENS JSON as retryable', () => {
  const result = parseModelJsonResponse(
    {
      text: '{"requirements":[{"title":"Half written',
      candidates: [{ finishReason: 'MAX_TOKENS' as never }],
    },
    isReqsPayload
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.retryable, true);
    assert.equal(result.code, 'invalid_model_output');
    assert.ok(result.message.includes('MAX_TOKENS'));
  }
});

test('TRANSCRIBE_MODEL constant is set to gemini-3.5-transcribe', () => {
  assert.equal(TRANSCRIBE_MODEL, 'gemini-3.5-transcribe');
});

test('parseOffsetSeconds parses protobuf Duration strings and fallbacks accurately', () => {
  assert.equal(parseOffsetSeconds('0s'), 0);
  assert.equal(parseOffsetSeconds('0.700s'), 0.7);
  assert.equal(parseOffsetSeconds('65.250s'), 65.25);
  assert.equal(parseOffsetSeconds('1500ms'), 1.5);
  assert.equal(parseOffsetSeconds('1:14'), 74);
  assert.equal(parseOffsetSeconds(14.5), 14.5);
  assert.equal(parseOffsetSeconds(null), null);
  assert.equal(parseOffsetSeconds(''), null);
});

test('mapTranscribeSpeaker maps spk_1/spk_2 and 0-indexed spk:0/spk:1 cleanly', () => {
  assert.equal(mapTranscribeSpeaker('spk_1', { hasZeroIndexed: false }), 'Speaker 1');
  assert.equal(mapTranscribeSpeaker('spk_2', { hasZeroIndexed: false }), 'Speaker 2');
  assert.equal(mapTranscribeSpeaker('spk:0', { hasZeroIndexed: true, usesColon: true }), 'Speaker 1');
  assert.equal(mapTranscribeSpeaker('spk:1', { hasZeroIndexed: true, usesColon: true }), 'Speaker 2');
  assert.equal(mapTranscribeSpeaker('spk_0', { hasZeroIndexed: true }), 'Speaker 1');
  assert.equal(mapTranscribeSpeaker('Marcus'), 'Marcus');
  assert.equal(mapTranscribeSpeaker(''), 'Speaker 1');
});

test('extractWordInfoAnnotations and groupWordsIntoSegments split on speaker change, >2s pause, and 30 words', () => {
  const mockInteraction = {
    steps: [
      {
        type: 'model_output',
        content: [
          {
            type: 'text',
            text: 'We need Stripe checkout. Yes, confirmed. Wait pause here.',
            annotations: [
              { type: 'word_info', text: 'We', start_offset: '0.200s', end_offset: '0.500s', speaker: 'spk_1' },
              { type: 'word_info', text: 'need', start_offset: '0.500s', end_offset: '0.800s', speaker: 'spk_1' },
              { type: 'word_info', text: 'Stripe', start_offset: '0.800s', end_offset: '1.200s', speaker: 'spk_1' },
              { type: 'word_info', text: 'checkout.', start_offset: '1.200s', end_offset: '1.800s', speaker: 'spk_1' },
              // Pause <= 2s same speaker stays in same segment:
              { type: 'word_info', text: 'Now.', start_offset: '3.200s', end_offset: '3.500s', speaker: 'spk_1' },
              // Pause > 2s (3.5s -> 6.0s) triggers new segment even for same speaker:
              { type: 'word_info', text: 'Also', start_offset: '6.000s', end_offset: '6.300s', speaker: 'spk_1' },
              { type: 'word_info', text: 'shipping.', start_offset: '6.300s', end_offset: '6.900s', speaker: 'spk_1' },
              // Speaker change triggers new segment:
              { type: 'word_info', text: 'Yes,', start_offset: '14.200s', end_offset: '14.500s', speaker: 'spk_2' },
              { type: 'word_info', text: 'confirmed.', start_offset: '14.500s', end_offset: '15.100s', speaker: 'spk_2' },
            ],
          },
        ],
      },
    ],
  };

  const words = extractWordInfoAnnotations(mockInteraction);
  assert.equal(words.length, 9);

  const segments = groupWordsIntoSegments(words);
  assert.equal(segments.length, 3);
  assert.deepEqual(
    segments.map((s) => ({ timestamp: s.timestamp, speaker: s.speaker, text: s.text })),
    [
      { timestamp: '0:00', speaker: 'Speaker 1', text: 'We need Stripe checkout. Now.' },
      { timestamp: '0:06', speaker: 'Speaker 1', text: 'Also shipping.' },
      { timestamp: '0:14', speaker: 'Speaker 2', text: 'Yes, confirmed.' },
    ]
  );

  const formatted = formatGroupedSegments(segments, true);
  assert.equal(
    formatted.text,
    '[0:00] Speaker 1: We need Stripe checkout. Now.\n[0:06] Speaker 1: Also shipping.\n[0:14] Speaker 2: Yes, confirmed.'
  );
  assert.equal(formatted.segmentCount, 3);
  assert.equal(formatted.lastTimestamp, '0:14');
  assert.equal(formatted.usedFilesApi, true);
});

test('groupWordsIntoSegments handles 0-indexed spk:0/spk:1 and splits after 30 words', () => {
  const words: TranscribeWordInfo[] = [];
  for (let i = 0; i < 35; i++) {
    const startSec = i * 0.5;
    words.push({
      text: `w${i + 1}`,
      start_offset: `${startSec}s`,
      end_offset: `${startSec + 0.4}s`,
      speaker: 'spk:0',
    });
  }
  words.push({
    text: 'Agreed.',
    start_offset: '20.000s',
    end_offset: '20.500s',
    speaker: 'spk:1',
  });

  const segments = groupWordsIntoSegments(words);
  assert.equal(segments.length, 3);
  assert.equal(segments[0].speaker, 'Speaker 1');
  assert.equal(segments[0].timestamp, '0:00');
  assert.equal(segments[0].text.split(' ').length, 30);

  // Word 31 starts at 30 * 0.5 = 15s -> 0:15
  assert.equal(segments[1].speaker, 'Speaker 1');
  assert.equal(segments[1].timestamp, '0:15');
  assert.equal(segments[1].text.split(' ').length, 5);

  assert.equal(segments[2].speaker, 'Speaker 2');
  assert.equal(segments[2].timestamp, '0:20');
  assert.equal(segments[2].text, 'Agreed.');
});

test('estimateAudioDurationSeconds and runAudioIngestPipeline reject >30-minute WAV audio', async () => {
  // 8 kHz 8-bit mono = 8000 bytes/sec -> 1805s (30m05s) = 14.44 MB (under 20 MB size limit, over 30 min cap)
  const byteRate = 8000;
  const dataSize = 1805 * byteRate;
  const wavBuffer = Buffer.alloc(44 + dataSize);
  wavBuffer.write('RIFF', 0, 'ascii');
  wavBuffer.writeUInt32LE(36 + dataSize, 4);
  wavBuffer.write('WAVE', 8, 'ascii');
  wavBuffer.write('fmt ', 12, 'ascii');
  wavBuffer.writeUInt32LE(16, 16);
  wavBuffer.writeUInt16LE(1, 20);
  wavBuffer.writeUInt16LE(1, 22);
  wavBuffer.writeUInt32LE(8000, 24);
  wavBuffer.writeUInt32LE(byteRate, 28);
  wavBuffer.writeUInt16LE(1, 32);
  wavBuffer.writeUInt16LE(8, 34);
  wavBuffer.write('data', 36, 'ascii');
  wavBuffer.writeUInt32LE(dataSize, 40);

  const estimated = estimateAudioDurationSeconds(wavBuffer, 'audio/wav');
  assert.equal(estimated, 1805);

  let primaryCalled = false;
  let fallbackCalled = false;
  await assert.rejects(
    () =>
      runAudioIngestPipeline(wavBuffer, 'audio/wav', 'TooLong_30m05s.wav', {
        transcribePrimary: async () => {
          primaryCalled = true;
          return { text: '', segmentCount: 0, lastTimestamp: null, usedFilesApi: true };
        },
        transcribeFallback: async () => {
          fallbackCalled = true;
          return { text: '', segmentCount: 0, lastTimestamp: null, usedFilesApi: false };
        },
      }),
    (err: unknown) => err instanceof GeminiApiError && err.code === 'audio_too_long'
  );
  assert.equal(primaryCalled, false);
  assert.equal(fallbackCalled, false);
});

test('runAudioIngestPipeline falls back to generateContent when gemini-3.5-transcribe fails', async () => {
  let primaryCalls = 0;
  let fallbackCalls = 0;

  const result = await runAudioIngestPipeline(
    Buffer.from('fake-webm-bytes'),
    'audio/webm',
    'Recording 2026-12-16 00-40-00.webm',
    {
      transcribePrimary: async () => {
        primaryCalls += 1;
        throw new GeminiApiError(502, 'transcribe_failed', 'Upstream 502 error');
      },
      transcribeFallback: async () => {
        fallbackCalls += 1;
        return {
          text: '[0:00] Speaker 1: Fallback transcription succeeded.',
          segmentCount: 1,
          lastTimestamp: '0:00',
          usedFilesApi: false,
        };
      },
    }
  );

  assert.equal(primaryCalls, 1);
  assert.equal(fallbackCalls, 1);
  assert.equal(result.text, '[0:00] Speaker 1: Fallback transcription succeeded.');
});

test('runAudioIngestPipeline rejects >30-minute audio and validation failures without calling fallback', async () => {
  let fallbackCalled = false;

  await assert.rejects(
    () =>
      runAudioIngestPipeline(Buffer.from('audio-bytes'), 'audio/webm', 'LongCall.webm', {
        transcribePrimary: async () => {
          throw new GeminiApiError(400, 'audio_too_long', 'Audio exceeds the 30-minute maximum duration.');
        },
        transcribeFallback: async () => {
          fallbackCalled = true;
          return { text: '', segmentCount: 0, lastTimestamp: null, usedFilesApi: false };
        },
      }),
    (err: unknown) => err instanceof GeminiApiError && err.code === 'audio_too_long'
  );
  assert.equal(fallbackCalled, false);

  await assert.rejects(
    () => runAudioIngestPipeline(Buffer.alloc(0), 'audio/webm', 'Empty.webm'),
    (err: unknown) => err instanceof GeminiApiError && err.code === 'empty_file'
  );

  await assert.rejects(
    () => runAudioIngestPipeline(Buffer.from('bad'), 'video/mp4', 'Clip.mp4'),
    (err: unknown) => err instanceof GeminiApiError && err.code === 'unsupported_format'
  );
});
