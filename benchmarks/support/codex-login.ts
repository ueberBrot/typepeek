import { homedir } from "node:os";
import nodePath from "node:path";

/** The file where `codex login` keeps this machine's credentials. */
export const codexLoginFile = (): string =>
  nodePath.join(
    process.env["CODEX_HOME"] ?? nodePath.join(homedir(), ".codex"),
    "auth.json"
  );
