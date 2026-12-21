/**
 * Plain meanings for the shared error-code list (spec §8, `app/core/error_codes.py`).
 * The console shows the code beside its meaning; the provider's own error text stays
 * behind a support session because it can quote customer data.
 */
export const ERROR_CODE_TEXT: Record<string, string> = {
  timeout: "The provider took too long to answer",
  ml_unavailable: "The forecasting service could not be reached",
  ml_error: "The forecasting service failed while working",
  insufficient_data: "There was not enough sales history to work with",
  invalid_input: "The data sent was not in a shape we accept",
  queue_unavailable: "The job queue could not be reached",
  worker_interrupted: "The worker stopped before the job finished",
  auth_failed: "The provider refused our sign-in; the connection needs reconnecting",
  rate_limited: "The provider asked us to slow down",
  provider_unavailable: "The provider's service was down or unreachable",
  provider_error: "The provider answered with an error",
  mapping_failed: "The provider's fields could not be matched to ours",
  internal_error: "Something failed on our side",
};

export const CODE_NOT_RECORDED = "code not recorded";

/** The plain meaning of a code; rows written before codes existed have none. */
export function errorCodeText(code: string | null): string {
  if (code === null) return CODE_NOT_RECORDED;
  return ERROR_CODE_TEXT[code] ?? "No explanation for this code yet";
}
