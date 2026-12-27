import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { recommended as effectRecommended } from "@effect/tsgo/oxlint-presets";
import { Predicate, Schema } from "effect";
import ultraciteFormat from "ultracite/oxfmt";
import antiSlop from "ultracite/oxlint/anti-slop";
import ultraciteCore from "ultracite/oxlint/core";
import { selectJsPlugins } from "ultracite/oxlint/js-plugins";
import ultraciteVitest from "ultracite/oxlint/vitest";
import { defineConfig } from "vite-plus";

import { COMPILER_VERSION } from "./src/inspection/compiler/compiler-metadata.ts";
import { readStandardGlobalCatalog } from "./src/inspection/compiler/standard-global-catalog.ts";
import { createRequire } from "./src/platform/node-module.ts";
import { decodeJson } from "./src/shared/json-data.ts";

const presetImportOrder = ultraciteFormat.sortImports;

if (!Predicate.isReadonlyObject(presetImportOrder)) {
  throw new Error("Ultracite must provide import-sorting options.");
}

const documentationAndQuality = selectJsPlugins(["github", "sonarjs", "tsdoc"]);

const testFileQualityRules = documentationAndQuality.overrides?.[0]?.rules;
const testFileAssertionRules = ultraciteVitest.overrides?.[0]?.rules;

if (
  testFileQualityRules === undefined ||
  testFileAssertionRules === undefined
) {
  throw new Error("Ultracite must provide test quality and assertion rules.");
}

const packageManifest = decodeJson(
  Schema.Struct({
    version: Schema.mutableKey(Schema.String),
  }),
  readFileSync(new URL("package.json", import.meta.url), "utf-8")
);

const packageVersionDefine = {
  "globalThis.__TYPEPEEK_COMPILER_VERSION__": JSON.stringify(COMPILER_VERSION),
  "globalThis.__TYPEPEEK_STANDARD_GLOBALS__": JSON.stringify(
    await readStandardGlobalCatalog()
  ),
  "globalThis.__TYPEPEEK_VERSION__": JSON.stringify(packageManifest.version),
};

const releaseProfileAdapter = fileURLToPath(
  new URL(
    "src/inspection/execution/performance-profile-disabled.ts",
    import.meta.url
  )
);

const effectBarrel = createRequire(import.meta.url)
  .resolve("effect")
  .replaceAll("\\", "/");

// Tree-shake the barrel while keeping the selected public modules external.
const effectSubpathImports = {
  name: "effect-subpath-imports",
  resolveId(specifier: string, importer: string | undefined) {
    if (
      importer?.replaceAll("\\", "/") === effectBarrel &&
      specifier.startsWith("./") &&
      specifier.endsWith(".js")
    ) {
      return {
        external: true,
        id: `effect/${specifier.slice(2, -3)}`,
        moduleSideEffects: false,
      };
    }

    return null;
  },
};

// Explicit inputs avoid tracing conflicts with the native checker subprocesses.
const validationInputs = [
  "src/**",
  "packages/**",
  "scripts/**",
  "tests/**",
  "benchmarks/**",
  "docs/**",
  "assets/**",
  ".github/**",
  ".changeset/**",
  "*.ts",
  "*.json",
  "*.jsonc",
  "*.md",
  "*.yaml",
  ".fallowrc.jsonc",
  ".node-version",
];

// The CLI and its worker share the protocol codec, so give it one named chunk.
const inspectionCodecSplitting = {
  groups: [
    {
      name: "inspection-outcome-codec",
      test: /[\\/]src[\\/]inspection[\\/]model[\\/]protocol\.ts$/u,
    },
  ],
};

export default defineConfig({
  build: {
    lib: {
      entry: {
        cli: "src/cli.ts",
        "inspection/analysis-process-entry":
          "src/inspection/analysis-process-entry.ts",
      },
      fileName: (_format, entryName) => `${entryName}.js`,
      formats: ["es"],
    },
    outDir: ".vite-plus/build",
    rolldownOptions: {
      external: [
        /^node:/u,
        /^effect\//u,
        /^@effect\/platform-bun(?:\/|$)/u,
        /^tsrs(?:\/|$)/u,
      ],
      output: {
        // analysis-process.ts resolves the worker relative to a shared chunk,
        // so shared chunks must stay at the output root.
        chunkFileNames: "[name]-[hash].js",
        codeSplitting: inspectionCodecSplitting,
      },
    },
    sourcemap: true,
  },
  define: packageVersionDefine,
  fmt: {
    ...ultraciteFormat,
    ignorePatterns: [...(ultraciteFormat.ignorePatterns ?? []), ".agents/**"],
    sortImports: {
      ...presetImportOrder,
      customGroups: [
        { elementNamePattern: ["#typepeek/**"], groupName: "typepeek" },
      ],
      groups: [
        "builtin",
        "external",
        "typepeek",
        ["parent", "sibling", "index"],
        ["side_effect_style", "style"],
        "unknown",
      ],
      newlinesBetween: true,
    },
  },
  lint: {
    env: { node: true },
    extends: [
      ultraciteCore,
      documentationAndQuality,
      ultraciteVitest,
      antiSlop,
      effectRecommended,
    ],
    ignorePatterns: [...(ultraciteCore.ignorePatterns ?? []), ".agents/**"],
    jsPlugins: [
      { name: "github", specifier: "eslint-plugin-github" },
      { name: "sonarjs", specifier: "eslint-plugin-sonarjs" },
      { name: "tsdoc", specifier: "eslint-plugin-tsdoc" },
      ...(antiSlop.jsPlugins ?? []),
    ],
    options: {
      denyWarnings: true,
      typeAware: true,
      typeCheck: false,
    },
    overrides: [
      {
        // Imported suites share their owner's fixture and are not discovery roots.
        files: ["**/*.test.suite.ts"],
        plugins: ["vitest"],
        rules: {
          ...testFileQualityRules,
          ...testFileAssertionRules,
          "github/filenames-match-regex": [
            "error",
            "^[a-z0-9-]+\\.test\\.suite$",
          ],
          "vitest/consistent-test-filename": [
            "error",
            { pattern: ".*\\.test(?:\\.suite)?\\.[tj]sx?$" },
          ],
        },
      },
      {
        // Register the Effect adapters as test blocks so assertion rules also cover them.
        files: [
          "**/*.{test,spec}.{ts,tsx,js,jsx,mts,cts,mjs,cjs}",
          "**/*.test.suite.ts",
        ],
        rules: {
          "vitest/expect-expect": [
            "error",
            {
              additionalTestBlockFunctions: [
                "it",
                "it.each",
                "scopedIt",
                "liveIt",
              ],
            },
          ],
          "vitest/no-standalone-expect": [
            "error",
            {
              additionalTestBlockFunctions: [
                "it",
                "it.each",
                "scopedIt",
                "liveIt",
              ],
            },
          ],
        },
      },
    ],
    rules: {
      // Opt-in Effect rules beyond the recommended preset.
      "effecttsgo/any-unknown-in-error-context": "error",
      "effecttsgo/crypto-random-uuid": "error",
      "effecttsgo/deterministic-keys": "error",
      "effecttsgo/effect-do-notation": "error",
      "effecttsgo/effect-try-without-catch": "error",
      "effecttsgo/extends-native-error": "error",
      "effecttsgo/for-loop-push-to-for-each": "error",
      "effecttsgo/global-console": "error",
      "effecttsgo/global-date": "error",
      "effecttsgo/global-fetch": "error",
      "effecttsgo/global-random": "error",
      "effecttsgo/global-timers": "error",
      "effecttsgo/instance-of-schema": "error",
      "effecttsgo/map-map-error-to-map-both": "error",
      "effecttsgo/missing-concurrency-option": "error",
      "effecttsgo/missing-effect-service-dependency": "error",
      "effecttsgo/nested-effect-gen-yield": "error",
      "effecttsgo/new-promise": "error",
      "effecttsgo/new-schema-class": "error",
      "effecttsgo/no-static-layer-on-service": "error",
      "effecttsgo/prefer-schema-tagged-error": "error",
      "effecttsgo/prefer-schema-type-property": "error",
      "effecttsgo/promise-all-in-effect": "error",
      "effecttsgo/promise-race-in-effect": "error",
      "effecttsgo/provide-merge-all-to-array": "error",
      "effecttsgo/schema-union-of-literals": "error",
      "effecttsgo/service-not-as-class": "error",
      "effecttsgo/strict-boolean-expressions": "error",
      "effecttsgo/type-union-to-schema-union": "error",
      "effecttsgo/unnecessary-arrow-block": "error",
      "effecttsgo/unsafe-effect-type-assertion": "error",
      "effecttsgo/yield-in-call-argument": "error",
      "import/no-namespace": "error",
    },
  },
  pack: {
    alias: {
      "#typepeek/inspection/execution/performance-profile":
        releaseProfileAdapter,
    },
    define: packageVersionDefine,
    // Keep SDK subpath imports external and resolvable in installed consumers.
    deps: {
      alwaysBundle: /^effect$/u,
      onlyBundle: ["effect"],
      resolveDepSubpath: true,
    },
    // This package exposes CLI binaries; validation checks types separately.
    dts: false,
    entry: [
      "src/launcher.ts",
      "src/cli.ts",
      "src/inspection/analysis-process-entry.ts",
    ],
    format: ["esm"],
    outExtensions: () => ({
      dts: ".d.ts",
      js: ".js",
    }),
    outputOptions: { codeSplitting: inspectionCodecSplitting },
    platform: "node",
    plugins: [effectSubpathImports],
    publint: {
      level: "error",
      strict: true,
    },
    sourcemap: true,
    unused: {
      level: "error",
    },
  },
  plugins: [{ ...effectSubpathImports, enforce: "pre" }],
  // Packaged builds disable phase tracing.
  resolve: {
    alias: {
      "#typepeek/inspection/execution/performance-profile":
        releaseProfileAdapter,
    },
  },
  run: {
    tasks: {
      benchmark: {
        cache: false,
        command: "node benchmarks/codex-discovery/run.ts",
      },
      "benchmark:matrix": {
        cache: false,
        command: "node benchmarks/codex-discovery/matrix.ts",
      },
      "benchmark:smoke": {
        cache: false,
        command: "node tests/benchmark-package-smoke.ts",
      },
      build: {
        cache: {
          input: [{ auto: true }, "!.vite-plus/build/**"],
          output: [".vite-plus/build/**"],
        },
        command: "vp build",
      },
      "build-smoke": {
        cache: { output: [] },
        command: "node tests/build-output-smoke.ts",
        dependsOn: ["build"],
      },
      "build:aot": {
        cache: false,
        command: "bun scripts/build-aot.ts",
      },
      check: {
        cache: { input: validationInputs, output: [] },
        command: ["tsrs --noEmit -p tsconfig.json", "vp check"],
      },
      dependencies: {
        cache: false,
        command: "taze",
      },
      "dependencies:update": {
        cache: false,
        command: "taze --interactive --write",
      },
      "effect-check": {
        cache: { input: validationInputs, output: [] },
        command: "bun tests/effect-diagnostics.ts",
      },
      fallow: {
        cache: false,
        command: [
          "fallow dead-code",
          "fallow dupes",
          "fallow health --hotspots --file-scores --min-score 75",
        ],
      },
      pack: {
        cache: { input: [{ auto: true }, "!dist/**"], output: ["dist/**"] },
        command: "vp pack",
      },
      "package-smoke": {
        cache: { output: [] },
        command: "node tests/package-output-smoke.ts",
        dependsOn: ["pack"],
      },
      sandbox: {
        cache: false,
        command: "node benchmarks/harness/run.ts",
      },
      test: {
        cache: { input: validationInputs, output: [] },
        command: "vp test --maxWorkers=2",
      },
      validate: {
        cache: false,
        command: [
          "vp run check",
          "vp run effect-check",
          "vp run fallow",
          "vp run test",
          "vp run build-smoke",
          "vp run package-smoke",
          "vp run benchmark:smoke",
        ],
      },
    },
  },
  staged: {
    "*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}": "vp check --fix",
    "*.{json,jsonc,md,yaml,yml}": "vp fmt --no-error-on-unmatched-pattern",
  },
  test: {
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/native-compiler-cleanup.ts"],
    testTimeout: 30_000,
  },
});
