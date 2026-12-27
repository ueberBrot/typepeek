import { it } from "@effect/vitest";
import { Equal, Schema } from "effect";
import { describe, expect } from "vite-plus/test";

import { typesRangeSelectsVersion } from "#typepeek/inspection/compiler/compiler-version-range";
import {
  isConsistentExportPage,
  paginateExports,
} from "#typepeek/inspection/model/export-pagination";
import { requireDefined } from "#typepeek/shared/defined-value";

/** A fixed seed makes every run generate the same cases, locally and in CI. */
const SEED = "typepeek";

const versionPartSchema = Schema.Literals(["0", "1", "4", "6", "7", "8"]);

const comparatorSchema = Schema.Struct({
  operator: Schema.Literals(["", "=", ">", ">=", "<", "<=", "~", "^"]),
  parts: Schema.Array(versionPartSchema).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(3)
  ),
  suffix: Schema.Literals(["", ".x", "-0", "-beta"]),
});

const comparatorText = ({
  operator,
  parts,
  suffix,
}: typeof comparatorSchema.Type): string => {
  // Only a full version accepts a pre-release, and only a partial one a wildcard.
  const suffixApplies = suffix === ".x" ? parts.length < 3 : parts.length === 3;

  return `${operator}${parts.join(".")}${suffixApplies ? suffix : ""}`;
};

const rangeSchema = Schema.Array(
  Schema.Array(comparatorSchema).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(2)
  )
).check(Schema.isMinLength(1), Schema.isMaxLength(3));

const namesAcrossPages = (
  names: readonly string[],
  scope: string
): readonly string[] => {
  const exports = names.map((name) => ({ name }));
  const visited: string[] = [];
  let cursor: string | undefined = "start";

  while (cursor !== undefined) {
    const result: ReturnType<typeof paginateExports> = paginateExports(
      exports,
      cursor,
      scope
    );

    const { moduleExports, page } = requireDefined(result);

    if (!isConsistentExportPage(page, moduleExports.length)) {
      throw new Error("The export page contradicts its cursor.");
    }

    visited.push(...moduleExports.map(({ name }) => name));
    cursor = page.nextCursor;
  }

  return visited;
};

describe("versioned type conditions", () => {
  it.each([
    ["*", "7.1.0", true],
    [">=5.2", "7.1.0", true],
    ["<=6.0", "6.0.3", true],
    ["<7.1", "7.1.0", false],
    ["^6.0.0", "7.0.0", false],
    ["~7.1", "7.1.0", true],
    ["7.x", "7.2.0-dev.20261201", true],
    [">=7.1", "7.1.0-beta", true],
    [">=7.1.0", "7.1.0-beta", false],
    ["<5.0 || >=7.0", "7.0.0", true],
    [">=6.0 <7.0", "7.0.0", false],
    ["not a range", "7.1.0", false],
  ] as const)("%s with TypeScript %s: %s", (range, version, selected) => {
    expect(typesRangeSelectsVersion(range, version)).toBe(selected);
  });
});

describe("seeded properties", () => {
  it.prop(
    "selects a version when every comparator of one alternative does",
    {
      alternatives: rangeSchema,
      version: Schema.Literals([
        "6.0.3",
        "7.0.0",
        "7.1.0-beta",
        "7.1.0",
        "7.2.0-dev.20261201",
      ]),
    },
    ({ alternatives, version }) => {
      const ranges = alternatives.map((comparators) =>
        comparators.map(comparatorText)
      );

      return (
        typesRangeSelectsVersion(
          ranges.map((comparators) => comparators.join(" ")).join(" || "),
          version
        ) ===
        ranges.some((comparators) =>
          comparators.every((comparator) =>
            typesRangeSelectsVersion(comparator, version)
          )
        )
      );
    },
    { arbitrary: { runs: 500, seed: SEED } }
  );

  it.prop(
    "pages through every export once and in order",
    {
      names: Schema.Array(Schema.String).check(Schema.isMaxLength(450)),
      scope: Schema.String,
    },
    ({ names, scope }) => Equal.equals(namesAcrossPages(names, scope), names),
    { arbitrary: { runs: 60, seed: SEED, size: 450 } }
  );
});
