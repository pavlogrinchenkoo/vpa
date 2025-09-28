import React from "react";
import styles from "./Badge.module.scss";

type Props = {
  children: React.ReactNode;
  status?: "success" | "warning" | "muted";
  className?: string;
};

export default function Badge({ children, status = "muted", className }: Props) {
  const cls = [styles.root, styles[status], className].filter(Boolean).join(" ");
  return <span className={cls}>{children}</span>;
}
