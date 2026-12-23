import type { Db } from "mongodb";

import type { SearchResultDto } from "@/lib/db/models";
import type { VectorSearchQueryOptions } from "@/lib/db/repositories/chunks";
import {
  APPROVED_TOOL_NAMES,
  type ApprovedToolName,
} from "@/lib/validation/tools";

export class ToolSecurityError extends Error {
  readonly code: "UNAUTHORIZED" | "TOOL_NOT_ALLOWED" | "SCOPE_VIOLATION";

  constructor(
    code: "UNAUTHORIZED" | "TOOL_NOT_ALLOWED" | "SCOPE_VIOLATION",
    message: string
  ) {
    super(message);
    this.name = "ToolSecurityError";
    this.code = code;
  }
}

export interface ToolScopeRestriction {
  podcastId?: string;
  episodeId?: string;
}

export interface ToolExecutionContext {
  /**
   * Server-side authenticated user identifier.
   * When present, every document access enforces `doc.ownerId === context.ownerId`.
   * Left undefined in single-tenant local workspace mode until auth is added.
   */
  ownerId?: string;
  /** Explicit allowlist of tools permitted for this request. */
  allowedTools: ReadonlySet<ApprovedToolName>;
  /** Optional scope boundaries enforced server-side regardless of model args. */
  scope?: ToolScopeRestriction;
  /** Optional dependency injection for isolated tests. */
  db?: Db;
  embedFn?: (query: string) => Promise<{ vector: number[]; model: string }>;
  searchFn?: (
    queryVector: number[],
    opts: VectorSearchQueryOptions
  ) => Promise<SearchResultDto[]>;
}

export const DEFAULT_TOOL_ALLOWLIST: ReadonlySet<ApprovedToolName> = new Set(
  APPROVED_TOOL_NAMES
);

export function assertToolAllowed(
  toolName: string,
  context: ToolExecutionContext
): asserts toolName is ApprovedToolName {
  if (
    !DEFAULT_TOOL_ALLOWLIST.has(toolName as ApprovedToolName) ||
    !context.allowedTools.has(toolName as ApprovedToolName)
  ) {
    throw new ToolSecurityError(
      "TOOL_NOT_ALLOWED",
      `Tool "${toolName}" is not permitted.`
    );
  }
}

/**
 * Enforces document ownership server-side whenever an authenticated `ownerId` is active.
 */
export function assertDocumentOwnership(
  doc: { ownerId?: string },
  context: ToolExecutionContext
): void {
  if (context.ownerId !== undefined && doc.ownerId !== context.ownerId) {
    throw new ToolSecurityError(
      "UNAUTHORIZED",
      "You do not have permission to access this resource."
    );
  }
}

/**
 * Prevents the model from escalating queries outside the caller's scoped podcast or episode.
 */
export function enforceScopeConstraints(
  requested: { podcastId?: string; episodeId?: string },
  context: ToolExecutionContext
): { podcastId?: string; episodeId?: string } {
  const scopePodcast = context.scope?.podcastId;
  const scopeEpisode = context.scope?.episodeId;

  if (
    scopePodcast &&
    requested.podcastId &&
    requested.podcastId !== scopePodcast
  ) {
    throw new ToolSecurityError(
      "SCOPE_VIOLATION",
      "Requested podcastId is outside the authorized scope."
    );
  }

  if (
    scopeEpisode &&
    requested.episodeId &&
    requested.episodeId !== scopeEpisode
  ) {
    throw new ToolSecurityError(
      "SCOPE_VIOLATION",
      "Requested episodeId is outside the authorized scope."
    );
  }

  return {
    podcastId: scopePodcast ?? requested.podcastId,
    episodeId: scopeEpisode ?? requested.episodeId,
  };
}
