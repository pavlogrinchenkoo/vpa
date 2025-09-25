"use client";

import * as React from "react";
import AuthLayout from "@/components/auth/AuthLayout";
import TextField from "@/components/ui/TextField";
import PasswordField from "@/components/ui/PasswordField";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import styles from "./page.module.scss";

export type RegisterViewProps = {
  email: string;
  password: string;
  confirm: string;
  submitting: boolean;
  error: string | null;
  onEmailChange: (v: string) => void;
  onPasswordChange: (v: string) => void;
  onConfirmChange: (v: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onGoLogin: () => void;
};

export default function RegisterView(props: RegisterViewProps) {
  const {
    email,
    password,
    confirm,
    submitting,
    error,
    onEmailChange,
    onPasswordChange,
    onConfirmChange,
    onSubmit,
    onGoLogin,
  } = props;

  return (
    <AuthLayout title="Create account" subtitle="Sign up to get started.">
      {error ? <Alert>{error}</Alert> : null}

      <form className={styles.form} onSubmit={onSubmit}>
        <TextField
          label="Email"
          type="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => onEmailChange(e.currentTarget.value)}
          required
        />

        <PasswordField
          label="Password"
          placeholder="At least 6 characters"
          value={password}
          onChange={(e) => onPasswordChange(e.currentTarget.value)}
          required
        />

        <PasswordField
          label="Confirm password"
          placeholder="Repeat your password"
          value={confirm}
          onChange={(e) => onConfirmChange(e.currentTarget.value)}
          required
        />

        <Button type="submit" fullWidth loading={submitting}>
          Create account
        </Button>

        <p className={`${styles.center} ${styles.muted}`}>
          Already have an account?{" "}
          <Button type="button" variant="link" onClick={onGoLogin}>
            Sign in
          </Button>
        </p>
      </form>
    </AuthLayout>
  );
}
