import { zodResolver } from "@hookform/resolvers/zod";
import {
    CreateWorkspaceSchema,
    type CreateWorkspaceInput,
    type WorkspaceSummary,
} from "@flowboard/shared";
import { useForm } from "react-hook-form";
import { applyApiErrorToForm } from "@/lib/formErrors";
import { isApiError } from "@/lib/http";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { useCreateWorkspace } from "./hooks";

export function CreateWorkspaceForm({
    onCreated,
    onCancel,
}: {
    onCreated: (workspace: WorkspaceSummary) => void;
    onCancel?: () => void;
}) {
    const createWorkspace = useCreateWorkspace();

    const {
        register,
        handleSubmit,
        setError,
        formState: { errors, isSubmitting },
    } = useForm<CreateWorkspaceInput>({
        resolver: zodResolver(CreateWorkspaceSchema),
        defaultValues: { name: "" },
    });

    const onSubmit = handleSubmit(async (values) => {
        try {
            const workspace = await createWorkspace.mutateAsync(values);
            onCreated(workspace); // the parent decides what happens next
        } catch (error) {
            if (isApiError(error) && error.code === "EMAIL_NOT_VERIFIED") {
                setError("root.server", {
                    message:
                        "Please verify your email first. Check your inbox (or Mailpit in development).",
                });
                return;
            }
            applyApiErrorToForm(error, setError);
        }
    });

    return (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
            <Input
                label="Workspace name"
                placeholder="e.g. Acme Team"
                error={errors.name?.message}
                {...register("name")}
            />

            {errors.root?.server && (
                <p role="alert" className="text-sm text-red-600">
                    {errors.root.server.message}
                </p>
            )}

            <div className="flex gap-2">
                <Button type="submit" loading={isSubmitting}>
                    Create workspace
                </Button>
                {onCancel && (
                    <Button variant="secondary" onClick={onCancel}>
                        Cancel
                    </Button>
                )}
            </div>
        </form>
    );
}
