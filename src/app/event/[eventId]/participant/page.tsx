"use client";

import { Container, Box, Heading } from "@chakra-ui/react";
import { useParams } from "next/navigation";
import Protected from "@/components/Protected";

export default function ParticipantPage() {
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";

  return (
    <Protected requiredRole="participant" eventId={eventId}>
      <Container maxW="4xl" py={16}>
        <Box mb={8}>
          <Heading size="lg">Participant</Heading>
        </Box>
        <Box color="gray.600">Your results will appear after release.</Box>
      </Container>
    </Protected>
  );
}
