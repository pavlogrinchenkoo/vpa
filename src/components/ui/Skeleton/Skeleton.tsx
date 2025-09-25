"use client";

import * as React from "react";
import styles from "./Skeleton.module.scss";

export type SkeletonRowProps = {
  height?: number | string; // e.g., 48 or "56px"
  radius?: number | string; // e.g., 12 or "12px"
  className?: string;
  style?: React.CSSProperties;
};

function toCss(v?: number | string): string | undefined {
  if (v === undefined) return undefined;
  return typeof v === "number" ? `${v}px` : v;
}

type CSSVarStyle = React.CSSProperties & { [key: string]: string | number | undefined };

function SkeletonRow({ height, radius, className, style }: SkeletonRowProps) {
  const cssVars: CSSVarStyle = {};
  if (height !== undefined) cssVars["--sk-height"] = toCss(height);
  if (radius !== undefined) cssVars["--sk-radius"] = toCss(radius);
  return (
    <div
      className={[styles.row, className].filter(Boolean).join(" ")}
      style={{ ...cssVars, ...(style || {}) }}
    />
  );
}

export const Skeleton = { Row: SkeletonRow };
export default Skeleton;
