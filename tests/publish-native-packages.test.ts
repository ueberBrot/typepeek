import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { runCommand } from "#typepeek/platform/process-command";

// `npm view` finds a package from its third request after the publish.
const FAKE_NPM = `#!/bin/sh
echo "$*" >> "$FAKE_NPM/calls"
if [ "$1" = view ]; then
  name=$(echo "$2" | tr '/@' '__')
  [ -e "$FAKE_NPM/hidden" ] && exit 1
  if [ -e "$FAKE_NPM/$name" ]; then
    echo x >> "$FAKE_NPM/$name"
    [ "$(wc -l < "$FAKE_NPM/$name")" -ge 3 ] && echo 1.2.3 && exit 0
  fi
  echo "npm error code E404" >&2
  exit 1
fi
if [ -e "$FAKE_NPM/publish-error" ]; then
  cat "$FAKE_NPM/publish-error" >&2
  exit 1
fi
name=$(basename "$2" .tgz)
: > "$FAKE_NPM/_ueberbrot_\${name}_1.2.3"
`;

const release = (name: string, file: string) => ({
  name,
  access: "public",
  kind: "publish",
  tag: "latest",
  tarball: { integrity: "sha512-test", path: `packages/${file}.tgz` },
  version: "1.2.3",
});

describe.skipIf(process.platform === "win32")(
  "publishing the platform packages",
  () => {
    let workspace: string;

    beforeEach(async () => {
      workspace = await mkdtemp(nodePath.join(tmpdir(), "typepeek-publish-"));
      await mkdir(nodePath.join(workspace, "bin"));
      const npm = nodePath.join(workspace, "bin", "npm");
      await writeFile(npm, FAKE_NPM);
      await chmod(npm, 0o755);
      await writeFile(
        nodePath.join(workspace, "publish-plan.json"),
        JSON.stringify({
          plan: [
            [
              release("typepeek", "typepeek"),
              release("@ueberbrot/typepeek-linux", "typepeek-linux"),
              release("@ueberbrot/typepeek-darwin", "typepeek-darwin"),
            ],
          ],
          version: 1,
        })
      );
    });

    afterEach(async () => {
      await rm(workspace, { force: true, recursive: true });
    });

    const publish = async (attempts = 10) => {
      const result = await runCommand(
        "bun",
        [
          "scripts/publish-native-packages.ts",
          workspace,
          "--interval=0",
          `--attempts=${attempts}`,
          "--settle=0",
        ],
        {
          env: {
            FAKE_NPM: workspace,
            PATH: `${nodePath.join(workspace, "bin")}:${process.env["PATH"] ?? ""}`,
          },
          extendEnv: true,
          reject: false,
        }
      );

      const calls = await readFile(nodePath.join(workspace, "calls"), "utf-8");

      return {
        output: result.stdout + result.stderr,
        failed: result.failed,
        published: calls
          .split("\n")
          .filter((call) => call.startsWith("publish ")),
      };
    };

    it("publishes every platform package, but not typepeek, and waits for npm", async () => {
      const result = await publish();

      expect(result.output).toContain(
        "npm shows @ueberbrot/typepeek-linux@1.2.3."
      );
      expect(result.output).toContain(
        "npm shows @ueberbrot/typepeek-darwin@1.2.3."
      );
      expect(result.failed).toBeFalsy();
      expect(result.published).toStrictEqual(
        ["linux", "darwin"].map(
          (platform) =>
            `publish ${nodePath.join(workspace, "packages")}/typepeek-${platform}.tgz --access public --tag latest`
        )
      );
    });

    it("does not publish again when the job is repeated", async () => {
      await publish();
      const result = await publish();

      expect(result.failed).toBeFalsy();
      expect(result.output).toContain("is already on npm.");
      expect(result.published).toHaveLength(2);
    });

    it("waits when npm already has a version that it does not show yet", async () => {
      await writeFile(
        nodePath.join(workspace, "publish-error"),
        "npm error You cannot publish over the previously published versions: 1.2.3."
      );
      const result = await publish(2);

      expect(result.failed).toBeTruthy();
      expect(result.published).toHaveLength(2);
      expect(result.output).toContain("npm still does not show");
    });

    it("fails when npm rejects a package", async () => {
      await writeFile(
        nodePath.join(workspace, "publish-error"),
        "npm error code E403"
      );
      const result = await publish();

      expect(result.failed).toBeTruthy();
      expect(result.published).toHaveLength(1);
      expect(result.output).toContain(
        "Could not publish @ueberbrot/typepeek-linux@1.2.3"
      );
    });

    it("fails when npm never shows a package", async () => {
      await writeFile(nodePath.join(workspace, "hidden"), "");
      const result = await publish(3);

      expect(result.failed).toBeTruthy();
      expect(result.output).toContain("npm still does not show");
    });
  }
);
