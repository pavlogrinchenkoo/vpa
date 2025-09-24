"use client";

import type { HTMLAttributes } from "react";
import styles from "./Alert.module.scss";

export default function Alert({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`${styles.alert} ${className || ""}`} {...rest}>
      {children}
    </div>
  );
}
