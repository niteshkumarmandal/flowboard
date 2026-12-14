// "Is the user in the middle of a drag (or the instant after one)?"
// A counter, so overlapping begin/end pairs cannot confuse each other.
let busy = 0;
const listeners = new Set<() => void>();

function notify(): void {
    for (const listener of listeners) listener();
}

export const dragGate = {
    begin(): void {
        busy += 1;
        notify();
    },
    end(): void {
        busy = Math.max(0, busy - 1);
        notify();
    },
    isBusy: (): boolean => busy > 0,
    // Be told when the gate changes. Returns the unsubscribe function.
    subscribe(listener: () => void): () => void {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    },
};
