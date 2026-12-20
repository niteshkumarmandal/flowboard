import type { NotificationSummary } from "@flowboard/shared";

// "Asha mentioned you on "Write spec""
export function notificationText(notification: NotificationSummary): string {
    const who = notification.actorName ?? "Someone";
    return notification.type === "mention"
        ? `${who} mentioned you on "${notification.cardTitle}"`
        : `${who} assigned you to "${notification.cardTitle}"`;
}

// Where clicking it should go: the board, with the card open.
export function notificationLink(notification: NotificationSummary): string {
    return `/w/${notification.workspaceId}/b/${notification.boardId}?card=${notification.cardId}`;
}
