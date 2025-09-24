"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import AuthLayout from "@/components/auth/AuthLayout";
import TextField from "@/components/ui/TextField";
import PasswordField from "@/components/ui/PasswordField";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import styles from "./page.module.scss";
import { signUp } from "@/lib/authClient";
import { getUserById } from "@/lib/users";

export default function RegisterPage() {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    setSubmitting(true);
    try {
      const auth = await signUp(email, password);
      const user = await getUserById(auth.uid);
      router.replace(user ? "/" : "/select-role");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout title="Create account" subtitle="Sign up to get started.">
      {error ? <Alert>{error}</Alert> : null}

      <form className={styles.form} onSubmit={onSubmit}>
        <TextField
          label="Email"
          type="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.currentTarget.value)}
          required
        />

        <PasswordField
          label="Password"
          placeholder="At least 6 characters"
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
          required
        />

        <PasswordField
          label="Confirm password"
          placeholder="Repeat your password"
          value={confirm}
          onChange={(e) => setConfirm(e.currentTarget.value)}
          required
        />

        <Button type="submit" fullWidth loading={submitting}>
          Create account
        </Button>

        <p className={`${styles.center} ${styles.muted}`}>
          Already have an account?{" "}
          <Button type="button" variant="link" onClick={() => router.push("/login")}>
            Sign in
          </Button>
        </p>
      </form>
    </AuthLayout>
  );
}