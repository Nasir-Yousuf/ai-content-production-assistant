import { z } from "zod";

/**
 * Subset of JSON Schema keywords accepted by Gemini `responseJsonSchema`
 * (per @google/genai GenerateContentConfig documentation).
 */
const SUPPORTED_GEMINI_SCHEMA_KEYS = new Set([
  "$id",
  "$defs",
  "$ref",
  "$anchor",
  "type",
  "format",
  "title",
  "description",
  "enum",
  "items",
  "prefixItems",
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
  "anyOf",
  "oneOf",
  "properties",
  "additionalProperties",
  "required",
  "propertyOrdering",
]);

function stripUnsupportedKeywords(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripUnsupportedKeywords(item));
  }

  if (typeof value !== "object" || value === null) {
    return value;
  }

  const record = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};

  for (const [key, entryValue] of Object.entries(record)) {
    if (!SUPPORTED_GEMINI_SCHEMA_KEYS.has(key)) {
      continue;
    }

    if (key === "properties" || key === "$defs") {
      if (typeof entryValue === "object" && entryValue !== null) {
        const mapped: Record<string, unknown> = {};
        for (const [propName, propSchema] of Object.entries(
          entryValue as Record<string, unknown>
        )) {
          mapped[propName] = stripUnsupportedKeywords(propSchema);
        }
        result[key] = mapped;
      }
      continue;
    }

    result[key] = stripUnsupportedKeywords(entryValue);
  }

  return result;
}

/**
 * Converts a Zod v4 schema into a Gemini-compatible JSON Schema object so that
 * Gemini structured output config and runtime Zod validation share one source of truth.
 */
export function zodToGeminiJsonSchema(
  schema: z.ZodType
): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema, {
    unrepresentable: "any",
  });
  return stripUnsupportedKeywords(jsonSchema) as Record<string, unknown>;
}
