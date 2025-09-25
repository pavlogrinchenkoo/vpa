"use client";

import * as React from "react";
import AuthLayout from "@/components/auth/AuthLayout";
import TextField from "@/components/ui/TextField";
import PasswordField from "@/components/ui/PasswordField";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import styles from "./page.module.scss";

export type LoginViewProps = {
  email: string;
  password: string;
  submitting: boolean;
  error: string | null;
  onEmailChange: (v: string) => void;
  onPasswordChange: (v: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onForgotPassword: () => void;
  onGoRegister: () => void;
};

export default function LoginView(props: LoginViewProps) {
  const {
    email,
    password,
    submitting,
    error,
    onEmailChange,
    onPasswordChange,
    onSubmit,
    onForgotPassword,
    onGoRegister,
  } = props;

  return (
    <AuthLayout title="Sign in" subtitle="Welcome back! Enter your credentials.">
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
          placeholder="••••••••"
          value={password}
          onChange={(e) => onPasswordChange(e.currentTarget.value)}
          required
        />

        <div className={styles.rowEnd}>
          <Button type="button" variant="link" onClick={onForgotPassword}>
            Forgot password?
          </Button>
        </div>

        <Button type="submit" fullWidth loading={submitting}>
          Sign In
        </Button>

        <p className={`${styles.center} ${styles.muted}`}>
          Don’t have an account?{" "}
          <Button type="button" variant="link" onClick={onGoRegister}>
            Create one
          </Button>
        </p>
      </form>
    </AuthLayout>
  );
}
