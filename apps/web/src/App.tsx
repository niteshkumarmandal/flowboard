import { useEffect, useState } from "react";
import { HealthResponseSchema, type HealthResponse } from "@flowboard/shared";

// The screen can be in exactly ONE of three states at any time.
// Modeling it like this makes impossible states (loading AND error) impossible.

type HealthState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; data: HealthResponse };

export function App() {
  const [state, setState] = useState<HealthState>({ status: "loading" });

  // useEffect runs code AFTER the first render, which is the right place for network calls.
  useEffect(() => {
    // Lets us cancel the request if this component disappers.
    const controller = new AbortController();

    async function checkHealth() {
      try {
        const response = await fetch("/api/health", { signal: controller.signal });

        // fetch does NOT throw on  404/500 , so we check manually.
        if (!response.ok) {
          throw new Error(`Server answered with HTTP ${response.status}`);
        }

        // Treat the response as "unknown" until validated.
        const json: unknown = await response.json();

        const data = HealthResponseSchema.parse(json);

        setState({ status: "ok", data });
      } catch (err) {
        // If we cancelled it, that's not an error worth showing.
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          message: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }

    void checkHealth();

    // Cleanup function : React calls it when the component unmounts.
    return () => controller.abort();
  }, []); // empty array = run once, when the component first appears

  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 480, margin: "64px auto", padding: 16 }}>
      <h1>Flowboard</h1>

      {state.status === "loading" && <p>Checking API...</p>}

      {state.status === "error" && <p style={{ color: "crimson" }}>API problem: {state.message}</p>}

      {state.status === "ok" && (
        <p style={{ color: "green" }}>API is healthy. Uptime: {state.data.uptimeSeconds}s</p>
      )}
    </main>
  );
}
