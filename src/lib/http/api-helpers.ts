import { NextResponse } from "next/server";
import type { z } from "zod";

import { classifyDatabaseError, DatabaseError } from "@/lib/db/errors";

const DEFAULT_JSON_MAX_BYTES = 1024 * 1024; // 1 MB

export function jsonOk<T>(data: T, status = 200) {
  return NextResponse.json(
    { data },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

export function databaseErrorResponse(error: unknown) {
  const classified = classifyDatabaseError(error);
  const status =
    classified.status >= 400 && classified.status <= 599
      ? classified.status
      : 500;
  return NextResponse.json(
    { error: classified.toPublicPayload() },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

export async function readBoundedJson(
  request: Request,
  maxBytes = DEFAULT_JSON_MAX_BYTES
): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new DatabaseError({
      code: "INVALID_INPUT",
      status: 415,
      message: "Content-Type must be application/json.",
    });
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new DatabaseError({
        code: "PAYLOAD_TOO_LARGE",
        status: 413,
        message: `Request body exceeds the ${Math.round(maxBytes / 1024)} KB limit.`,
      });
    }
  }

  const rawText = await request.text();
  if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
    throw new DatabaseError({
      code: "PAYLOAD_TOO_LARGE",
      status: 413,
      message: `Request body exceeds the ${Math.round(maxBytes / 1024)} KB limit.`,
    });
  }

  if (!rawText.trim()) {
    throw new DatabaseError({
      code: "INVALID_INPUT",
      status: 400,
      message: "Request body cannot be empty.",
    });
  }

  try {
    return JSON.parse(rawText);
  } catch {
    throw new DatabaseError({
      code: "INVALID_INPUT",
      status: 400,
      message: "Request body must be valid JSON.",
    });
  }
}

export function validateWithZod<T>(
  schema: z.ZodType<T>,
  payload: unknown
): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "body"}: ${issue.message}`
    );
    throw new DatabaseError({
      code: "INVALID_INPUT",
      status: 400,
      message: "Validation failed. Please review the highlighted fields.",
      issues,
    });
  }
  return parsed.data;
}
