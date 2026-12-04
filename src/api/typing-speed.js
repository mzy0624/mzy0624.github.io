const MINIMUM_TARGET_DURATION = 600;
const MAXIMUM_TARGET_DURATION = 3200;
const BASE_TARGET_DURATION = 450;
const DURATION_PER_CHARACTER = 1.8;
const MINIMUM_TOKEN_DELAY = 2;

// A fractional rate distributes pauses evenly: 1.5 emits three characters
// over two pauses, avoiding the browser's minimum-timer clamp on shorter waits.
export function createTokenPacer(tokensPerPause = 1) {
  if (!Number.isFinite(tokensPerPause) || tokensPerPause < 1) {
    throw new RangeError('Tokens per pause must be finite and at least one.');
  }
  let emitted = 0;
  return () => {
    const previous = Math.floor(emitted / tokensPerPause);
    emitted += 1;
    return Math.floor(emitted / tokensPerPause) > previous;
  };
}

export function getTypingDelay(characterCount, maximumDelay = 8) {
  if (!Number.isFinite(characterCount) || characterCount < 0) {
    throw new RangeError('Character count must be a non-negative finite number.');
  }
  if (!Number.isFinite(maximumDelay) || maximumDelay < 0) {
    throw new RangeError('Maximum typing delay must be a non-negative finite number.');
  }
  if (characterCount === 0 || maximumDelay === 0) return 0;

  const targetDuration = Math.min(
    MAXIMUM_TARGET_DURATION,
    Math.max(
      MINIMUM_TARGET_DURATION,
      BASE_TARGET_DURATION + characterCount * DURATION_PER_CHARACTER,
    ),
  );
  const delayFloor = Math.min(MINIMUM_TOKEN_DELAY, maximumDelay);

  return Math.max(
    delayFloor,
    Math.min(maximumDelay, targetDuration / characterCount),
  );
}
