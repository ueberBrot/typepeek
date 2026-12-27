import { requireDefined } from "#typepeek/shared/defined-value";
import { unsignedRightShift } from "#typepeek/shared/integer-bits";

export interface ObservationSummary {
  readonly count: number;
  readonly min: number;
  readonly median: number;
  readonly p95: number;
  readonly max: number;
  readonly mean: number;
  readonly standardDeviation: number;
  readonly coefficientOfVariationPercent: number;
  readonly meanCi95HalfWidth: number | null;
}

const criticalValue = function criticalValue(degreesOfFreedom: number): number {
  const values = [
    12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
    2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08,
    2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
  ];

  const exact = values[degreesOfFreedom - 1];

  if (exact !== undefined) {
    return exact;
  }

  if (degreesOfFreedom < 60) {
    return 2.042;
  }

  return degreesOfFreedom < 120 ? 2 : 1.98;
};

const quantile = function quantile(
  sorted: readonly number[],
  fraction: number
): number {
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);

  return (
    requireDefined(sorted[lower]) +
    (requireDefined(sorted[Math.ceil(position)]) -
      requireDefined(sorted[lower])) *
      (position - lower)
  );
};

export const summarizeObservations = function summarizeObservations(
  samples: readonly number[]
): ObservationSummary {
  if (
    samples.length === 0 ||
    samples.some((value) => !Number.isFinite(value) || value <= 0)
  ) {
    throw new TypeError("Samples must contain finite positive observations.");
  }

  const sorted = samples.toSorted((left, right) => left - right);
  const count = samples.length;
  const mean = samples.reduce((sum, value) => sum + value, 0) / count;

  const variance =
    count < 2
      ? 0
      : samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
        (count - 1);

  const standardDeviation = Math.sqrt(variance);

  return {
    count,
    mean,
    standardDeviation,
    coefficientOfVariationPercent: (100 * standardDeviation) / mean,
    max: requireDefined(sorted[count - 1]),
    meanCi95HalfWidth:
      count < 2
        ? null
        : (criticalValue(count - 1) * standardDeviation) / Math.sqrt(count),
    median: quantile(sorted, 0.5),
    min: requireDefined(sorted[0]),
    p95: quantile(sorted, 0.95),
  };
};

export const seededRandom = function seededRandom(seed: number): () => number {
  let state = unsignedRightShift(seed, 0);

  return () => {
    state = unsignedRightShift(Math.imul(state, 1_664_525) + 1_013_904_223, 0);

    return state / 4_294_967_296;
  };
};

export const shuffled = function shuffled<Value>(
  values: readonly Value[],
  random: () => number
): Value[] {
  const result = [...values];

  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    const swapped = requireDefined(result[index]);
    result[index] = requireDefined(result[other]);
    result[other] = swapped;
  }

  return result;
};

export interface PairedComparison {
  readonly medianRatio: number;
  readonly ratioCi95: readonly [number, number] | null;
  readonly medianSaved: number;
}

export const comparePairedObservations = function comparePairedObservations(
  baseline: readonly number[],
  treatment: readonly number[],
  seed: number
): PairedComparison {
  if (baseline.length !== treatment.length) {
    throw new TypeError("Paired samples require equal observation counts.");
  }

  summarizeObservations(baseline);
  summarizeObservations(treatment);

  const ratios = baseline.map(
    (value, index) => value / requireDefined(treatment[index])
  );

  const deltas = baseline.map(
    (value, index) => value - requireDefined(treatment[index])
  );

  const median = (values: readonly number[]) =>
    quantile(
      values.toSorted((a, b) => a - b),
      0.5
    );

  const random = seededRandom(seed);

  const bootstraps =
    baseline.length < 5
      ? null
      : Array.from({ length: 2000 }, () =>
          median(
            ratios.map(() =>
              requireDefined(ratios[Math.floor(random() * ratios.length)])
            )
          )
        ).toSorted((a, b) => a - b);

  return {
    medianRatio: median(ratios),
    medianSaved: median(deltas),
    ratioCi95:
      bootstraps === null
        ? null
        : [quantile(bootstraps, 0.025), quantile(bootstraps, 0.975)],
  };
};
