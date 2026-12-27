---
"typepeek": patch
---

Fix the installation with npm. Version 0.7.0 was published with `workspace:*` instead of real versions for its platform packages, so npm rejected it and Bun skipped the prebuilt binaries.
