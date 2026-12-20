import {
    index,
    integer,
    pgEnum,
    pgTable,
    primaryKey,
    text,
    timestamp,
    uniqueIndex,
    uuid,
    jsonb,
} from "drizzle-orm/pg-core";

export const workspaceRoleEnum = pgEnum("workspace_role", ["owner", "member", "viewer"]);
export const oneTimeTokenTypeEnum = pgEnum("one_time_token_type", [
    "email_verify",
    "password_reset",
]);

// A small helper so every table gets the same "created_at column."
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

//---------------------
// users
//---------------------
export const users = pgTable("users", {
    // defaultRandom() = Postgres generates a random UUID for us.
    id: uuid("id").primaryKey().defaultRandom(),

    // unique() = the database refuses a second row with the same email.
    // This is our REAL protection against duplicate accounts, even if two
    // signups arrive at the exact same millisecond.
    email: text("email").notNull().unique(),

    name: text("name").notNull(),

    // The argon2id hash string (it contains the salt and settings inside it).
    passwordHash: text("password_hash").notNull(),

    // NULL means "not verified yet". A timestamp means "verified at this time".
    // Storing WHEN is more useful than a plain true/false.
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),

    createdAt: createdAt(),
});

//------------------------------------------------------
// refresh_tokens: one row per refresh token ever issued.
//------------------------------------------------------
export const refreshTokens = pgTable(
    "refresh_tokens",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: uuid("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),

        // All tokens that descend from ONE login share a family id.
        // On reuse detection we revoke the whole family.
        familyId: uuid("family_id").notNull(),

        // SHA-256 of the token. The raw token only ever exists in the user's cookie.
        tokenHash: text("token_hash").notNull().unique(),

        expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),

        // Set when this token has been exchanged for a newer one (rotation).
        usedAt: timestamp("used_at", { withTimezone: true }),

        // Set when the session was ended (logout, password reset, reuse detected).
        revokedAt: timestamp("revoked_at", { withTimezone: true }),

        createdAt: createdAt(),
    },
    // Indexes make lookups fast. Without them Postgres reads the whole table.
    (t) => [
        index("refresh_tokens_user_id_idx").on(t.userId),
        index("refresh_tokens_family_id_idx").on(t.familyId),
    ],
);

//--------------------------------------------------------
// one_time_tokens: email verification links and password reset links.
// "One time" = each can be used exactly once, then it is dead.
//---------------------------------------------------------
export const oneTimeTokens = pgTable(
    "one_time_tokens",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: uuid("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
        type: oneTimeTokenTypeEnum("type").notNull(),
        tokenHash: text("token_hash").notNull().unique(),
        expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
        usedAt: timestamp("used_at", { withTimezone: true }),
        createdAt: createdAt(),
    },
    (t) => [index("one_time_tokens_user_type_idx").on(t.userId, t.type)],
);

// --------------------------------------------------------
// workspaces
// --------------------------------------------------------
export const workspaces = pgTable("workspaces", {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    // A URL-friendly unique name, e.g. "acme-team-a1b2c3".
    slug: text("slug").notNull().unique(),
    // "restrict" = you cannot delete a user who still owns a workspace.
    ownerId: uuid("owner_id")
        .notNull()
        .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
});

//---------------------------------------------------------
// memberships: which user is in which workspace, with which role. This is a "join table" for the many-to-many relationship users <-> workspaces.
//---------------------------------------------------------
export const memberships = pgTable(
    "memberships",
    {
        userId: uuid("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
        workspaceId: uuid("workspace_id")
            .notNull()
            .references(() => workspaces.id, { onDelete: "cascade" }),
        role: workspaceRoleEnum("role").notNull(),
        createdAt: createdAt(),
    },
    (t) => [
        // The PAIR is the primary key, so duplicates are impossible.
        primaryKey({ columns: [t.userId, t.workspaceId] }),
        // "List members of workspace X" is a very common query.
        index("memberships_workspace_id_idx").on(t.workspaceId),
    ],
);

//---------------------------------------------------------
// invites: "X invited abc@abc.com to workspace W as a member"
//---------------------------------------------------------
export const invites = pgTable(
    "invites",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        workspaceId: uuid("workspace_id")
            .notNull()
            .references(() => workspaces.id, { onDelete: "cascade" }),
        // The invite is BOUND to this email: only an account with this verified
        // email may accept it. Prevents a forwarded/leaked link being used by a stranger.
        email: text("email").notNull(),
        role: workspaceRoleEnum("role").notNull(),
        tokenHash: text("token_hash").notNull().unique(),
        invitedBy: uuid("invited_by")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
        expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
        acceptedAt: timestamp("accepted_at", { withTimezone: true }),
        createdAt: createdAt(),
    },
    (t) => [index("invites_workspace_email_idx").on(t.workspaceId, t.email)],
);

// -------------------------------------------------------
// boards
// -------------------------------------------------------
export const boards = pgTable(
    "boards",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        workspaceId: uuid("workspace_id")
            .notNull()
            .references(() => workspaces.id, { onDelete: "cascade" }),
        title: text("title").notNull(),
        description: text("description"), // nullable: no description is allowed
        // NULL = active. A timestamp = archived at that moment (read-only).
        archivedAt: timestamp("archived_at", { withTimezone: true }),
        createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
        // precision: 3 = milliseconds, so JS Dates round-trip exactly (see note 3 above)
        createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
            .notNull()
            .defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    // Serves "boards of workspace X, newest first, page by page".
    (t) => [index("boards_workspace_created_idx").on(t.workspaceId, t.createdAt, t.id)],
);

// ---------------------------------------------------------------
// lists (the columns of a board)
// ---------------------------------------------------------------
export const lists = pgTable(
    "lists",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        boardId: uuid("board_id")
            .notNull()
            .references(() => boards.id, { onDelete: "cascade" }),
        title: text("title").notNull(),
        // Fractional-index key that decides the order of lists inside the board.
        position: text("position").notNull(),
        createdAt: createdAt(),
    },
    (t) => [index("lists_board_id_idx").on(t.boardId)],
);

// ---------------------------------------------------------------
// cards
// ---------------------------------------------------------------
export const cards = pgTable(
    "cards",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        // Denormalised on purpose (see note 1). Always equals lists.board_id of listId.
        boardId: uuid("board_id")
            .notNull()
            .references(() => boards.id, { onDelete: "cascade" }),
        listId: uuid("list_id")
            .notNull()
            .references(() => lists.id, { onDelete: "cascade" }),
        title: text("title").notNull(),
        description: text("description"),
        position: text("position").notNull(), // order inside the list
        dueAt: timestamp("due_at", { withTimezone: true }),
        // Optimistic-concurrency counter. Starts at 1, +1 on every content edit.
        version: integer("version").notNull().default(1),
        createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
        createdAt: createdAt(),
        updatedAt: timestamp("updated_at", { withTimezone: true })
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (t) => [
        index("cards_list_id_idx").on(t.listId), // "cards of this list"
        index("cards_board_id_idx").on(t.boardId), // "cards of this board" (board detail)
    ],
);

// ---------------------------------------------------------------
// labels (defined per board)
// ---------------------------------------------------------------
export const labels = pgTable(
    "labels",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        boardId: uuid("board_id")
            .notNull()
            .references(() => boards.id, { onDelete: "cascade" }),
        name: text("name").notNull(),
        color: text("color").notNull(), // "#rrggbb"
        createdAt: createdAt(),
    },
    (t) => [uniqueIndex("labels_board_name_uq").on(t.boardId, t.name)],
);

// ---------------------------------------------------------------
// card_labels: many-to-many between cards and labels
// ---------------------------------------------------------------
export const cardLabels = pgTable(
    "card_labels",
    {
        cardId: uuid("card_id")
            .notNull()
            .references(() => cards.id, { onDelete: "cascade" }),
        labelId: uuid("label_id")
            .notNull()
            .references(() => labels.id, { onDelete: "cascade" }),
    },
    (t) => [
        primaryKey({ columns: [t.cardId, t.labelId] }),
        index("card_labels_label_id_idx").on(t.labelId),
    ],
);

// ---------------------------------------------------------------
// card_assignees: many-to-many between cards and users
// ---------------------------------------------------------------
export const cardAssignees = pgTable(
    "card_assignees",
    {
        cardId: uuid("card_id")
            .notNull()
            .references(() => cards.id, { onDelete: "cascade" }),
        userId: uuid("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
    },
    (t) => [
        primaryKey({ columns: [t.cardId, t.userId] }),
        index("card_assignees_user_id_idx").on(t.userId), // "all cards assigned to me"
    ],
);

export const notificationTypeEnum = pgEnum("notification_type", ["mention", "assigned"]);

// Milliseconds, so JS dates round-trip exactly (needed for cursor pagination).
const createdAtMs = () =>
    timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow();

export const comments = pgTable(
    "comments",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        cardId: uuid("card_id")
            .notNull()
            .references(() => cards.id, { onDelete: "cascade" }),
        boardId: uuid("board_id") // denormalised, like cards.board_id: cheap access checks
            .notNull()
            .references(() => boards.id, { onDelete: "cascade" }),
        // If the author's account is deleted we keep the comment, with no author.
        authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
        body: text("body").notNull(), // markdown, mention tokens included
        createdAt: createdAtMs(),
        editedAt: timestamp("edited_at", { withTimezone: true, precision: 3 }), // NULL = never edited
    },
    (t) => [index("comments_card_created_idx").on(t.cardId, t.createdAt, t.id)],
);

export const commentMentions = pgTable(
    "comment_mentions",
    {
        commentId: uuid("comment_id")
            .notNull()
            .references(() => comments.id, { onDelete: "cascade" }),
        userId: uuid("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
    },
    (t) => [primaryKey({ columns: [t.commentId, t.userId] })],
);

// The OUTBOX: facts that happened, written in the same transaction as the change.
export const outboxEvents = pgTable(
    "outbox_events",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        type: text("type").notNull(), // "card.moved", "comment.created"...
        boardId: uuid("board_id").notNull(), // NO foreign keys: an event is a fact, it must outlive its board
        workspaceId: uuid("workspace_id").notNull(),
        actorId: uuid("actor_id"), // who caused it (from the request context)
        payload: jsonb("payload").notNull(), // the event's `data`
        createdAt: createdAtMs(),
        publishedAt: timestamp("published_at", { withTimezone: true, precision: 3 }), // NULL = not delivered yet
    },
    (t) => [index("outbox_pending_idx").on(t.publishedAt, t.createdAt)],
);

// The ACTIVITY FEED: a projection (a read-optimised copy) built from outbox events.
export const activity = pgTable(
    "activity",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        // UNIQUE: the same event can never produce two feed entries (idempotency).
        eventId: uuid("event_id").notNull().unique(),
        boardId: uuid("board_id")
            .notNull()
            .references(() => boards.id, { onDelete: "cascade" }),
        actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
        type: text("type").notNull(),
        data: jsonb("data").notNull(),
        createdAt: createdAtMs(),
    },
    (t) => [index("activity_board_created_idx").on(t.boardId, t.createdAt, t.id)],
);

export const notifications = pgTable(
    "notifications",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: uuid("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
        type: notificationTypeEnum("type").notNull(),
        actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
        actorName: text("actor_name"), // SNAPSHOT of the actor's name
        workspaceId: uuid("workspace_id").notNull(),
        boardId: uuid("board_id")
            .notNull()
            .references(() => boards.id, { onDelete: "cascade" }),
        cardId: uuid("card_id")
            .notNull()
            .references(() => cards.id, { onDelete: "cascade" }), // card deleted: its notifications go too
        commentId: uuid("comment_id").references(() => comments.id, { onDelete: "cascade" }),
        cardTitle: text("card_title").notNull(),
        boardTitle: text("board_title").notNull(),
        excerpt: text("excerpt"),
        // UNIQUE: "mention:<commentId>:<userId>" etc. The database refuses a second copy.
        dedupeKey: text("dedupe_key").notNull().unique(),
        readAt: timestamp("read_at", { withTimezone: true, precision: 3 }), // NULL = unread
        createdAt: createdAtMs(),
    },
    (t) => [
        index("notifications_user_created_idx").on(t.userId, t.createdAt, t.id),
        index("notifications_user_unread_idx").on(t.userId, t.readAt),
    ],
);

// Row types for the new tables
export type User = typeof users.$inferSelect;
export type Workspace = typeof workspaces.$inferSelect;
export type Board = typeof boards.$inferSelect;
export type ListRow = typeof lists.$inferSelect;
export type CardRow = typeof cards.$inferSelect;
export type LabelRow = typeof labels.$inferSelect;
export type CommentRow = typeof comments.$inferSelect;
export type OutboxRow = typeof outboxEvents.$inferSelect;
export type ActivityRow = typeof activity.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
