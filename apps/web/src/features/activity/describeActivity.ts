import type { ActivityEntry } from "@flowboard/shared";

export function describeActivity(
    entry: ActivityEntry,
    nameOf: (userId: string | null) => string,
): string {
    const who = nameOf(entry.actorId);
    const { event } = entry;

    switch (event.type) {
        case "card.created":
            return `${who} added "${event.data.cardTitle}" to ${event.data.listTitle}`;
        case "card.moved":
            return `${who} moved "${event.data.cardTitle}" from ${event.data.fromListTitle} to ${event.data.toListTitle}`;
        case "card.updated": {
            const what = event.data.fields.map((f) => (f === "dueAt" ? "due date" : f)).join(", ");
            return `${who} changed the ${what} of "${event.data.cardTitle}"`;
        }
        case "card.deleted":
            return `${who} deleted "${event.data.cardTitle}"`;
        case "card.assigned":
            return `${who} assigned ${nameOf(event.data.assigneeId)} to "${event.data.cardTitle}"`;
        case "card.unassigned":
            return `${who} removed ${nameOf(event.data.assigneeId)} from "${event.data.cardTitle}"`;
        case "comment.created":
            return `${who} commented on "${event.data.cardTitle}"`;
        case "comment.updated":
            return `${who} edited a comment on "${event.data.cardTitle}"`;
        case "list.created":
            return `${who} added the list "${event.data.listTitle}"`;
        case "list.deleted":
            return `${who} deleted the list "${event.data.listTitle}"`;
        case "board.archived":
            return `${who} archived this board`;
        case "board.unarchived":
            return `${who} restored this board`;
        default: {
            // A new event type that is not handled above stops the build here.
            const unhandled: never = event;
            void unhandled;
            return `${who} did something`;
        }
    }
}
