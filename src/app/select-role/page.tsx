"use client";

import * as React from "react";
import {useRouter} from "next/navigation";
import {createUser, getMe, UserProfile} from "@/api/users.request";
import SelectRoleView from "./SelectRoleView";
import {AuthProfile, meAuth} from "@/api/auth.request";

export type DefaultRole = "host" | "judge" | "participant";
const ROLE_KEY = "vpa_role_pref";

export default function SelectRolePage() {
  const router = useRouter();
  const [role, setRole] = React.useState<DefaultRole>("host");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [userAuth, setUserAuth] = React.useState<AuthProfile | null>(null);
  const [user, setUser] = React.useState<UserProfile | null>(null);

  React.useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const current = await meAuth();
        if (!current) {
          router.replace("/login");
          return;
        }
        try {
          const user = await getMe();
          if (user?.role) {
            router.replace("/events");
            return;
          }
          setUser(user);
        } catch (err: unknown) {
        }
        setUserAuth(current);
        const pref = (typeof window !== "undefined" && localStorage.getItem(ROLE_KEY)) as DefaultRole | null;
        if (pref === "host" || pref === "judge" || pref === "participant") setRole(pref);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to load profile");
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
      if (typeof window !== "undefined") localStorage.setItem(ROLE_KEY, role);
      if (!userAuth) {
        setError("Not authenticated");
        return;
      }
      await createUser({
        uid: userAuth!.uid,
        email: userAuth!.email,
        role,
      });

      router.replace("/events");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save role");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SelectRoleView
      role={role}
      loading={loading}
      saving={saving}
      error={error}
      onSelect={setRole}
      onSubmit={onSubmit}
    />
  );
}