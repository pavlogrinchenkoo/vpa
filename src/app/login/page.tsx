"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { signIn } from "@/api/auth.request";
import { getUserById } from "@/api/users.request";
import LoginView from "./LoginView";

export default function LoginPage() {
  const router = useRouter();
  const [returnTo, setReturnTo] = React.useState<string | null>(null);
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
      router.replace(returnTo || (user ? "/events" : "/select-role"));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setSubmitting(false);
    }
  };

  React.useEffect(() => {
    try {
      if (typeof window !== "undefined") {
        const sp = new URLSearchParams(window.location.search);
        setReturnTo(sp.get("returnTo"));
      }
    } catch {
      // ignore
    }
  }, []);

  return (
    <LoginView
      email={email}
      password={password}
      submitting={submitting}
      error={error}
      onEmailChange={setEmail}
      onPasswordChange={setPassword}
      onSubmit={onSubmit}
      onForgotPassword={() => router.push("/reset-password")}
      onGoRegister={() => router.push("/register")}
    />
  );
}