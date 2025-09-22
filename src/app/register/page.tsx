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
import { createUserWithEmailAndPassword } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { authSignup, authMe } from "@/lib/api";

export default function RegisterPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    setSubmitting(true);
    try {
      // 1) Create Firebase account
      const cred = await createUserWithEmailAndPassword(auth, email, password);

      // 2) Backend signup with ID token
      const idToken = await cred.user.getIdToken();
      await authSignup(idToken);

      // 3) Get user profile from backend
      const me = await authMe();

      // 4) Route by default role presence
      if (!me || !me.roleDefault) router.replace("/select-role");
      else router.replace("/events");
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Registration failed";
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Container maxW="md" py={16}>
      <Box mb={8}>
        <Heading size="lg">Create account</Heading>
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

        <Field.Root mb={4}>
          <Field.Label>Password</Field.Label>
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            placeholder="••••••••"
            required
          />
        </Field.Root>

        <Field.Root mb={6}>
          <Field.Label>Confirm password</Field.Label>
          <Input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.currentTarget.value)}
            placeholder="••••••••"
            required
          />
        </Field.Root>

        <Button colorScheme="blue" type="submit" loading={submitting}>
          Create account
        </Button>
      </Box>
    </Container>
  );
}
