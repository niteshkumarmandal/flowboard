import { AsyncLocalStorage } from "node:async_hooks";

export interface RequestContext {
    clientId: string | null; // which browser tab sent the request (from the x-client-id header)
    actorId: string | null; // which user (set by the authenticate middleware)
}

const storage = new AsyncLocalStorage<RequestContext>();

// Run `fn` with a fresh context. Everything `fn` does (event after awaits ) can read it.
export function runWithRequestContext<T>(context: RequestContext, fn: () => T): T {
    return storage.run(context, fn);
}

export function getRequestContext(): RequestContext | undefined {
    return storage.getStore();
}

// called by authenticate once we know who the user is.
export function setRequestActor(userId: string): void {
    const store = storage.getStore();
    if (store) store.actorId = userId;
}
