"use client";

import { useEffect, useState } from "react";
import {
  Container,
  Box,
  Heading,
  Field,
  Button,
  Stack,
  Alert,
  RadioGroup,
} from "@chakra-ui/react";
import { useRouter } from "next/navigation";
import { authMe } from "@/lib/api";

// In backend model, default role is limited to host | judge for now
export type DefaultRole = "host" | "judge";

const ROLE_KEY = "vpa_role_pref";

export default function SelectRolePage() {
  const router = useRouter();
  const [role, setRole] = useState<DefaultRole>("host");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        // Ensure user is authenticated; if 401 -> null -> redirect to login
        const me = await authMe();
        if (!me) {
          router.replace("/login");
          return;
        }
        if (me.roleDefault) {
          // Already has a role -> go to events
          router.replace("/events");
          return;
        }
        // Load previously selected (local) preference if any
        if (typeof window !== "undefined") {
          const pref = localStorage.getItem(ROLE_KEY) as DefaultRole | null;
          if (pref === "host" || pref === "judge") setRole(pref);
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Failed to load profile";
        setError(message);
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [router]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      // Persist locally for now until profile update API is available
      if (typeof window !== "undefined") {
        localStorage.setItem(ROLE_KEY, role);
      }
      router.replace("/events");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to save role";
      setError(message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Container maxW="md" py={16}>
        <Heading size="md">Loading…</Heading>
      </Container>
    );
  }

  return (
    <Container maxW="md" py={16}>
      <Box mb={8}>
        <Heading size="lg">Select your role</Heading>
      </Box>

      {error && (
        <Alert.Root status="error" mb={4}>
          <Alert.Indicator />
          <Alert.Description>{error}</Alert.Description>
        </Alert.Root>
      )}

      <Box as="form" onSubmit={onSubmit}>
        <Field.Root as="fieldset" mb={6}>
          <Field.Label as="legend">Default role</Field.Label>
          <RadioGroup.Root
            onValueChange={(e: { value: string | null }) =>
              setRole(((e.value as string) || "host") as DefaultRole)
            }
            value={role}
            name="role"
          >
            <Stack direction="column" gap={2}>
              <RadioGroup.Item value="host">
                <RadioGroup.ItemHiddenInput />
                <RadioGroup.ItemIndicator />
                <RadioGroup.ItemText>Host</RadioGroup.ItemText>
              </RadioGroup.Item>
              <RadioGroup.Item value="judge">
                <RadioGroup.ItemHiddenInput />
                <RadioGroup.ItemIndicator />
                <RadioGroup.ItemText>Judge</RadioGroup.ItemText>
              </RadioGroup.Item>
            </Stack>
          </RadioGroup.Root>
        </Field.Root>

        <Button colorScheme="blue" type="submit" loading={saving}>
          Continue
        </Button>
      </Box>
    </Container>
  );
}
