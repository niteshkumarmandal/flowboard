import { Link } from "react-router-dom";

export function NotFoundPage() {
    return (
        <div className="mx-auto mt-24 max-w-sm px-4 text-center">
            <h1 className="text-2xl font-semibold">Page not found</h1>
            <p className="mt-2 text-slate-600">That address does not exist.</p>
            <Link to="/" className="mt-4 inline-block text-indigo-600 hover:underline">
                Go home
            </Link>
        </div>
    );
}
