import { z } from "zod";

// REUSABLAE BUILDING BLOCKS

export const EmailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const PasswordSchema = z
    .string()
    .min(10, "Password must be at least 10 characters")
    .max(128, "Password must be at most 128 characters");

// Opaque tokens from emails (verify / reset / invite). We cap length defensively.
export const TokenSchema = z.string().min(1).max(200);

// REQUEST BODIES

export const SignupSchema = z.object({
    email: EmailSchema,
    password: PasswordSchema,
    name: z.string().trim().min(1, "Name is required").max(80),
});

export const LoginSchema = z.object({
    email: EmailSchema,
    password: z.string().min(1).max(128),
});

export const ForgotPasswordSchema = z.object({ email: EmailSchema });

export const ResetPasswordSchema = z.object({
    token: TokenSchema,
    password: PasswordSchema,
});

export const VerifyEmailSchema = z.object({ token: TokenSchema });

// RESPONSES
export const PublicUserSchema = z.object({
    id: z.uuid(),
    email: z.string(),
    name: z.string(),
    emailVerified: z.boolean(),
});

export const AuthResponseSchema = z.object({
    accessToken: z.string(),
    user: PublicUserSchema,
});

// TYPES DERIVED FROM THE SCHEMAS
export type SignupInput = z.infer<typeof SignupSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type PublicUser = z.infer<typeof PublicUserSchema>;
export type AuthResponse = z.infer<typeof AuthResponseSchema>;
