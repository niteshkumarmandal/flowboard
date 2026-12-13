import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { setAccessToken } from "@/lib/tokenStore";

afterEach(() => {
    cleanup(); // remove rendered components
    vi.unstubAllGlobals(); // restore the real fetch
    setAccessToken(null); // no token leaks between tests
});
