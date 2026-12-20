import type { NotificationSummary } from "@flowboard/shared";
import { logger } from "../lib/logger";
import { userChannel } from "./keys";
import { redis } from "./redis";

export function pushNotification(userId: string, notification: NotificationSummary): void {
    redis.publish(userChannel(userId), JSON.stringify(notification)).catch((err: unknown) => {
        logger.warn(
            { err, userId },
            "failed to push a live notification (it is saved; the bell will refetch",
        );
    });
}
