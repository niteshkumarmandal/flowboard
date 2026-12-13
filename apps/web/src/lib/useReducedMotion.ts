import { useEffect, useState } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";
const supported = () => typeof window !== "undefined" && typeof window.matchMedia === "function";

export function useReducedMotion(): boolean {
    const [reduced, setReduced] = useState(() =>
        supported() ? window.matchMedia(QUERY).matches : false,
    );

    useEffect(() => {
        if (!supported()) return;
        const media = window.matchMedia(QUERY);
        const onChange = () => setReduced(media.matches); // the user can change it while the app is open
        media.addEventListener("change", onChange);
        return () => media.removeEventListener("change", onChange);
    }, []);

    return reduced;
}
