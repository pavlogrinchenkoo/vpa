"use client";

import { useEffect, useState } from "react";
import { Container, Box, Heading, Button, Alert } from "@chakra-ui/react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";

export default function HomePage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    const go = async () => {
      if (loading) return;
      if (!user) return; // show login button below

      try {
        const token = await user.getIdTokenResult();
        const role = token.claims?.role as string | undefined;
        const eventId = token.claims?.eventId as string | undefined;

        if (role && eventId) {
          if (role === "host") router.replace(`/event/${eventId}/host`);
          else if (role === "judge") router.replace(`/event/${eventId}/judge/wait`);
          else if (role === "participant") router.replace(`/event/${eventId}/participant`);
        }
      } catch (e: unknown) {
        const message = e instanceof Error ? e.message : "Registration failed";
        if (isMounted) setError(message ?? "Failed to read auth claims.");
      }
    };
    go();
    return () => {
      isMounted = false;
    };
  }, [user, loading, router]);

  return (
    <Container maxW="lg" py={16}>
      <Box textAlign="center" mb={8}>
        <Heading size="lg">Welcome</Heading>
      </Box>
      {error && (
        <Alert.Root status="error" mb={4}>
          <Alert.Indicator />
          <Alert.Description>{error}</Alert.Description>
        </Alert.Root>
      )}
      <Box textAlign="center">
        <Button colorScheme="blue" onClick={() => router.push("/login")}> 
          Go to Login
        </Button>
      </Box>
    </Container>
  );
}
