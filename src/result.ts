/** Stable error codes produced by the validators. */
export type ValidationErrorCode =
  | "XML_MALFORMED"
  | "MISSING_MSG_ID"
  | "INVALID_CREATION_DATETIME"
  | "INVALID_NUMBER_OF_TRANSACTIONS"
  | "NO_TRANSACTIONS"
  | "NO_STATUS"
  | "MISSING_END_TO_END_ID"
  | "MISSING_AMOUNT"
  | "INVALID_AMOUNT"
  | "INVALID_CURRENCY"
  | "INVALID_UETR"
  | "MISSING_STATUS"
  | "INVALID_STATUS";

/** A single field-level validation problem. */
export interface ValidationError {
  code: ValidationErrorCode;
  /** Dotted path to the offending field, e.g. `transactions[0].amount`. */
  path: string;
  message: string;
}

export function validationError(
  code: ValidationErrorCode,
  path: string,
  message: string,
): ValidationError {
  return { code, path, message };
}
