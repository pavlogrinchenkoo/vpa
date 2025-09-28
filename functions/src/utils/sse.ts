// src/utils/sse.ts
// Utilities for Server-Sent Events (SSE)

import type {Response} from "express";

export type SseEvent = {
  event: string;
  data?: unknown;
  id?: string;
  retry?: number;
};

export const setSseHeaders = (res: Response): void => {
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  // Disable buffering on proxies like Nginx
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
};

export const writeEvent = (res: Response, evt: SseEvent): void => {
  if (evt.id) res.write(`id: ${evt.id}\n`);
  if (evt.retry) res.write(`retry: ${evt.retry}\n`);
  res.write(`event: ${evt.event}\n`);
  if (evt.data !== undefined) {
    const data = typeof evt.data === "string" ? evt.data : JSON.stringify(evt.data);
    // Split by newlines to comply with SSE framing
    const lines = String(data).split(/\r?\n/);
    for (const line of lines) {
      res.write(`data: ${line}\n`);
    }
  }
  res.write("\n");
};

export const startHeartbeat = (res: Response, intervalMs: number): ReturnType<typeof setInterval> => {
  return setInterval(() => {
    try {
      writeEvent(res, {event: "heartbeat", data: {ts: Date.now()}});
    } catch {
      // Ignore write errors; cleanup is handled by close event
    }
  }, intervalMs);
};

