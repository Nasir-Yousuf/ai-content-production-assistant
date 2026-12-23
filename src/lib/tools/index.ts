import "server-only";

export {
  AGENT_SYSTEM_INSTRUCTION,
  runAssistantQuery,
  runAssistantStream,
  type AgentModelsClient,
  type AgentRunOptions,
} from "./agent";
export {
  assertDocumentOwnership,
  assertToolAllowed,
  DEFAULT_TOOL_ALLOWLIST,
  enforceScopeConstraints,
  ToolSecurityError,
  type ToolExecutionContext,
  type ToolScopeRestriction,
} from "./auth";
export {
  APPROVED_TOOL_REGISTRY,
  getGeminiToolDeclarations,
  type ApprovedToolDefinition,
  type ApprovedToolExecutionResult,
} from "./definitions";
export { executeApprovedToolCall, type ExecutedToolOutcome } from "./executor";
