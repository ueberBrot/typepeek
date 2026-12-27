import { layer } from "@effect/platform-bun/BunFileSystem";
import { Effect, FileSystem, Predicate, Schema } from "effect";

import { createRequire } from "#typepeek/platform/node-module";
import { platformPath as path } from "#typepeek/platform/platform-path";

/** The Node modules that the SDK uses to tell glibc from musl on Linux. */
interface SdkPlatformModules {
  readonly childProcess: unknown;
  readonly fs: unknown;
}

const sdkPlatformSchema = Schema.Struct({
  getPlatformPackageName: Schema.declare(
    (input): input is (modules: SdkPlatformModules) => string =>
      Predicate.isFunction(input)
  ),
});

const taggedError = Schema.TaggedError;

class CompilerDistributionError extends taggedError<
  CompilerDistributionError,
  { readonly brand: unique symbol }
>()("CompilerDistributionError", {
  cause: Schema.Defect(),
  message: Schema.String,
}) {}

/** Asks the installed SDK which native package matches this host. */
const sdkPlatformPackage = Effect.fnUntraced(function* sdkPlatformPackage(
  sdkManifest: string
) {
  const platformFile = path.join(
    path.dirname(sdkManifest),
    "lib",
    "platform.js"
  );

  const load = createRequire(sdkManifest);

  const sdkPlatform = yield* Effect.try({
    catch: (cause) =>
      CompilerDistributionError.make({
        cause,
        message: "The TSRS platform module could not be loaded.",
      }),
    try: () => {
      const loaded: unknown = load(platformFile);

      return loaded;
    },
  });

  const { getPlatformPackageName } =
    yield* Schema.decodeUnknownEffect(sdkPlatformSchema)(sdkPlatform);

  return yield* Schema.decodeEffect(Schema.String)(
    getPlatformPackageName({
      childProcess: load("node:child_process"),
      fs: load("node:fs"),
    })
  );
});

export const resolveCompilerLibraryDirectory = Effect.fnUntraced(
  function* resolveCompilerLibraryDirectory(anchor: string | URL) {
    const fs = yield* FileSystem.FileSystem;
    const sdkManifest = createRequire(anchor).resolve("tsrs/package.json");

    const candidate =
      globalThis.__TYPEPEEK_COMPILER_PLATFORM__ ??
      (yield* sdkPlatformPackage(sdkManifest));

    const manifest = yield* Effect.try({
      catch: (cause) =>
        CompilerDistributionError.make({
          cause,
          message: `The native dependency ${candidate} is not installed.`,
        }),
      try: () =>
        createRequire(sdkManifest).resolve(`${candidate}/package.json`),
    });

    const directory = path.dirname(manifest);
    const executable = process.platform === "win32" ? "tsrs.exe" : "tsrs";

    if (yield* fs.exists(path.join(directory, executable))) {
      return directory;
    }

    return yield* Effect.die(
      new Error(
        `The pinned TSRS native dependency is missing for ${candidate}.`
      )
    );
  }
);

export const COMPILER_LIBRARY_DIRECTORY = await Effect.runPromise(
  Effect.gen(function* compilerLibraryDirectory() {
    const fs = yield* FileSystem.FileSystem;

    if (globalThis.__TYPEPEEK_COMPILED__ !== true) {
      return yield* resolveCompilerLibraryDirectory(import.meta.url);
    }

    const executable = yield* fs.realPath(process.execPath);
    const anchor = yield* path.toFileUrl(executable);

    return yield* resolveCompilerLibraryDirectory(anchor);
  }).pipe(Effect.provide(layer))
);

export const COMPILER_EXECUTABLE = path.join(
  COMPILER_LIBRARY_DIRECTORY,
  process.platform === "win32" ? "tsrs.exe" : "tsrs"
);

export const COMPILER_INTRINSIC_FILE = path.join(
  COMPILER_LIBRARY_DIRECTORY,
  "__typepeek_intrinsics__.d.ts"
);

export const COMPILER_INTRINSIC_SOURCE = "export type EmptyArguments = [];";
