import "server-only";

export { GEMINI_DEFAULTS } from "./config";
export {
  cosineSimilarity,
  embedDocumentTexts,
  embedSearchQuery,
  getGeminiEmbeddingConfig,
  l2Normalize,
  type EmbeddingTaskType,
  type EmbedTextOptions,
  type GeminiEmbedModelsClient,
} from "./embeddings";
export {
  classifyGeminiError,
  createNotConfiguredError,
  GEMINI_SETUP_GUIDE,
  GeminiServiceError,
  scrubSecrets,
  type GeminiErrorCode,
} from "./errors";
export {
  getGeminiClient,
  getGeminiModelConfig,
  isGeminiConfigured,
} from "./gemini";
export {
  generateStructuredContent,
  parseAndValidateModelJson,
  streamStructuredContent,
  type GeminiGenerationOptions,
  type GeminiModelsClient,
} from "./generate";
export {
  BASE_SYSTEM_INSTRUCTION,
  buildSystemInstruction,
  buildUserPrompt,
  TASK_PROMPT_TEMPLATES,
  type PromptBuildInput,
  type TaskPromptTemplate,
} from "./prompts";
export { createRateLimiter, generateApiRateLimiter } from "./rate-limit";
export { zodToGeminiJsonSchema } from "./schema";
