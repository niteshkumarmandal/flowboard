import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { isApiError } from "./http";

// Shape of one item in the server's validation "details" array.
interface ServerFieldError {
    path?: unknown;
    message?: unknown;
}

export function applyApiErrorToForm<T extends FieldValues>(
    error: unknown,
    setError: UseFormSetError<T>,
    fallbackMessage = "Something went wrong. Please try again.",
): void {
    if (isApiError(error)) {
        // The server told us exactly which fields are wrong: show them next to the inputs.
        if (error.code === "VALIDATION_ERROR" && Array.isArray(error.details)) {
            let mappedAny = false;
            for (const item of error.details as ServerFieldError[]) {
                if (
                    typeof item.path === "string" &&
                    item.path !== "" &&
                    typeof item.message === "string"
                ) {
                    setError(item.path as Path<T>, { message: item.message });
                    mappedAny = true;
                }
            }
            if (mappedAny) return;
        }
        // Any other API error: a message for the whole form.
        setError("root.server", { message: error.message });
        return;
    }

    // Not an API error (e.g. the network is down).
    setError("root.server", { message: fallbackMessage });
}
