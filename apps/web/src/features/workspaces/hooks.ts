import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateWorkspaceInput } from "@flowboard/shared";
import { queryKeys } from "@/lib/queryKeys";
import { workspacesApi } from "./api";

export function useWorkspaces() {
    return useQuery({
        queryKey: queryKeys.workspaces,
        queryFn: () => workspacesApi.list(),
    });
}

export function useMembers(workspaceId: string) {
    return useQuery({
        queryKey: queryKeys.members(workspaceId),
        queryFn: () => workspacesApi.members(workspaceId),
        enabled: workspaceId !== "", // do not run with an empty id
    });
}

export function useCreateWorkspace() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: CreateWorkspaceInput) => workspacesApi.create(input),
        // Returning the promise makes the mutation WAIT until the list is refetched.
        onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.workspaces }),
    });
}

export function useAcceptInvite() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (token: string) => workspacesApi.acceptInvite(token),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.workspaces }),
    });
}
