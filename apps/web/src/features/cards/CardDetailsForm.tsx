import { zodResolver } from "@hookform/resolvers/zod";
import type { CardSummary, UpdateCardInput } from "@flowboard/shared";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { applyApiErrorToForm } from "@/lib/formErrors";
import { isoToLocalInput, localInputToIso } from "@/lib/dates";
import { isApiError } from "@/lib/http";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { Textarea } from "@/ui/Textarea";
import { useToast } from "@/ui/Toast";
import { useUpdateCard } from "./hooks";
import { useEffect } from "react";

// What the FORM holds: plain strings. (Converted to API values on submit.)
const CardFormSchema = z.object({
    title: z.string().trim().min(1, "Title is required").max(200),
    description: z.string().max(10_000),
    dueAt: z.string(), // "" = no due date, otherwise "YYYY-MM-DDTHH:mm" in local time
});
type CardFormValues = z.infer<typeof CardFormSchema>;

function toFormValues(card: CardSummary): CardFormValues {
    return {
        title: card.title,
        description: card.description ?? "",
        dueAt: isoToLocalInput(card.dueAt),
    };
}

export function CardDetailsForm({
    card,
    boardId,
    canWrite,
    onDirtyChange,
}: {
    card: CardSummary;
    boardId: string;
    canWrite: boolean;
    onDirtyChange: (dirty: boolean) => void;
}) {
    const toast = useToast();
    const updateCard = useUpdateCard(boardId);

    const {
        register,
        handleSubmit,
        setError,
        reset,
        formState: { errors, isDirty, dirtyFields, isSubmitting },
    } = useForm<CardFormValues>({
        resolver: zodResolver(CardFormSchema),
        defaultValues: toFormValues(card),
    });
    // Tell the modal whether the user has started editing (it decides what to do when the card changes).
    useEffect(() => {
        onDirtyChange(isDirty);
    }, [isDirty, onDirtyChange]);

    const onSubmit = handleSubmit(async (values) => {
        // Build the API body with ONLY the changed fields, plus the version we last saw.
        const changes: Omit<UpdateCardInput, "version"> = {};
        if (dirtyFields.title) changes.title = values.title;
        if (dirtyFields.description) {
            changes.description = values.description.trim() === "" ? null : values.description; // "" clears
        }
        if (dirtyFields.dueAt) changes.dueAt = localInputToIso(values.dueAt); // "" becomes null (clears)

        if (Object.keys(changes).length === 0) return; // nothing to send

        try {
            await updateCard.mutateAsync({
                cardId: card.id,
                input: { version: card.version, ...changes },
            });
            toast.success("Card saved");
            reset(values);
            // The board refetches; the new version changes our key; this form remounts fresh.
        } catch (error) {
            if (isApiError(error) && error.code === "VERSION_CONFLICT") {
                toast.error(
                    "Someone else changed this card. We loaded their version. Please re-apply your edit.",
                );
                return; // onSettled already refetched; the form remounts with the latest values
            }
            applyApiErrorToForm(error, setError);
        }
    });

    return (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
            <Input
                label="Title"
                disabled={!canWrite}
                error={errors.title?.message}
                {...register("title")}
            />
            <Textarea
                label="Description"
                rows={5}
                disabled={!canWrite}
                error={errors.description?.message}
                {...register("description")}
            />
            <Input
                label="Due date"
                type="datetime-local"
                disabled={!canWrite}
                error={errors.dueAt?.message}
                {...register("dueAt")}
            />

            {errors.root?.server && (
                <p role="alert" className="text-sm text-red-600">
                    {errors.root.server.message}
                </p>
            )}

            {canWrite && (
                <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
                    Save changes
                </Button>
            )}
        </form>
    );
}
