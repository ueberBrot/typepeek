import { COMPILER_LIBRARY_DIRECTORY } from "#typepeek/inspection/compiler/compiler-distribution";
import { resolveEvidencePath } from "#typepeek/inspection/evidence/evidence-boundary";
import { platformPath as path } from "#typepeek/platform/platform-path";

export const INSPECTION_STANDARD_LIBRARY = "lib.es2024.d.ts";
const STANDARD_LIBRARY_DECLARATION = /^lib\..+\.d\.ts$/u;

export type LibraryPathOperations = Pick<
  typeof path,
  "basename" | "dirname" | "relative"
>;

/** Binds library identity to the analyzer's logical and canonical directories. */
export const createStandardLibraryPredicate =
  (
    root: string,
    canonicalRoot: string,
    paths: LibraryPathOperations
  ): ((fileName: string) => boolean) =>
  (fileName) =>
    (paths.relative(root, paths.dirname(fileName)) === "" ||
      paths.relative(canonicalRoot, paths.dirname(fileName)) === "") &&
    STANDARD_LIBRARY_DECLARATION.test(paths.basename(fileName));

const standardLibraryRoot = COMPILER_LIBRARY_DIRECTORY;

/** Maps a `lib` reference name to its bundled declaration file. */
export const standardLibraryFile = (library: string): string =>
  path.join(standardLibraryRoot, `lib.${library.toLowerCase()}.d.ts`);

/** Identifies declarations shipped with Typepeek's pinned TypeScript analyzer. */
export const isTypeScriptStandardLibraryDeclaration =
  createStandardLibraryPredicate(
    standardLibraryRoot,
    resolveEvidencePath(standardLibraryRoot),
    path
  );

const LIBRARY_REFERENCE = /^\/\/\/\s*<reference\s+lib="(?<library>[^"]+)"/gmu;

/**
 * Lists the libraries that a bundled declaration file loads.
 * Bundled libraries depend on each other only through these directives, so they need no parse.
 */
export const standardLibraryReferences = (text: string): readonly string[] =>
  [...text.matchAll(LIBRARY_REFERENCE)].flatMap(({ groups }) => {
    const library = groups?.["library"];

    return library === undefined ? [] : [standardLibraryFile(library)];
  });
