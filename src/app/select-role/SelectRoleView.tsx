"use client";

import * as React from "react";
import AuthLayout from "@/components/auth/AuthLayout";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import styles from "./page.module.scss";

export type DefaultRole = "host" | "judge" | "participant";

export type SelectRoleViewProps = {
  role: DefaultRole;
  loading: boolean;
  saving: boolean;
  error: string | null;
  onSelect: (r: DefaultRole) => void;
  onSubmit: (e: React.FormEvent) => void;
};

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
    <Button
      type="button"
      variant="link"
      className={`${styles.card} ${selected ? styles.selected : ""}`}
      onClick={() => onSelect(role)}
    >
      <h4 className={styles.title}>{title}</h4>
      <p className={styles.desc}>{description}</p>
    </Button>
  );
}

export default function SelectRoleView(props: SelectRoleViewProps) {
  const { role, loading, saving, error, onSelect, onSubmit } = props;
  if (loading) return <AuthLayout title="Loading…" />;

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
              onSelect={onSelect}
            />
            <RoleCard
              role="judge"
              title="Judge"
              description="Score performances quickly and accurately."
              selected={role === "judge"}
              onSelect={onSelect}
            />
            <RoleCard
              role="participant"
              title="Participant"
              description="Join events and see your results."
              selected={role === "participant"}
              onSelect={onSelect}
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
