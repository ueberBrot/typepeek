import { Schema } from "effect";

import { inspectionBudgetDimensionSchema } from "#typepeek/inspection/model/protocol-vocabulary";

const taggedError = Schema.TaggedError;

/** Signals that an inspection exhausted a measured work or output budget. */
export class InspectionLimitError extends taggedError<
  InspectionLimitError,
  { readonly brand: unique symbol }
>()("InspectionLimitError", {
  exceededBudget: inspectionBudgetDimensionSchema,
  message: Schema.String,
}) {}

export { UnsupportedInspectionError } from "#typepeek/inspection/model/unsupported-inspection-error";

export { StaticBoundaryInspectionError } from "#typepeek/inspection/model/static-boundary-inspection-error";
