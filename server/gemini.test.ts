import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseModelJsonResponse,
  sanitizeSnippet,
  stripMarkdownCodeFences,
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
