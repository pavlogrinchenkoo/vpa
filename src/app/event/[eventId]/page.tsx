"use client";

import { useEffect, useMemo } from "react";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { getMe, type UserProfile } from "@/api/users.request";
import Loader from "@/components/widgets/Loader/Loader";

export default function EventEntryPage() {
  const router = useRouter();
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";
  const pathname = usePathname();
  const search = useSearchParams();

  const returnTo = useMemo(() => {
    const qs = search.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  }, [pathname, search]);

  useEffect(() => {
    if (!eventId) return;
    getMe()
      .then((profile: UserProfile | null) => {
        if (!profile || !profile.role) {
          router.replace(`/login?returnTo=${encodeURIComponent(returnTo)}`);
          return;
        }
        // If backend provides event-scoped claim, validate it (optional)
        // if (profile.eventId && profile.eventId !== eventId) {
        //   router.replace("/events");
        //   return;
        // }
        const dest =
          profile.role === "host"
            ? `/event/${encodeURIComponent(eventId)}/host`
            : profile.role === "judge"
              ? `/event/${encodeURIComponent(eventId)}/judge`
              : `/event/${encodeURIComponent(eventId)}/participant`;
        router.replace(dest);
      })
      .catch(() => {
        router.replace(`/login?returnTo=${encodeURIComponent(returnTo)}`);
      });
  }, [eventId, router, returnTo]);

  return <Loader text="Redirecting" />;
}