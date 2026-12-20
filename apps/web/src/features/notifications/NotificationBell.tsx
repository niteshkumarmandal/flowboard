import * as Popover from "@radix-ui/react-popover";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { cn } from "@/lib/cn";
import { timeAgo } from "@/lib/dates";
import { Button } from "@/ui/Button";
import { Skeleton } from "@/ui/Skeleton";
import { useMarkAllRead, useMarkRead, useNotifications, useUnreadCount } from "./hooks";
import { notificationLink, notificationText } from "./notificationText";

export function NotificationBell() {
    const [open, setOpen] = useState(false);
    const navigate = useNavigate();
    const unread = useUnreadCount();
    const list = useNotifications(open); // loaded only while open
    const markRead = useMarkRead();
    const markAllRead = useMarkAllRead();

    const count = unread.data ?? 0;
    const badge = count > 99 ? "99+" : String(count);
    const items = list.data?.pages.flatMap((page) => page.items) ?? [];

    return (
        <Popover.Root open={open} onOpenChange={setOpen}>
            <Popover.Trigger
                aria-label={count > 0 ? `Notifications, ${count} unread` : "Notifications"}
                className="relative rounded-md p-2 text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
                <span aria-hidden>🔔</span>
                {count > 0 && (
                    <span
                        aria-hidden
                        className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-semibold leading-4 text-white"
                    >
                        {badge}
                    </span>
                )}
            </Popover.Trigger>

            <Popover.Portal>
                <Popover.Content
                    align="end"
                    sideOffset={8}
                    className="z-50 w-96 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white p-2 shadow-xl"
                >
                    <div className="flex items-center justify-between px-2 py-1">
                        <h2 className="text-sm font-semibold">Notifications</h2>
                        <Button
                            size="sm"
                            variant="ghost"
                            disabled={count === 0}
                            loading={markAllRead.isPending}
                            onClick={() => markAllRead.mutate()}
                        >
                            Mark all read
                        </Button>
                    </div>

                    {list.isPending && <Skeleton className="m-2 h-12" />}
                    {list.isSuccess && items.length === 0 && (
                        <p className="px-2 py-6 text-center text-sm text-slate-500">
                            You are all caught up.
                        </p>
                    )}

                    <ul className="max-h-96 overflow-y-auto">
                        {items.map((notification) => (
                            <li key={notification.id}>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!notification.readAt) markRead.mutate(notification.id);
                                        setOpen(false);
                                        navigate(notificationLink(notification));
                                    }}
                                    className={cn(
                                        "block w-full rounded-md px-2 py-2 text-left text-sm hover:bg-slate-50",
                                        !notification.readAt && "bg-indigo-50",
                                    )}
                                >
                                    <div>{notificationText(notification)}</div>
                                    {notification.excerpt && (
                                        <div className="truncate text-xs text-slate-500">
                                            {notification.excerpt}
                                        </div>
                                    )}
                                    <div className="text-xs text-slate-400">
                                        {notification.boardTitle} ·{" "}
                                        {timeAgo(notification.createdAt)}
                                    </div>
                                </button>
                            </li>
                        ))}
                    </ul>

                    {list.hasNextPage && (
                        <div className="p-2 text-center">
                            <Button
                                size="sm"
                                variant="secondary"
                                loading={list.isFetchingNextPage}
                                onClick={() => void list.fetchNextPage()}
                            >
                                Load more
                            </Button>
                        </div>
                    )}
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
