import { Schema } from "effect";

const taggedError = Schema.TaggedError;

/** Signals that Installed Evidence cannot support an authoritative inspection. */
export class UnsupportedInspectionError extends taggedError<
  UnsupportedInspectionError,
  { readonly brand: unique symbol }
>()("UnsupportedInspectionError", { message: Schema.String }) {}
