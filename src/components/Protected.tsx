"use client";

import { ReactNode, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Container, Box, Heading } from "@chakra-ui/react";
import { useAuth } from "../lib/auth";

type Role = "host" | "judge" | "participant";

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
      if (loading) return;
      if (!user) {
        router.replace(redirectTo);
        return;
      }

      try {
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
      <Container maxW="lg" py={16}>
        <Box>
          <Heading size="md">Checking access…</Heading>
        </Box>
      </Container>
    );
  }

  return <>{children}</>;
}
