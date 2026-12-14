"use client";
import { useState } from "react";
import { api } from "@soko/client";
import { Button } from "@soko/ui";
export default function Check() {
  const [status, setStatus] = useState<"idle" | "pending" | "ready" | "failed">("idle");
  async function check() {
    setStatus("pending");
    try {
      const { data } = await api.GET("/api/v1/health/ready", { signal: AbortSignal.timeout(8000) });
      setStatus(data?.status === "ready" ? "ready" : "failed");
    } catch {
      setStatus("failed");
    }
  }
  return (
    <div className="mt-6">
      <Button onClick={check} disabled={status === "pending"}>
        {status === "pending"
          ? "Checking..."
          : status === "idle"
            ? "Check connection"
            : "Check again"}
      </Button>
      <output
        className={
          status === "failed"
            ? "block mt-4 text-[var(--accent)]"
            : "block mt-4 text-[var(--forest)]"
        }
      >
        {status === "ready"
          ? "API and database connected."
          : status === "failed"
            ? "Connection failed. Check the API, MySQL and migrations, then try again."
            : ""}
      </output>
    </div>
  );
}
