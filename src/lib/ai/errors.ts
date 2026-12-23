import { ApiError } from "@google/genai";

export type GeminiErrorCode =
  | "NOT_CONFIGURED"
  | "INVALID_INPUT"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "ABORTED"
  | "BLOCKED_CONTENT"
  | "INVALID_RESPONSE"
  | "PROVIDER_ERROR";

export const GEMINI_SETUP_GUIDE =
  "Copy .env.example to .env.local, set GEMINI_API_KEY (and optionally GEMINI_MODEL), then restart the Next.js server.";

const API_KEY_PATTERN = /AIza[0-9A-Za-z\-_]{10,}/g;

export function scrubSecrets(message: string): string {
  return message.replace(API_KEY_PATTERN, "[REDACTED]");
}

export interface GeminiServiceErrorOptions {
  code: GeminiErrorCode;
  message: string;
  status: number;
  retryable?: boolean;
  setupGuide?: string;
  issues?: string[];
  cause?: unknown;
}

export class GeminiServiceError extends Error {
  readonly code: GeminiErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly setupGuide?: string;
  readonly issues?: string[];

  constructor(options: GeminiServiceErrorOptions) {
    super(scrubSecrets(options.message), { cause: options.cause });
    this.name = "GeminiServiceError";
    this.code = options.code;
    this.status = options.status;
    this.retryable = options.retryable ?? false;
    this.setupGuide = options.setupGuide;
    this.issues = options.issues;
  }

  toPublicPayload() {
    return {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      ...(this.setupGuide ? { setupGuide: this.setupGuide } : {}),
      ...(this.issues && this.issues.length > 0 ? { issues: this.issues } : {}),
    };
  }
}

export function createNotConfiguredError(): GeminiServiceError {
  return new GeminiServiceError({
    code: "NOT_CONFIGURED",
    status: 503,
    message: "Google Gemini API is not configured on this server.",
    retryable: false,
    setupGuide: GEMINI_SETUP_GUIDE,
  });
}

function getHttpStatusFromError(error: unknown): number | undefined {
  if (error instanceof ApiError) {
    return error.status;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof (error as { status: unknown }).status === "number"
  ) {
    return (error as { status: number }).status;
  }
  return undefined;
}

function isAbortLikeError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "AbortError" ||
    error.name === "TimeoutError" ||
    error.message.toLowerCase().includes("aborted")
  );
}

function isTransientNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const text = `${error.name} ${error.message}`.toLowerCase();
  return (
    text.includes("econnreset") ||
    text.includes("etimedout") ||
    text.includes("eai_again") ||
    text.includes("socket hang up") ||
    text.includes("fetch failed") ||
    text.includes("network error")
  );
}

/**
 * Classifies arbitrary SDK, network, abort, or runtime errors into a safe,
 * user-facing GeminiServiceError without leaking credentials or stack traces.
 */
export function classifyGeminiError(
  error: unknown,
  options?: { timedOut?: boolean; externalAborted?: boolean }
): GeminiServiceError {
  if (error instanceof GeminiServiceError) {
    return error;
  }

  if (options?.timedOut) {
    return new GeminiServiceError({
      code: "TIMEOUT",
      status: 504,
      message:
        "The Gemini request timed out before completing. Try again or shorten the transcript.",
      retryable: true,
      cause: error,
    });
  }

  if (options?.externalAborted) {
    return new GeminiServiceError({
      code: "ABORTED",
      status: 499,
      message: "The generation request was canceled.",
      retryable: false,
      cause: error,
    });
  }

  if (isAbortLikeError(error)) {
    return new GeminiServiceError({
      code: "TIMEOUT",
      status: 504,
      message: "The Gemini request was interrupted or timed out.",
      retryable: true,
      cause: error,
    });
  }

  const status = getHttpStatusFromError(error);

  if (status === 429) {
    return new GeminiServiceError({
      code: "RATE_LIMITED",
      status: 429,
      message:
        "Gemini rate limit or quota was exceeded. Please wait briefly and retry.",
      retryable: true,
      cause: error,
    });
  }

  if (status === 401 || status === 403) {
    return new GeminiServiceError({
      code: "PROVIDER_ERROR",
      status: 502,
      message:
        "Gemini rejected the server API credentials. Verify GEMINI_API_KEY in .env.local.",
      retryable: false,
      setupGuide: GEMINI_SETUP_GUIDE,
      cause: error,
    });
  }

  if (status === 404) {
    return new GeminiServiceError({
      code: "PROVIDER_ERROR",
      status: 502,
      message:
        "The configured Gemini model was not found or is unavailable for this API key. Check GEMINI_MODEL in .env.local.",
      retryable: false,
      cause: error,
    });
  }

  if (status === 400) {
    return new GeminiServiceError({
      code: "PROVIDER_ERROR",
      status: 400,
      message:
        "Gemini rejected the request parameters or transcript payload. Please review your input.",
      retryable: false,
      cause: error,
    });
  }

  if (status !== undefined && status >= 500) {
    return new GeminiServiceError({
      code: "PROVIDER_ERROR",
      status: 502,
      message:
        "Gemini encountered a temporary service error. Please try again shortly.",
      retryable: true,
      cause: error,
    });
  }

  if (isTransientNetworkError(error)) {
    return new GeminiServiceError({
      code: "PROVIDER_ERROR",
      status: 502,
      message:
        "A temporary network error interrupted the connection to Gemini. Please try again.",
      retryable: true,
      cause: error,
    });
  }

  return new GeminiServiceError({
    code: "PROVIDER_ERROR",
    status: 502,
    message:
      "Failed to generate content with Gemini. Please try again or check server configuration.",
    retryable: false,
    cause: error,
  });
}
