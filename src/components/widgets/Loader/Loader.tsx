import React from "react";
import styles from "./Loader.module.scss";

type Props = {
  text?: string;
  className?: string;
};

export default function Loader({ text, className }: Props) {
  return (
    <div className={`${styles.root} ${className || ""}`.trim()}>
      {text && <div className={styles.text}>{text}</div>}
      <div className={styles.spinner} aria-label="loading" />
    </div>
  );
}
