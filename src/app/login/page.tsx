"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import AuthLayout from "@/components/auth/AuthLayout";
import TextField from "@/components/ui/TextField";
import PasswordField from "@/components/ui/PasswordField";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import styles from "./page.module.scss";
import { signIn } from "@/lib/authClient";
import { getUserById } from "@/lib/users";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const auth = await signIn(email, password);
      console.log(auth.uid)
      const user = await getUserById(auth.uid);
      router.replace(user ? "/" : "/select-role");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout title="Sign in" subtitle="Welcome back! Enter your credentials.">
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
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
          required
        />

        <div className={styles.rowEnd}>
          <Button type="button" variant="link" onClick={() => router.push("/reset-password")}>
            Forgot password?
          </Button>
        </div>

        <Button type="submit" fullWidth loading={submitting}>
          Sign In
        </Button>

        <p className={`${styles.center} ${styles.muted}`}>
          Don’t have an account?{" "}
          <Button type="button" variant="link" onClick={() => router.push("/register")}>
            Create one
          </Button>
        </p>
      </form>
    </AuthLayout>
  );
}