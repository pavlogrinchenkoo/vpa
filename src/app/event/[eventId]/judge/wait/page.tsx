"use client";

import { Container, Box, Heading } from "@chakra-ui/react";
import { useParams } from "next/navigation";
import Protected from "@/components/Protected";

export default function JudgeWaitPage() {
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";

  return (
    <Protected requiredRole="judge" eventId={eventId}>
      <Container maxW="4xl" py={16}>
        <Box mb={8}>
          <Heading size="lg">Judging Queue</Heading>
        </Box>
        <Box color="gray.600">
          Placeholder: list of performances with statuses (read-only).
        </Box>
      </Container>
    </Protected>
  );
}
