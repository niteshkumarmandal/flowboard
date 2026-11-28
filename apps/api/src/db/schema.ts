import { index, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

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

// --------------------------------------------------------
// Row types, generated from the tables above.
// $inferSelect = "what a SELECT returns".
// --------------------------------------------------------
export type User = typeof users.$inferSelect;
export type Workspace = typeof workspaces.$inferSelect;
