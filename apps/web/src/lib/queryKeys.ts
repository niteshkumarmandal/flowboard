export const queryKeys = {
  me: ["me"] as const,

  workspaces: ["workspaces"] as const,
  members: (workspaceId: string) => ["workspaces", workspaceId, "members"] as const,
  boards: (workspaceId: string) => ["workspaces", workspaceId, "boards"] as const,

  board: (boardId: string) => ["boards", boardId] as const,
};
