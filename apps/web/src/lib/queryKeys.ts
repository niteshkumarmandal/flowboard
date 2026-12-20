export const queryKeys = {
    me: ["me"] as const,

    workspaces: ["workspaces"] as const,
    members: (workspaceId: string) => ["workspaces", workspaceId, "members"] as const,
    boards: (workspaceId: string) => ["workspaces", workspaceId, "boards"] as const,

    board: (boardId: string) => ["boards", boardId] as const,
    comments: (cardId: string) => ["cards", cardId, "comments"] as const,
    activity: (boardId: string) => ["boards", boardId, "activity"] as const,
    notifications: ["notifications"] as const,
    notificationList: ["notifications", "list"] as const,
    unreadCount: ["notifications", "unread-count"] as const,
};

// Keys for MUTATIONS. Used to count writes in flight and to find the pending ones.
export const mutationKeys = {
    // Prefix shared by EVERY optimistic mutation on one board.
    boardOptimistic: (boardId: string) => ["boards", boardId, "optimistic"] as const,
    moveCard: (boardId: string) => ["boards", boardId, "optimistic", "moveCard"] as const,
    moveList: (boardId: string) => ["boards", boardId, "optimistic", "moveList"] as const,
};
