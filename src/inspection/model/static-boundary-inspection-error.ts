import { Schema } from "effect";

const taggedError = Schema.TaggedError;

/** Signals that a request crosses Typepeek's no-execution inspection boundary. */
export class StaticBoundaryInspectionError extends taggedError<
  StaticBoundaryInspectionError,
  { readonly brand: unique symbol }
>()("StaticBoundaryInspectionError", { message: Schema.String }) {}
