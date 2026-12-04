import test from 'node:test';
import assert from 'node:assert/strict';
import {
  longThinkingDurationSeconds,
  organizingAnswerStatus,
  responseLoadingDurationMs,
  responseProcessProbabilities,
  sampleResponseProcess,
  thinkingDurationSeconds,
} from '../src/api/response-process.js';
import { thinkingDetails, thinkingMoments } from '../src/data/thinking-details.js';

test('selects all five response processes at the configured boundaries', () => {
  assert.equal(sampleResponseProcess(() => 0).mode, 'immediate');
  assert.equal(sampleResponseProcess(() => 0.299999).mode, 'immediate');
  assert.deepEqual(sampleResponseProcess(() => 0.3), {
    mode: 'loading',
    durationMs: responseLoadingDurationMs,
  });
  assert.equal(sampleResponseProcess(() => 0.599999).mode, 'loading');

  const plainMinimum = [0.6, 0];
  const plainMaximum = [0.749999, 0.999999];
  const minimum = sampleResponseProcess(() => plainMinimum.shift());
  const maximum = sampleResponseProcess(() => plainMaximum.shift());
  assert.equal(minimum.mode, 'plain-thinking');
  assert.equal(minimum.durationSeconds, 2);
  assert.equal(maximum.mode, 'plain-thinking');
  assert.equal(maximum.durationSeconds, 5);

  const ordinaryMinimum = [0.75, 0, 0];
  const ordinaryMaximum = [0.899999, 0.999999, 0.999999];
  assert.equal(sampleResponseProcess(() => ordinaryMinimum.shift()).durationSeconds, 2);
  assert.equal(sampleResponseProcess(() => ordinaryMaximum.shift()).durationSeconds, 5);

  const longMinimum = [0.9, 0, 0];
  const longMaximum = [0.999999, 0.999999, 0.999999];
  assert.equal(sampleResponseProcess(() => longMinimum.shift()).durationSeconds, 5);
  assert.equal(sampleResponseProcess(() => longMaximum.shift()).durationSeconds, 10);

  assert.deepEqual(thinkingDurationSeconds, [2, 5]);
  assert.deepEqual(longThinkingDurationSeconds, [5, 10]);
});

test('plain thinking has only one stage and does not sample whimsical details', () => {
  const samples = [0.65, 0.5];
  assert.deepEqual(sampleResponseProcess(() => samples.shift()), {
    mode: 'plain-thinking',
    durationMs: 3500,
    durationSeconds: 3.5,
    detail: null,
    status: 'Thinking',
    stageMessages: ['Thinking'],
  });
  assert.equal(samples.length, 0);
});

test('ordinary thinking has two equal-time status stages', () => {
  const samples = [0.8, 0.5, 0];
  assert.deepEqual(sampleResponseProcess(() => samples.shift()), {
    mode: 'thinking',
    durationMs: 3500,
    durationSeconds: 3.5,
    detail: thinkingMoments[0].detail,
    status: thinkingMoments[0].status,
    stageMessages: ['Thinking', thinkingMoments[0].status],
  });
});

test('long thinking has three equal-time status stages', () => {
  const samples = [0.9, 0.5, 0];
  assert.deepEqual(sampleResponseProcess(() => samples.shift()), {
    mode: 'long-thinking',
    durationMs: 7500,
    durationSeconds: 7.5,
    detail: thinkingMoments[0].detail,
    status: thinkingMoments[0].status,
    stageMessages: ['Thinking', thinkingMoments[0].status, organizingAnswerStatus],
  });
});

test('disallowed long thinking falls back to an immediate answer', () => {
  const samples = [0.9];
  const process = sampleResponseProcess(
    () => samples.shift(),
    { allowLongThinking: false },
  );

  assert.deepEqual(process, { mode: 'immediate', durationMs: 0 });
});

test('disallowed thinking skips plain, ordinary, and long-thinking branches', () => {
  for (const modeSample of [0.65, 0.8, 0.95]) {
    const samples = [modeSample];
    const process = sampleResponseProcess(
      () => samples.shift(),
      { allowThinking: false },
    );

    assert.deepEqual(process, { mode: 'immediate', durationMs: 0 });
    assert.equal(samples.length, 0);
  }
});

test('samples whimsical thinking moments across the full collection', () => {
  const firstSamples = [0.8, 0.5, 0];
  const lastSamples = [0.8, 0.5, 0.999999];

  assert.equal(
    sampleResponseProcess(() => firstSamples.shift()).detail,
    thinkingDetails[0],
  );
  assert.equal(
    sampleResponseProcess(() => lastSamples.shift()).detail,
    thinkingDetails.at(-1),
  );
  assert.equal(thinkingMoments.length, 30);
  assert.equal(new Set(thinkingDetails).size, thinkingDetails.length);
  assert.equal(
    new Set(thinkingMoments.map(({ status }) => status)).size,
    thinkingMoments.length,
  );
});

test('response-process probabilities total one', () => {
  const total = Object.values(responseProcessProbabilities)
    .reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(total - 1) < Number.EPSILON);
});

test('five response branches follow the 30/30/15/15/10 allocation', () => {
  const counts = {};
  for (let index = 0; index < 1000; index += 1) {
    const samples = [index / 1000, 0.5, 0];
    const { mode } = sampleResponseProcess(() => samples.shift());
    counts[mode] = (counts[mode] || 0) + 1;
  }
  assert.deepEqual(counts, {
    immediate: 300,
    loading: 300,
    'plain-thinking': 150,
    thinking: 150,
    'long-thinking': 100,
  });
});

test('disabling thinking preserves the 70/30 immediate/loading allocation', () => {
  const counts = {};
  for (let index = 0; index < 1000; index += 1) {
    const { mode } = sampleResponseProcess(() => index / 1000, { allowThinking: false });
    counts[mode] = (counts[mode] || 0) + 1;
  }
  assert.deepEqual(counts, { immediate: 700, loading: 300 });
});

test('rejects invalid response-process inputs', () => {
  assert.throws(() => sampleResponseProcess(null), TypeError);
  assert.throws(() => sampleResponseProcess(() => Number.NaN), TypeError);
  assert.throws(
    () => sampleResponseProcess(() => 0.9, { allowLongThinking: 'yes' }),
    TypeError,
  );
  assert.throws(
    () => sampleResponseProcess(() => 0.8, { allowThinking: 'yes' }),
    TypeError,
  );
});
