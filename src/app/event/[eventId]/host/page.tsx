"use client";

import { Container, Box, Heading } from "@chakra-ui/react";
import { useParams } from "next/navigation";
import Protected from "@/components/Protected";

export default function HostAdminPage() {
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";

  return (
    <Protected requiredRole="host" eventId={eventId}>
      <Container maxW="4xl" py={16}>
        <Box mb={8}>
          <Heading size="lg">Host admin</Heading>
        </Box>
        <Box color="gray.600">Placeholder host admin tools.</Box>
      </Container>
    </Protected>
  );
}
