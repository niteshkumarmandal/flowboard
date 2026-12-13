import type { CookieOptions, Response } from "express";
import { REFRESH_COOKIE_NAME, REFRESH_TOKEN_TTL_DAYS } from "../../config/constants";
import { env } from "../../config/env";

const baseOptions: CookieOptions = {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
};

export function setRefreshCookie(res: Response, token: string): void {
    res.cookie(REFRESH_COOKIE_NAME, token, {
        ...baseOptions,
        maxAge: REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    });
}

export function clearRefreshCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE_NAME, baseOptions);
}
