"use client";

import { ReactNode } from "react";
import { ToastProvider } from "@/components/toast/ToastProvider";

// Application providers wrapper
// Note: Chakra UI removed; keep as a passthrough for future providers (e.g., theme, query client)
export default function Providers({ children }: { children: ReactNode }) {
  // Wrap with ToastProvider to enable global toasts
  return <ToastProvider>{children}</ToastProvider>;
}
