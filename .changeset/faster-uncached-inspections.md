---
"typepeek": patch
---

Reduce the work for inspections that are not cached. Typepeek no longer parses the bundled TypeScript libraries to find their dependencies, uses the imports that the compiler already collected, and validates cached results in the compiler process that is already running. Typepeek also no longer depends on `semver`.
