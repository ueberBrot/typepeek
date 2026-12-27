# Use the TSRS native compiler SDK

Use TSRS for runtime analysis, SDK types, standard libraries, and project checking. Its remote handles require an API port; a TypeScript 6 compatibility shim would preserve the old runtime dependency.

Build full filesystem snapshots from authorized Installed Evidence; send subsequent contents as layers. Retain snapshots while their checker handles remain in use. Read the dependencies of bundled standard libraries from their `lib` references, and those of other declarations from the imports that the parser collects. Bound native query batches and scope cached results to their checker. Keep unresolved imports unresolved. Query source-backed nodes; inspect generated syntax through its retained checker types. Resolve the native executable from Typepeek's pinned SDK.

Include both compiler and TSRS versions in cache identity. Change the budget identity when work accounting changes.

Run Effect diagnostics through its TSRS protocol, separately from compiler diagnostics. Run typed lint through Oxlint's TSRS backend. The install step patches both TSRS and Oxlint so they load the Effect rules. Lint plugins may retain a development-only legacy TypeScript dependency.
