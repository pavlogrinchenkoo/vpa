"use client";

import { ReactNode, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import styles from "./Protected.module.scss";

// Minimal role type used in auth claims
// Note: Expand when adding more roles
export type Role = "host" | "judge" | "participant";

export default function Protected({
  requiredRole,
  eventId,
  redirectTo = "/login",
  children,
}: {
  requiredRole?: Role;
  eventId?: string;
  redirectTo?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    let mounted = true;

    const check = async () => {
      // Wait until auth state is known
      if (loading) return;

      // Redirect unauthenticated users
      if (!user) {
        router.replace(redirectTo);
        return;
      }

      try {
        // Read custom claims for role and event scope
        const token = await user.getIdTokenResult();
        const claims = token.claims || {};
        const role = claims.role as Role | undefined;
        const claimEventId = claims.eventId as string | undefined;

        const roleOk = requiredRole ? role === requiredRole : true;
        const eventOk = eventId ? claimEventId === eventId : true;

        if (roleOk && eventOk) {
          if (mounted) setAuthorized(true);
        } else {
          router.replace("/login");
        }
      } catch {
        router.replace("/login");
      }
    };

    check();
    return () => {
      mounted = false;
    };
  }, [user, loading, requiredRole, eventId, redirectTo, router]);

  if (!authorized) {
    return (
      <div className={styles.center}>
        <p className={styles.muted}>Checking access…</p>
      </div>
    );
  }

  return <>{children}</>;
}
