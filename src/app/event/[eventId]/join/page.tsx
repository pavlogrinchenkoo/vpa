"use client";

import { useEffect, useState } from "react";
import {
  Container,
  Box,
  Heading,
  Field,
  Input,
  Button,
  RadioGroup,
  Stack,
  Alert,
} from "@chakra-ui/react";
import { useParams, useRouter } from "next/navigation";
import { useAuth, refreshClaims } from "@/lib/auth";

type Role = "host" | "judge" | "participant";

export default function JoinEventPage() {
  const router = useRouter();
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";
  const { user, loading } = useAuth();

  const [role, setRole] = useState<Role>("participant");
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [user, loading, router]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSubmitting(true);
    setError(null);

    try {
      const idToken = await user.getIdToken();
      const projectId = process.env.NEXT_PUBLIC_FB_PROJECT_ID || "";
      const defaultBase = `https://us-central1-${projectId}.cloudfunctions.net`;
      const base = process.env.NEXT_PUBLIC_FUNCTIONS_BASE_URL || defaultBase;
      const endpoint = `${base}/verifyAccessCodeRest`;
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ eventId, role, code, uid: user.uid }),
      });

      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data?.error || `Request failed (${resp.status})`);
      }

      await refreshClaims();

      if (role === "host") router.replace(`/event/${eventId}/host`);
      else if (role === "judge") router.replace(`/event/${eventId}/judge/wait`);
      else router.replace(`/event/${eventId}/participant`);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Failed to verify access code. Please check and try again.";
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Container maxW="md" py={16}>
      <Box mb={8}>
        <Heading size="lg">Join Event</Heading>
        <Box mt={2} color="gray.600">
          Event ID: {eventId}
        </Box>
      </Box>

      {error && (
        <Alert.Root status="error" mb={4}>
          <Alert.Indicator />
          <Alert.Description>{error}</Alert.Description>
        </Alert.Root>
      )}

      <Box as="form" onSubmit={onSubmit}>
        <Field.Root as="fieldset" mb={4}>
          <Field.Label as="legend">Select your role</Field.Label>
          <RadioGroup.Root
            onValueChange={(e: { value: string | null }) => setRole((e.value as Role) || "participant")}
            value={role}
            name="role"
          >
            <Stack direction="column" gap={2}>
              <RadioGroup.Item value="participant">
                <RadioGroup.ItemHiddenInput />
                <RadioGroup.ItemIndicator />
                <RadioGroup.ItemText>Participant / Director</RadioGroup.ItemText>
              </RadioGroup.Item>
              <RadioGroup.Item value="judge">
                <RadioGroup.ItemHiddenInput />
                <RadioGroup.ItemIndicator />
                <RadioGroup.ItemText>Judge</RadioGroup.ItemText>
              </RadioGroup.Item>
              <RadioGroup.Item value="host">
                <RadioGroup.ItemHiddenInput />
                <RadioGroup.ItemIndicator />
                <RadioGroup.ItemText>Host</RadioGroup.ItemText>
              </RadioGroup.Item>
            </Stack>
          </RadioGroup.Root>
        </Field.Root>

        <Field.Root mb={6}>
          <Field.Label>Access Code</Field.Label>
          <Input
            value={code}
            onChange={(e) => setCode(e.currentTarget.value)}
            placeholder="Enter your access code"
            required
          />
        </Field.Root>

        <Button colorScheme="blue" type="submit" loading={submitting} disabled={!user}>
          Continue
        </Button>
      </Box>
    </Container>
  );
}
