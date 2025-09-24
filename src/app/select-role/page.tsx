"use client";

import * as React from "react";
import {useRouter} from "next/navigation";
import AuthLayout from "@/components/auth/AuthLayout";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import styles from "./page.module.scss";
import {getMe, createUser, type UserProfile} from "@/lib/users";

export type DefaultRole = "host" | "judge" | "participant";
const ROLE_KEY = "vpa_role_pref";

function RoleCard({
                    role,
                    title,
                    description,
                    selected,
                    onSelect,
                  }: {
  role: DefaultRole;
  title: string;
  description: string;
  selected: boolean;
  onSelect: (r: DefaultRole) => void;
}) {
  return (
    <button
      type="button"
      className={`${styles.card} ${selected ? styles.selected : ""}`}
      onClick={() => onSelect(role)}
    >
      <h4 className={styles.title}>{title}</h4>
      <p className={styles.desc}>{description}</p>
    </button>
  );
}

export default function SelectRolePage() {
  const router = useRouter();
  const [role, setRole] = React.useState<DefaultRole>("host");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [me, setMe] = React.useState<UserProfile | null>(null);

  React.useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const current = await getMe();
        if (!current) {
          router.replace("/login");
          return;
        }
        setMe(current);
        if (current.role) {
          router.replace("/");
          return;
        }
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
      if (!me) throw new Error("Not authenticated");
      await createUser({
        uid: me.uid,
        email: me.email,
        role,
      });

      router.replace("/");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save role");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <AuthLayout title="Loading…"/>;

  return (
    <AuthLayout title="Select your role" subtitle="Choose how you want to use the platform.">
      {error ? <Alert>{error}</Alert> : null}

      <form className={styles.form} onSubmit={onSubmit}>
        <div>
          <div className={styles.grid} aria-label="role options">
            <RoleCard
              role="host"
              title="Host"
              description="Create events and manage judges & participants."
              selected={role === "host"}
              onSelect={setRole}
            />
            <RoleCard
              role="judge"
              title="Judge"
              description="Score performances quickly and accurately."
              selected={role === "judge"}
              onSelect={setRole}
            />
            <RoleCard
              role="participant"
              title="Participant"
              description="Join events and see your results."
              selected={role === "participant"}
              onSelect={setRole}
            />
          </div>
        </div>

        <Button type="submit" fullWidth loading={saving}>
          Continue
        </Button>
      </form>
    </AuthLayout>
  );
}