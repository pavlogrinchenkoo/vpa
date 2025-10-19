"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { signUp } from "@/api/auth.request";
import { getUserById } from "@/api/users.request";
import RegisterView from "./RegisterView";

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
      router.replace(user ? "/events" : "/select-role");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <RegisterView
      email={email}
      password={password}
      confirm={confirm}
      submitting={submitting}
      error={error}
      onEmailChange={setEmail}
      onPasswordChange={setPassword}
      onConfirmChange={setConfirm}
      onSubmit={onSubmit}
      onGoLogin={() => router.push("/login")}
    />
  );
}