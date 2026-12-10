/**
 * Time measures for the cost tests of the redaction, built to hold on a shared CI runner: a busy machine slows some
 * runs, never all of them, so every figure is the best of several runs after a warm-up, and the linearity check compares
 * two sizes measured side by side (interleaved) instead of one size against an absolute number of milliseconds.
 */

/** Milliseconds `fn` takes: the best of `runs` runs after one warm-up run. */
export function bestOf(fn: () => void, runs = 5): number {
  fn();
  let best = Infinity;
  for (let run = 0; run < runs; run++) {
    const start = performance.now();
    fn();
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

/** The smallest time the small size is measured over: below it, timer resolution and noise decide the ratio. */
const MIN_MS = 20;

/**
 * How much slower `run` gets when its input grows four times: time(make(4n)) / time(make(n)), each the best of `runs`
 * interleaved runs, each run repeated as often as the small size needs to last MIN_MS. A linear cost gives about 4, a
 * quadratic one about 16 (more once the quadratic part dominates): LINEAR_GROWTH_MAX sits between them.
 */
export function growth<T>(make: (n: number) => T, run: (input: T) => void, n: number, runs = 5): number {
  const small = make(n);
  const large = make(4 * n);
  run(small);
  run(large);
  const timeOf = (input: T, reps: number) => {
    const start = performance.now();
    for (let i = 0; i < reps; i++) run(input);
    return performance.now() - start;
  };
  let reps = 1;
  while (reps < 1 << 16 && timeOf(small, reps) < MIN_MS) reps *= 2;
  let bestSmall = Infinity;
  let bestLarge = Infinity;
  for (let i = 0; i < runs; i++) {
    bestSmall = Math.min(bestSmall, timeOf(small, reps));
    bestLarge = Math.min(bestLarge, timeOf(large, reps));
  }
  return bestLarge / bestSmall;
}

/** Bound of `growth` for a linear cost: well above 4 (noise, memory effects), well below 16 (quadratic). */
export const LINEAR_GROWTH_MAX = 9;

/** `unit` repeated to exactly `n` characters. */
export const fill = (unit: string, n: number) => unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
