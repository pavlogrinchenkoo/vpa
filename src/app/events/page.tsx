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

export default function EventsLandingPage() {
  const router = useRouter();
  const [eventId, setEventId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const openEvent = () => {
    if (!eventId.trim()) {
      setError("Please enter an event ID.");
      return;
    }
    setError(null);
    router.push(`/event/${encodeURIComponent(eventId.trim())}/join`);
  };

  return (
    <Container maxW="lg" py={16}>
      <Box mb={8}>
        <Heading size="lg">Events</Heading>
      </Box>

      <Box mb={6} color="gray.600">
        Placeholder: host landing and event list will appear here.
      </Box>

      {error && (
        <Alert.Root status="warning" mb={4}>
          <Alert.Indicator />
          <Alert.Description>{error}</Alert.Description>
        </Alert.Root>
      )}

      <Field.Root mb={4}>
        <Field.Label>Open by Event ID</Field.Label>
        <Input
          value={eventId}
          onChange={(e) => setEventId(e.currentTarget.value)}
          placeholder="e.g., 2025-finals"
        />
      </Field.Root>

      <Button colorScheme="blue" onClick={openEvent}>
        Open
      </Button>
    </Container>
  );
}
