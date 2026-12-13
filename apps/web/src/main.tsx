import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppRouter } from "@/app/router";
import { Providers } from "@/app/providers";
import { createQueryClient } from "@/lib/queryClient";
import "./index.css";

// Created ONCE, outside React, so it is not recreated on re-renders.
const queryClient = createQueryClient();

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element #root not found in index.html");

createRoot(rootElement).render(
    <StrictMode>
        <Providers client={queryClient}>
            <AppRouter />
        </Providers>
    </StrictMode>,
);
