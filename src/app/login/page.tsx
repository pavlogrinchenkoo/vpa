"use client";

import { useState } from "react";
import {
  Container,
  Box,
  Heading,
  Field,
  Input,
  Button,
  Alert,
} from "@chakra-ui/react";
import { useRouter } from "next/navigation";
import { emailLogin } from "@/lib/auth";
import { auth } from "@/lib/firebase";
import { authSignin, authSignup, authMe } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      // 1) Firebase email/password
      await emailLogin(email, password);

      // 2) Get Firebase ID token and sign in to backend (store tokens)
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error("Failed to obtain ID token");
      await authSignin(idToken);

      // 3) Check user document via /auth/me
      let me = await authMe();

      // 4) If backend has no user (null), create it with /auth/signup and fetch again
      if (!me) {
        await authSignup(idToken);
        me = await authMe();
      }

      // 5) If no default role yet -> go to role selection, else to events
      if (!me || !me.roleDefault) router.replace("/select-role");
      else router.replace("/events");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Login failed";
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Container maxW="md" py={16}>
      <Box mb={8}>
        <Heading size="lg">Sign In</Heading>
      </Box>

      {error && (
        <Alert.Root status="error" mb={4}>
          <Alert.Indicator />
          <Alert.Description>{error}</Alert.Description>
        </Alert.Root>
      )}

      <Box as="form" onSubmit={onSubmit}>
        <Field.Root mb={4}>
          <Field.Label>Email</Field.Label>
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.currentTarget.value)}
            placeholder="you@example.com"
            required
          />
        </Field.Root>
        <Field.Root mb={6}>
          <Field.Label>Password</Field.Label>
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            placeholder="••••••••"
            required
          />
        </Field.Root>
        <Button colorScheme="blue" type="submit" loading={submitting}>
          Sign In
        </Button>
        <Box mt={4}>
          <Button variant="solid" onClick={() => router.push("/register")}>Create an account</Button>
        </Box>
      </Box>
    </Container>
  );
}
