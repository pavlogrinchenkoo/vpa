"use client";

import React from "react";
import styles from "./Badge.module.scss";

// Unified enum for domain statuses used across the app
export enum BadgeStatus {
  InProgress = "In Progress",
  Evaluated = "Evaluated",
  Pending = "Pending",
  Private = "Private",
  Public = "Public",
  Connected = "Connected",
  Connecting = "Connecting…",
  Disconnected = "Disconnected",
}

export type BadgeTone = "neutral" | "success" | "info" | "warning" | "danger";
export type BadgeSize = "sm" | "md";

function toneFromStatus(status?: string): BadgeTone {
  switch ((status || "").toLowerCase()) {
    case "connected":
    case "online":
    case "evaluating":
    case "mic on":
      return "success";
    case "evaluated":
    case "public":
    case "waiting":
    case "in progress":
      return "info";
    case "pending":
    case "private":
    case "connecting":
    case "connecting…":
      return "warning";
    case "disconnected":
    case "offline":
    case "idle":
    case "mic off":
      return "danger";
    default:
      return "neutral";
  }
}

type NewProps = {
  /** Domain status enum (preferred) */
  kind?: BadgeStatus;
  /** Optional explicit label override */
  label?: string;
  /** Optional tone override */
  tone?: BadgeTone;
  size?: BadgeSize;
  className?: string;
};

// Backward-compat props (legacy)
type LegacyProps = {
  children?: React.ReactNode;
  status?: "success" | "warning" | "muted";
  className?: string;
};

type Props = NewProps & LegacyProps;

export default function Badge(props: Props) {
  const {kind, label, tone, size, className} = props;

  // New API via enum
  if (kind) {
    const text = label ?? kind;
    const appliedTone = tone ?? toneFromStatus(text);
    const cls = [
      styles.root,
      styles[appliedTone],
      size === "sm" ? styles.sm : "",
      className || "",
    ].filter(Boolean).join(" ");
    return <span className={cls}>{text}</span>;
  }

  // Legacy API fallback
  const legacyTone: BadgeTone | undefined =
    props.status === "success"
      ? "success"
      : props.status === "warning"
        ? "warning"
        : props.status === "muted"
          ? "neutral"
          : undefined;
  const text = label ?? (typeof props.children === "string" ? props.children : undefined) ?? "";
  const appliedTone = tone ?? legacyTone ?? toneFromStatus(text);
  const cls = [
    styles.root,
    styles[appliedTone],
    size === "sm" ? styles.sm : "",
    className || "",
  ].filter(Boolean).join(" ");
  return <span className={cls}>{text}</span>;
}
