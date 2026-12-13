import { Button } from "./Button";

export function ErrorState({
    message = "Something went wrong.",
    onRetry,
}: {
    message?: string;
    onRetry?: () => void;
}) {
    return (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-6 text-center">
            <p className="text-sm text-red-700">{message}</p>
            {onRetry && (
                <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
                    Try again
                </Button>
            )}
        </div>
    );
}
