import { zodResolver } from "@hookform/resolvers/zod";
import {
    CreateLabelSchema,
    type CardSummary,
    type CreateLabelInput,
    type LabelSummary,
} from "@flowboard/shared";
import { useForm } from "react-hook-form";
import { useCreateLabel } from "@/features/boards/hooks";
import { applyApiErrorToForm } from "@/lib/formErrors";
import { cn } from "@/lib/cn";
import { readableTextColor } from "@/lib/color";
import { isApiError } from "@/lib/http";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { useToast } from "@/ui/Toast";
import { useSetCardLabels } from "./hooks";

export function CardLabels({
    card,
    labels,
    boardId,
    canWrite,
}: {
    card: CardSummary;
    labels: LabelSummary[];
    boardId: string;
    canWrite: boolean;
}) {
    const toast = useToast();
    const setLabels = useSetCardLabels(boardId);
    const createLabel = useCreateLabel(boardId);

    const {
        register,
        handleSubmit,
        reset,
        setError,
        formState: { errors, isSubmitting },
    } = useForm<CreateLabelInput>({
        resolver: zodResolver(CreateLabelSchema),
        defaultValues: { name: "", color: "#3b82f6" },
    });

    const toggle = (labelId: string) => {
        // New full set: remove it if present, add it if absent.
        const next = card.labelIds.includes(labelId)
            ? card.labelIds.filter((id) => id !== labelId)
            : [...card.labelIds, labelId];
        setLabels.mutate(
            { cardId: card.id, labelIds: next },
            { onError: () => toast.error("Could not update labels.") },
        );
    };

    const onCreate = handleSubmit(async (values) => {
        try {
            await createLabel.mutateAsync(values);
            reset();
        } catch (error) {
            if (isApiError(error) && error.code === "LABEL_EXISTS") {
                setError("name", { message: "A label with this name already exists." });
                return;
            }
            applyApiErrorToForm(error, setError);
        }
    });

    return (
        <section aria-label="Labels" className="space-y-2">
            <h3 className="text-sm font-medium text-slate-700">Labels</h3>

            {labels.length === 0 && (
                <p className="text-sm text-slate-500">This board has no labels yet.</p>
            )}

            <div className="flex flex-wrap gap-2">
                {labels.map((label) => {
                    const active = card.labelIds.includes(label.id);
                    return (
                        <button
                            key={label.id}
                            type="button"
                            disabled={!canWrite || setLabels.isPending}
                            aria-pressed={active}
                            onClick={() => toggle(label.id)}
                            className={cn(
                                "rounded-full px-3 py-1 text-xs font-medium ring-offset-1 disabled:opacity-60",
                                active ? "ring-2 ring-slate-900" : "opacity-60 hover:opacity-100",
                            )}
                            style={{
                                backgroundColor: label.color,
                                color: readableTextColor(label.color),
                            }}
                        >
                            {label.name}
                        </button>
                    );
                })}
            </div>

            {canWrite && (
                <form onSubmit={onCreate} noValidate className="flex items-end gap-2">
                    <div className="flex-1">
                        <Input
                            label="New label"
                            placeholder="e.g. urgent"
                            error={errors.name?.message}
                            {...register("name")}
                        />
                    </div>
                    <input
                        type="color"
                        aria-label="Label colour"
                        className="mb-0.5 h-9 w-10 cursor-pointer rounded border border-slate-300"
                        {...register("color")}
                    />
                    <Button type="submit" size="sm" loading={isSubmitting} className="mb-0.5">
                        Add
                    </Button>
                </form>
            )}
            {errors.root?.server && (
                <p role="alert" className="text-sm text-red-600">
                    {errors.root.server.message}
                </p>
            )}
        </section>
    );
}
