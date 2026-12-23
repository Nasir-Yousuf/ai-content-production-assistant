import { z } from "zod";

import { nonEmptyString } from "./common";

export const registerSchema = z.object({
  name: nonEmptyString(2, 80),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid email address.")
    .max(160),
  password: z
    .string()
    .min(10, "Password must be at least 10 characters long.")
    .max(128, "Password must not exceed 128 characters.")
    .regex(/[A-Za-z]/, "Password must contain at least one letter.")
    .regex(/[0-9]/, "Password must contain at least one number."),
});

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid email address.")
    .max(160),
  password: z.string().min(1, "Password is required.").max(128),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
