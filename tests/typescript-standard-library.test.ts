import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { COMPILER_LIBRARY_DIRECTORY } from "#typepeek/inspection/compiler/compiler-distribution";
import { CompilerSession } from "#typepeek/inspection/compiler/compiler-session";
import {
  createStandardLibraryPredicate,
  isTypeScriptStandardLibraryDeclaration,
  standardLibraryFile,
  standardLibraryReferences,
} from "#typepeek/inspection/compiler/typescript-standard-library";
import { mapAsync } from "#typepeek/shared/async-collection";

const isStandardLibrary = createStandardLibraryPredicate(
  "C:\\Users\\RUNNER~1\\typepeek\\node_modules\\typescript\\lib",
  "C:\\Users\\runneradmin\\typepeek\\node_modules\\typescript\\lib",
  path.win32
);

describe("TypeScript standard library identity on Windows", () => {
  it.each([
    "C:/Users/RUNNER~1/typepeek/node_modules/typescript/lib/lib.es5.d.ts",
    "c:/Users/RUNNER~1/typepeek/node_modules/typescript/lib/lib.es5.d.ts",
    "C:/Users/runneradmin/typepeek/node_modules/typescript/lib/lib.es5.d.ts",
  ])("recognizes the analyzer library declaration %s", (fileName) => {
    expect(isStandardLibrary(fileName)).toBeTruthy();
  });

  it.each([
    "C:/consumer/node_modules/typescript/lib/lib.es5.d.ts",
    "C:/Users/runneradmin/typepeek/node_modules/typescript/lib/nested/lib.es5.d.ts",
    "C:/Users/runneradmin/typepeek/node_modules/typescript/lib/../lib.es5.d.ts",
    "C:/Users/RUNNER~1/typepeek/node_modules/typescript/lib/nested/lib.es5.d.ts",
    "C:/Users/RUNNER~1/typepeek/node_modules/typescript/lib/../lib.es5.d.ts",
    "C:/Users/runneradmin/typepeek/node_modules/typescript/lib/index.d.ts",
  ])("rejects declarations outside the analyzer library: %s", (fileName) => {
    expect(isStandardLibrary(fileName)).toBeFalsy();
  });
});

describe("bundled TypeScript library dependencies", () => {
  it("finds every dependency that the compiler parses from a library", async () => {
    await using session = new CompilerSession();

    const libraries = readdirSync(COMPILER_LIBRARY_DIRECTORY)
      .map((name) => path.join(COMPILER_LIBRARY_DIRECTORY, name))
      .filter((file) => isTypeScriptStandardLibraryDeclaration(file));

    const dependencies = await mapAsync(libraries, async (file) => {
      const text = readFileSync(file, "utf-8");
      await using lease = await session.api.createSourceFile(file, text);
      const { sourceFile } = lease;

      return {
        file,
        parsed: sourceFile.libReferenceDirectives.map(({ fileName }) =>
          standardLibraryFile(fileName)
        ),
        scanned: standardLibraryReferences(text),
        unscanned:
          sourceFile.imports.length +
          sourceFile.referencedFiles.length +
          sourceFile.typeReferenceDirectives.length,
      };
    });

    expect(libraries.length).toBeGreaterThan(50);
    expect(
      dependencies.map(({ file, scanned }) => ({ file, scanned, unscanned: 0 }))
    ).toStrictEqual(
      dependencies.map(({ file, parsed, unscanned }) => ({
        file,
        unscanned,
        scanned: parsed,
      }))
    );
  });
});
