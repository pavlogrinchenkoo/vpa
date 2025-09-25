"use client";

import * as React from "react";
import styles from "./TextField.module.scss";

export interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
}

export default function TextField({ label, id, error, className, ...rest }: TextFieldProps) {
  // Always call useId unconditionally, then choose final id
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  return (
    <div className={styles.row}>
      <label className={styles.label} htmlFor={inputId}>{label}</label>
      <input id={inputId} className={`${styles.input} ${className || ""}`} {...rest} />
      {error ? <div className={styles.alert}>{error}</div> : null}
    </div>
  );
}