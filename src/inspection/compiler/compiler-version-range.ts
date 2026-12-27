import { Result, SemVer, SemVerRange } from "effect";

/** Reports whether a `types@range` condition selects a TypeScript version. Invalid ranges select none. */
export const typesRangeSelectsVersion = (
  rangeText: string,
  typescriptVersion: string
): boolean => {
  const range = SemVerRange.parse(rangeText);

  return (
    Result.isSuccess(range) &&
    SemVerRange.matches(range.success, SemVer.parseUnsafe(typescriptVersion), {
      includePrerelease: true,
    })
  );
};
