"use client";

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import styles from "./ToastProvider.module.scss";

export type ToastType = "success" | "error" | "info" | "warning";

export type ToastItem = {
  id: string;
  type: ToastType;
  message: string;
};

export type ToastContextValue = {
  show: (message: string, type?: ToastType, timeoutMs?: number) => void;
  success: (message: string, timeoutMs?: number) => void;
  error: (message: string, timeoutMs?: number) => void;
  info: (message: string, timeoutMs?: number) => void;
  warning: (message: string, timeoutMs?: number) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idSeq = useRef(0);

  const remove = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((message: string, type: ToastType = "info", timeoutMs: number = 3000) => {
    const id = `${Date.now()}_${idSeq.current++}`;
    const item: ToastItem = { id, type, message };
    setToasts((prev) => [...prev, item]);
    window.setTimeout(() => remove(id), timeoutMs);
  }, [remove]);

  const ctxValue = useMemo<ToastContextValue>(
    () => ({
      show,
      success: (msg, ms) => show(msg, "success", ms),
      error: (msg, ms) => show(msg, "error", ms),
      info: (msg, ms) => show(msg, "info", ms),
      warning: (msg, ms) => show(msg, "warning", ms),
    }),
    [show]
  );

  return (
    <ToastContext.Provider value={ctxValue}>
      {children}
      <div className={styles.container}>
        {toasts.map((t) => (
          <div key={t.id} className={`${styles.toast} ${styles[t.type]}`}>
            <div className={styles.message}>{t.message}</div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
