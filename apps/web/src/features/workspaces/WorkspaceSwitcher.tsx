import { useState } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import { Button } from "@/ui/Button";
import { Modal } from "@/ui/Modal";
import { CreateWorkspaceForm } from "./CreateWorkspaceForm";
import { useWorkspaces } from "./hooks";

export function WorkspaceSwitcher() {
    const navigate = useNavigate();
    const match = useMatch("/w/:workspaceId/*");
    const currentId = match?.params.workspaceId ?? "";
    const workspaces = useWorkspaces();
    const [creating, setCreating] = useState(false);

    return (
        <div className="flex items-center gap-2">
            <select
                aria-label="Switch workspace"
                value={currentId}
                onChange={(event) => navigate(`/w/${event.target.value}`)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
            >
                {currentId === "" && <option value="">Select a workspace</option>}
                {workspaces.data?.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                        {workspace.name}
                    </option>
                ))}
            </select>

            <Button size="sm" variant="ghost" onClick={() => setCreating(true)}>
                + New
            </Button>

            <Modal open={creating} onClose={() => setCreating(false)} title="Create a workspace">
                <CreateWorkspaceForm
                    onCreated={(workspace) => {
                        setCreating(false);
                        navigate(`/w/${workspace.id}`);
                    }}
                    onCancel={() => setCreating(false)}
                />
            </Modal>
        </div>
    );
}
