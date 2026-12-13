import { z } from "zod";
import { RoleSchema } from "./workspaces";

const Uuid = z.uuid();

// =======================================================
// Pagination (reused by any list endpoint that can grow big)
// ======================================================

// The envelope for paginated responses: the items plus "where to continue".
// nextCursor === null means "this was the last page".
export type Paginated<T> = { items: T[]; nextCursor: string | null };

// =======================================================
// Boards
// =======================================================

export const BoardSummarySchema = z.object({
    id: Uuid,
    workspaceId: Uuid,
    title: z.string(),
    description: z.string().nullable(),
    archived: z.boolean(),
    createdAt: z.string(),
});

export const CreateBoardSchema = z.object({
    title: z.string().trim().min(1, "Title is required").max(80),
    // nullish() = may be missing OR null. Both mean "no description".
    description: z.string().trim().max(500).nullish(),
});

export const UpdateBoardSchema = z
    .object({
        title: z.string().trim().min(1).max(80).optional(),
        // undefined = leave alone, null = clear it
        description: z.string().trim().max(500).nullable().optional(),
        archived: z.boolean().optional(),
    })
    // At least ONE field must be present, otherwise the request is pointless.
    .refine((v) => Object.values(v).some((x) => x !== undefined), {
        message: "Provide at least one field to update",
    });

// Query string for GET /workspaces/:id/boards
// Query strings are ALWAYS text, so we convert ("coerce") them.
export const ListBoardsQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20), // never allow "give me everything"
    cursor: z.string().max(300).optional(),
    // "true" / "false" text becomes a real boolean
    archived: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
});

// =======================================================
// Lists (the columns of a board)
// =======================================================

export const BoardListSummarySchema = z.object({
    id: Uuid,
    boardId: Uuid,
    title: z.string(),
    position: z.string(), // fractional-index key, e.g. "a0"
});

export const CreateListSchema = z.object({
    title: z.string().trim().min(1, "Title is required").max(80),
});
export const UpdateListSchema = CreateListSchema; // renaming has the same rules

// "Place this list right after <prevListId>. null means: put it first."
export const MoveListSchema = z.object({ prevListId: Uuid.nullable() });

// =======================================================
// Labels
// ==========================================================

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must look like #1a2b3c");

export const LabelSummarySchema = z.object({
    id: Uuid,
    boardId: Uuid,
    name: z.string(),
    color: z.string(),
});

export const CreateLabelSchema = z.object({
    name: z.string().trim().min(1).max(30),
    color: HexColor,
});

export const UpdateLabelSchema = z
    .object({
        name: z.string().trim().min(1).max(30).optional(),
        color: HexColor.optional(),
    })
    .refine((v) => v.name !== undefined || v.color !== undefined, {
        message: "Provide at least one field to update",
    });

// =======================================================
// Cards
// =======================================================

export const CardSummarySchema = z.object({
    id: Uuid,
    boardId: Uuid,
    listId: Uuid,
    title: z.string(),
    description: z.string().nullable(),
    position: z.string(),
    dueAt: z.string().nullable(),
    version: z.number().int(), // increases by 1 on every content edit
    labelIds: z.array(Uuid),
    assigneeIds: z.array(Uuid),
    createdAt: z.string(),
    updatedAt: z.string(),
});

export const CreateCardSchema = z.object({
    title: z.string().trim().min(1, "Title is required").max(200),
    description: z.string().max(10_000).nullish(),
    dueAt: z.iso.datetime().nullish(), // ISO date text like 2026-12-01T09:00:00Z
});

export const UpdateCardSchema = z
    .object({
        // The version the client last SAW. Required: this is the lost-update guard.
        version: z.number().int().positive(),
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().max(10_000).nullable().optional(),
        dueAt: z.iso.datetime().nullable().optional(),
    })
    .refine((v) => v.title !== undefined || v.description !== undefined || v.dueAt !== undefined, {
        message: "Provide at least one field to update",
    });

// "Put the card into list <listId>, right after <prevCardId> (null = at the top)."
export const MoveCardSchema = z.object({
    listId: Uuid,
    prevCardId: Uuid.nullable(),
});

// PUT = "replace the whole set". Sending [] clears it.
export const SetCardLabelsSchema = z.object({ labelIds: z.array(Uuid).max(30) });
export const SetCardAssigneesSchema = z.object({ userIds: z.array(Uuid).max(20) });

// =======================================================
// The whole board in one response
// =======================================================

export const BoardDetailSchema = z.object({
    board: BoardSummarySchema,
    lists: z.array(BoardListSummarySchema), // sorted by position
    cards: z.array(CardSummarySchema), // sorted by position (group by listId in the UI)
    labels: z.array(LabelSummarySchema),
    role: RoleSchema, // the CALLER's role, so the UI can hide buttons they cannot use
});

// =======================================================
// Types
// =======================================================
export type BoardSummary = z.infer<typeof BoardSummarySchema>;
export type CreateBoardInput = z.infer<typeof CreateBoardSchema>;
export type UpdateBoardInput = z.infer<typeof UpdateBoardSchema>;
export type ListBoardsQuery = z.infer<typeof ListBoardsQuerySchema>;
export type BoardListSummary = z.infer<typeof BoardListSummarySchema>;
export type CreateListInput = z.infer<typeof CreateListSchema>;
export type MoveListInput = z.infer<typeof MoveListSchema>;
export type LabelSummary = z.infer<typeof LabelSummarySchema>;
export type CreateLabelInput = z.infer<typeof CreateLabelSchema>;
export type UpdateLabelInput = z.infer<typeof UpdateLabelSchema>;
export type CardSummary = z.infer<typeof CardSummarySchema>;
export type CreateCardInput = z.infer<typeof CreateCardSchema>;
export type UpdateCardInput = z.infer<typeof UpdateCardSchema>;
export type MoveCardInput = z.infer<typeof MoveCardSchema>;
export type BoardDetail = z.infer<typeof BoardDetailSchema>;
