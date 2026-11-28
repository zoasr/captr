import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { WorkerStatus } from "../types";

export function useWorkerStatus() {
  const [status, setStatus] = useState<WorkerStatus | null>(null);
  useEffect(() => {
    let dispose = () => {};
    listen<WorkerStatus>("worker-status", ({ payload }) => setStatus(payload)).then((fn) => {
      dispose = fn;
    });
    invoke<WorkerStatus>("get_status").then(setStatus).catch(() => {});
    return () => dispose();
  }, []);
  return status;
}
