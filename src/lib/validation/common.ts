import { z } from "zod";

/**
 * MongoDB 24-character hex ObjectId string validator.
 */
export const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, "Expected a valid 24-character ObjectId");

/**
 * Reusable trimmed non-empty string builder.
 */
export const nonEmptyString = (minLength = 1, maxLength = 500) =>
  z.string().trim().min(minLength).max(maxLength);

/**
 * Pagination query parameters schema for API routes and server actions.
 */
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * Standardized tags list schema.
 */
export const tagsSchema = z
  .array(z.string().trim().min(1).max(40))
  .max(20)
  .default([]);

export type PaginationInput = z.infer<typeof paginationSchema>;
