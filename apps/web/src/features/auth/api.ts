import {
    AuthResponseSchema,
    PublicUserSchema,
    type LoginInput,
    type SignupInput,
} from "@flowboard/shared";
import { z } from "zod";
import { apiFetch, apiSend } from "@/lib/http";

const MeResponseSchema = z.object({ user: PublicUserSchema });

export const authApi = {
    signup: (input: SignupInput) =>
        apiFetch("/auth/signup", {
            method: "POST",
            body: input,
            auth: false,
            schema: AuthResponseSchema,
        }),

    login: (input: LoginInput) =>
        apiFetch("/auth/login", {
            method: "POST",
            body: input,
            auth: false,
            schema: AuthResponseSchema,
        }),

    // The server requires the client header here (CSRF defence).
    logout: () => apiSend("/auth/logout", { method: "POST", auth: false, withClientHeader: true }),

    me: async () => (await apiFetch("/auth/me", { schema: MeResponseSchema })).user,

    verifyEmail: (token: string) =>
        apiSend("/auth/verify-email", { method: "POST", body: { token }, auth: false }),

    resendVerification: () => apiSend("/auth/resend-verification", { method: "POST" }),
};
