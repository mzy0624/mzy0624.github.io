import test from 'node:test';
import assert from 'node:assert/strict';
import { AcademicAgent } from '../src/api/academic-agent.js';
import { fastResponseTiming } from '../src/api/response-process.js';
import { answers, commonRepeatAnswers, intents } from '../src/data/intents.js';
import { suggestionPlacements } from '../src/data/suggestion-placements.js';
import { DeterministicIntentModel } from '../src/models/deterministic-intent-model.js';

function createAgent(modeSample, typingDelay = 0) {
  const samples = [modeSample, 0.5, 0];
  return new AcademicAgent({
    model: new DeterministicIntentModel({ intents, fallbackId: 'unknown' }),
    intents,
    answers,
    commonRepeatAnswers,
    suggestionPlacements,
    random: () => 0.5,
    processRandom: () => samples.shift(),
    typingDelay,
  });
}

async function collect(agent, labelId, options = {}) {
  const events = [];
  for await (const event of agent.ask('Test question', labelId, options)) events.push(event);
  return events;
}

function captureWaits(t) {
  const waits = [];
  t.mock.method(globalThis, 'setTimeout', (callback, duration) => {
    waits.push(duration);
    queueMicrotask(callback);
    return 0;
  });
  return waits;
}

test('fast responses preserve all five process choices and the separate Thinking switch', async (t) => {
  captureWaits(t);
  for (const thinkingEnabled of [true, false]) {
    for (const sample of [0.1, 0.45, 0.65, 0.8, 0.95]) {
      const normal = await collect(createAgent(sample), 'identity_general', { thinkingEnabled });
      const fast = await collect(createAgent(sample), 'identity_general', { thinkingEnabled, fastResponse: true });
      assert.deepEqual(fast.map(({ type }) => type), normal.map(({ type }) => type));
      assert.deepEqual(
        fast.filter(({ type }) => ['thinking-start', 'thinking-update'].includes(type)),
        normal.filter(({ type }) => ['thinking-start', 'thinking-update'].includes(type)),
      );
      if (!thinkingEnabled) assert.equal(fast.some(({ type }) => type.startsWith('thinking-')), false);
      const normalThought = normal.find(({ type }) => type === 'thinking-end');
      const fastThought = fast.find(({ type }) => type === 'thinking-end');
      if (normalThought) {
        assert.equal(fastThought.durationSeconds, Number((normalThought.durationSeconds * fastResponseTiming.timeScale).toFixed(3)));
        assert.equal(fastThought.detail, normalThought.detail);
      }
    }
  }
});

test('fast responses reduce loading and thinking waits at 1.5x speed', async (t) => {
  assert.equal(fastResponseTiming.speed, 1.5);
  assert.equal(fastResponseTiming.timeScale, 1 / 1.5);
  const waits = captureWaits(t);
  for (const sample of [0.45, 0.65, 0.8, 0.95]) {
    await collect(createAgent(sample), 'identity_general');
    const normalWaits = waits.splice(0);
    await collect(createAgent(sample), 'identity_general', { fastResponse: true });
    const fastWaits = waits.splice(0);
    assert.ok(normalWaits.length > 0);
    assert.equal(fastWaits.length, normalWaits.length);
    fastWaits.forEach((duration, index) => {
      assert.ok(Math.abs(duration - normalWaits[index] * fastResponseTiming.timeScale) < 1e-8);
    });
  }
});

test('fast responses keep every streamed token with a fractional 1.5x pacing rate', async (t) => {
  const waits = captureWaits(t);
  for (const label of ['identity_general', 'research']) {
    const normal = await collect(createAgent(0, 8), label);
    const normalWaitCount = waits.splice(0).length;
    const fast = await collect(createAgent(0, 8), label, { fastResponse: true });
    const fastWaitCount = waits.splice(0).length;
    assert.deepEqual(
      fast.filter(({ type }) => type === 'token' || type === 'emphasis-list-token'),
      normal.filter(({ type }) => type === 'token' || type === 'emphasis-list-token'),
    );
    assert.ok(fastWaitCount > 0);
    assert.ok(fastWaitCount <= normalWaitCount / fastResponseTiming.tokenBatchSize);
    assert.ok(normalWaitCount / fastResponseTiming.tokenBatchSize - fastWaitCount < 2);
  }
});

test('fast responses pass the same batching speed to every structured answer', async () => {
  for (const label of ['papers', 'skills', 'hobbies', 'services', 'identity_contact', 'correspondence', 'education', 'internship']) {
    const events = await collect(createAgent(0), label, { fastResponse: true });
    const blocks = events.filter(({ type }) => type === 'blocks');
    assert.ok(blocks.length > 0, label);
    assert.ok(blocks.every(({ tokenBatchSize }) => tokenBatchSize === fastResponseTiming.tokenBatchSize), label);
  }
});

test('fast responses shorten simulated photo preparation without dropping image events', async (t) => {
  const waits = captureWaits(t);
  const normal = await collect(createAgent(0), 'portrait');
  const normalWaits = waits.splice(0);
  const fast = await collect(createAgent(0), 'portrait', { fastResponse: true });
  assert.equal(normalWaits.length, 2);
  assert.deepEqual(waits, normalWaits.map((duration) => duration * fastResponseTiming.timeScale));
  assert.deepEqual(fast, normal);
});

test('fast response option rejects non-boolean values', async () => {
  await assert.rejects(() => collect(createAgent(0), 'identity_general', { fastResponse: 'yes' }), /fastResponse must be a boolean/);
});
