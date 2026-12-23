export type DatabaseErrorCode =
  | "DATABASE_NOT_CONFIGURED"
  | "INVALID_ID"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "CONNECTION_ERROR"
  | "DATABASE_ERROR";

export const MONGODB_SETUP_GUIDE =
  "Copy .env.example to .env.local, set MONGODB_URI (and optionally MONGODB_DB_NAME), then restart the Next.js server.";

const MONGO_URI_PATTERN = /mongodb(?:\+srv)?:\/\/[^\s'"]+/gi;

export function scrubMongoSecrets(message: string): string {
  return message.replace(MONGO_URI_PATTERN, "[REDACTED_MONGODB_URI]");
}

export interface DatabaseErrorOptions {
  code: DatabaseErrorCode;
  message: string;
  status: number;
  setupGuide?: string;
  issues?: string[];
  cause?: unknown;
}

export class DatabaseError extends Error {
  readonly code: DatabaseErrorCode;
  readonly status: number;
  readonly setupGuide?: string;
  readonly issues?: string[];

  constructor(options: DatabaseErrorOptions) {
    super(scrubMongoSecrets(options.message), { cause: options.cause });
    this.name = "DatabaseError";
    this.code = options.code;
    this.status = options.status;
    this.setupGuide = options.setupGuide;
    this.issues = options.issues;
  }

  toPublicPayload() {
    return {
      code: this.code,
      message: this.message,
      ...(this.setupGuide ? { setupGuide: this.setupGuide } : {}),
      ...(this.issues && this.issues.length > 0 ? { issues: this.issues } : {}),
    };
  }
}

export function createDatabaseNotConfiguredError(): DatabaseError {
  return new DatabaseError({
    code: "DATABASE_NOT_CONFIGURED",
    status: 503,
    message: "MongoDB Atlas is not configured on this server.",
    setupGuide: MONGODB_SETUP_GUIDE,
  });
}

function getNumericCode(error: unknown): number | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code: unknown }).code === "number"
  ) {
    return (error as { code: number }).code;
  }
  return undefined;
}

/**
 * Classifies MongoDB driver and validation errors into safe API errors without
 * leaking connection strings, credentials, or internal stack traces.
 */
export function classifyDatabaseError(error: unknown): DatabaseError {
  if (error instanceof DatabaseError) {
    return error;
  }

  const numericCode = getNumericCode(error);
  if (numericCode === 11000) {
    return new DatabaseError({
      code: "CONFLICT",
      status: 409,
      message: "A record with this unique identifier already exists.",
      cause: error,
    });
  }

  if (error instanceof Error) {
    const nameAndMsg = `${error.name} ${error.message}`.toLowerCase();
    if (
      nameAndMsg.includes("mongoserverselectionerror") ||
      nameAndMsg.includes("mongonetworkerror") ||
      nameAndMsg.includes("mongonetworktimeouterror") ||
      nameAndMsg.includes("econnrefused") ||
      nameAndMsg.includes("enotfound") ||
      nameAndMsg.includes("authentication failed") ||
      nameAndMsg.includes("tls")
    ) {
      return new DatabaseError({
        code: "CONNECTION_ERROR",
        status: 503,
        message:
          "Unable to connect to MongoDB Atlas. Verify MONGODB_URI, network access, and credentials.",
        setupGuide: MONGODB_SETUP_GUIDE,
        cause: error,
      });
    }
  }

  return new DatabaseError({
    code: "DATABASE_ERROR",
    status: 500,
    message: "A database error occurred while processing your request.",
    cause: error,
  });
}
