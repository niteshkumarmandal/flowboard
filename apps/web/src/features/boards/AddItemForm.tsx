import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { applyApiErrorToForm } from "@/lib/formErrors";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";

interface AddItemFormProps {
    label: string; // "Add a card" / "Add a list"
    placeholder: string;
    maxLength: number;
    onAdd: (title: string) => Promise<unknown>; // throws if the server refuses
}

export function AddItemForm({ label, placeholder, maxLength, onAdd }: AddItemFormProps) {
    const [open, setOpen] = useState(false);

    // Build the schema from the prop. useMemo: do not rebuild it on every render.
    const schema = useMemo(
        () => z.object({ title: z.string().trim().min(1, "Please enter a title").max(maxLength) }),
        [maxLength],
    );
    type Values = z.infer<typeof schema>;

    const {
        register,
        handleSubmit,
        reset,
        setError,
        formState: { errors, isSubmitting },
    } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { title: "" } });

    const onSubmit = handleSubmit(async ({ title }) => {
        try {
            await onAdd(title);
            reset(); // clear the field but keep the form open: add several items quickly
        } catch (error) {
            applyApiErrorToForm(error, setError);
        }
    });

    if (!open) {
        return (
            <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => setOpen(true)}
            >
                + {label}
            </Button>
        );
    }

    return (
        <form onSubmit={onSubmit} noValidate className="space-y-2">
            <Input
                label={label}
                autoFocus
                placeholder={placeholder}
                error={errors.title?.message}
                {...register("title")}
            />
            {errors.root?.server && (
                <p role="alert" className="text-sm text-red-600">
                    {errors.root.server.message}
                </p>
            )}
            <div className="flex gap-2">
                <Button type="submit" size="sm" loading={isSubmitting}>
                    Add
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
                    Cancel
                </Button>
            </div>
        </form>
    );
}
