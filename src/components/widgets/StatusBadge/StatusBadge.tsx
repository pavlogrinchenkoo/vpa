import React from "react";
import styles from "./StatusBadge.module.scss";

export type Status = "Pending" | "In Progress" | "Evaluated";

type Props = { status: Status; className?: string };

export default function StatusBadge({ status, className }: Props) {
  const cls = [styles.badge];
  if (status === "Pending") cls.push(styles.pending);
  else if (status === "In Progress") cls.push(styles.inProgress);
  else cls.push(styles.evaluated);
  if (className) cls.push(className);
  return <span className={cls.join(" ")}>{status}</span>;
}
