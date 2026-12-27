import { Result, SemVer } from "effect";

export const MIN_SBX_VERSION = "0.51.0";

export const requireSupportedSbxVersion = (output: string): void => {
  // The version is one word of the output, such as "sbx version: v0.57.0 …".
  const installed = output
    .split(/\s+/u)
    .map((word) => SemVer.parse(word.replace(/^v/u, "")))
    .find(Result.isSuccess);

  if (
    installed === undefined ||
    !SemVer.isGreaterThanOrEqualTo(
      installed.success,
      SemVer.parseUnsafe(MIN_SBX_VERSION)
    )
  ) {
    throw new Error(
      `Docker Sandboxes ${MIN_SBX_VERSION} or newer is required for --no-input and --static-mcp none. Found: ${output.trim()}`
    );
  }
};
