"use client";

import cn from "classnames";
import type { ButtonHTMLAttributes, PropsWithChildren } from "react";
import styles from "./Button.module.scss";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  loading?: boolean;
  fullWidth?: boolean;
  variant?: "primary" | "ghost" | "link";
};

export default function Button({
                                 loading,
                                 fullWidth,
                                 variant = "primary",
                                 className,
                                 children,
                                 disabled,
                                 ...rest
                               }: PropsWithChildren<Props>) {
  return (
    <button
      className={cn(
        styles.button,
        fullWidth && styles.full,
        variant === "ghost" && styles.ghost,
        variant === "link" && styles.link,
        className
      )}
      disabled={loading || disabled}
      {...rest}
    >
      {loading ? "Please wait…" : children}
    </button>
  );
}