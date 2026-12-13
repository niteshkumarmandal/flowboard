import {
    byPosition,
    appendPlacement,
    computePlacement as computeSharedPlacement,
    PlacementError,
    type Placement,
    type Positioned,
} from "@flowboard/shared";
import { badRequest } from "./errors";

// Re-exports so existing imports keep working.
export { byPosition, appendPlacement };
export type { Placement, Positioned };

// Same function as the shared one, but a bad "prevId" becomes an HTTP 400.
export function computePlacement(siblings: Positioned[], prevId: string | null): Placement {
    try {
        return computeSharedPlacement(siblings, prevId);
    } catch (error) {
        if (error instanceof PlacementError) {
            throw badRequest(error.message, error.code);
        }
        throw error;
    }
}
