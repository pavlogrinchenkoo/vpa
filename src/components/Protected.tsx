"use client";

import { ReactNode, Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { getMe } from "@/api/users.request";
import styles from "./Protected.module.scss";
import Loader from "@/components/widgets/Loader/Loader";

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
  const pathname = usePathname();
  const search = useSearchParams();
  const [authorized, setAuthorized] = useState(false);

  const returnTo = useMemo(() => {
    const qs = search.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  }, [pathname, search]);

  useEffect(() => {
    let mounted = true;

    const check = async () => {
      try {
        const info = await getMe();
        if (!info || !info.role) {
          router.replace(`/login?returnTo=${encodeURIComponent(returnTo)}`);
          return;
        }
        const roleOk = requiredRole ? info.role === requiredRole : true;
        // Event scoping is not enforced here because UserProfile doesn't include eventId.
        // If needed later, extend /users/me to return event context and re-enable gating.
        const eventOk = true;
        if (roleOk && eventOk) {
          if (mounted) setAuthorized(true);
        } else {
          router.replace(`/login?returnTo=${encodeURIComponent(returnTo)}`);
        }
      } catch {

        router.replace(`/login?returnTo=${encodeURIComponent(returnTo)}`);
      }
    };

    check();
    return () => {
      mounted = false;
    };
  }, [requiredRole, eventId, redirectTo, router, returnTo]);

  return (
    <Suspense fallback={<div className={styles.center}><Loader text="Checking access" /></div>}>
      {authorized ? (
        <>{children}</>
      ) : (
        <div className={styles.center}>
          <Loader text="Checking access" />
        </div>
      )}
    </Suspense>
  );
}
