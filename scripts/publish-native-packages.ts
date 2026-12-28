import { runMain } from "@effect/platform-bun/BunRuntime";
import { Duration, Effect, FileSystem, Path, Schedule, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { forEach as forEachEffect } from "effect/Effect";

import { runCommandEffect } from "#typepeek/platform/process-command";
import { cliLayer } from "#typepeek/platform/process-runtime";
import { writeStdout } from "#typepeek/platform/stdio";
import { decodeJson } from "#typepeek/shared/json-data";

const MAIN_PACKAGE = "typepeek";

/** The part of the publish plan from `changeset pack` that this script needs. */
const publishPlanSchema = Schema.Struct({
  plan: Schema.Array(
    Schema.Array(
      Schema.Struct({
        access: Schema.String,
        name: Schema.String,
        tag: Schema.String,
        tarball: Schema.Struct({ path: Schema.String }),
        version: Schema.String,
      })
    )
  ),
  version: Schema.Literal(1),
});

type Release = (typeof publishPlanSchema.Type)["plan"][number][number];

const taggedError = Schema.TaggedError;

class NativePublishError extends taggedError<
  NativePublishError,
  { readonly brand: unique symbol }
>()("NativePublishError", { message: Schema.String }) {}

const isVisible = Effect.fnUntraced(function* isVisible(release: Release) {
  const result = yield* runCommandEffect(
    "npm",
    [
      "view",
      `${release.name}@${release.version}`,
      "version",
      "--prefer-online",
    ],
    { reject: false }
  );

  return !result.failed && result.stdout.trim() === release.version;
});

const publishRelease = Effect.fnUntraced(function* publishRelease(
  release: Release,
  tarball: string
) {
  const label = `${release.name}@${release.version}`;

  if (yield* isVisible(release)) {
    return yield* writeStdout(`${label} is already on npm.\n`);
  }

  const result = yield* runCommandEffect(
    "npm",
    ["publish", tarball, "--access", release.access, "--tag", release.tag],
    { reject: false }
  );

  // An earlier attempt can have published a version that npm does not show yet.
  if (
    result.failed &&
    !result.stderr.includes("cannot publish over the previously published")
  ) {
    return yield* NativePublishError.make({
      message: `Could not publish ${label}: ${result.stderr}`,
    });
  }

  return yield* writeStdout(`npm accepted ${label}.\n`);
});

const waitUntilVisible = Effect.fnUntraced(function* waitUntilVisible(
  release: Release,
  interval: number,
  attempts: number
) {
  const label = `${release.name}@${release.version}`;

  yield* isVisible(release).pipe(
    Effect.filterOrFail(
      (visible) => visible,
      () =>
        NativePublishError.make({
          message: `npm still does not show ${label}. Run this job again later.`,
        })
    ),
    Effect.retry({
      schedule: Schedule.spaced(Duration.seconds(interval)),
      times: attempts - 1,
    })
  );

  return yield* writeStdout(`npm shows ${label}.\n`);
});

/**
 * Publishes the platform packages and waits for them. npm shows new versions minutes
 * later and out of order, and an install that finds `typepeek` without its optional
 * platform package succeeds without the prebuilt binaries.
 */
const publishNativePackages = Effect.fnUntraced(
  function* publishNativePackages(options: {
    readonly attempts: number;
    readonly interval: number;
    readonly packDirectory: string;
    readonly settle: number;
  }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    const planText = yield* fs.readFileString(
      path.join(options.packDirectory, "publish-plan.json")
    );

    const releases = decodeJson(publishPlanSchema, planText)
      .plan.flat()
      .filter(({ name }) => name !== MAIN_PACKAGE);

    if (releases.length === 0) {
      return yield* writeStdout("No platform packages to publish.\n");
    }

    yield* forEachEffect(
      releases,
      (release) =>
        publishRelease(
          release,
          path.resolve(options.packDirectory, release.tarball.path)
        ),
      { concurrency: 1, discard: true }
    );

    yield* forEachEffect(
      releases,
      (release) =>
        waitUntilVisible(release, options.interval, options.attempts),
      { concurrency: "unbounded", discard: true }
    );

    // npm's CDN can serve the previous package list for five more minutes.
    return yield* Effect.sleep(Duration.seconds(options.settle));
  }
);

const command = Command.make(
  "publish-native-packages",
  {
    attempts: Flag.Int("attempts").pipe(Flag.withDefault(90)),
    interval: Flag.Int("interval").pipe(Flag.withDefault(10)),
    packDirectory: Argument.String("pack-directory"),
    settle: Flag.Int("settle").pipe(Flag.withDefault(300)),
  },
  publishNativePackages
);

runMain(
  Command.run(command, { version: "0.0.0" }).pipe(Effect.provide(cliLayer))
);
