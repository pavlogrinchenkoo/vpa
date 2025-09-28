"use client";

import * as React from "react";
import styles from "./PasswordField.module.scss";
import Button from "@/components/ui/Button";

type Props = React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
};

export default function PasswordField({ label, id, error, ...rest }: Props) {
  const [show, setShow] = React.useState(false);
  // Always call useId unconditionally, then choose final id
  const generatedId = React.useId();
  const inputId = id ?? generatedId;

  return (
    <div className={styles.row}>
      <label className={styles.label} htmlFor={inputId}>{label}</label>

      <div className={styles.wrap}>
        <input
          id={inputId}
          className={styles.input}
          type={show ? "text" : "password"}
          {...rest}
        />
        <span className={styles.right}>
          <Button
            type="button"
            variant="link"
            className={styles.iconBtn}
            onClick={() => setShow((v) => !v)}
            aria-label={show ? "Hide password" : "Show password"}
          >
            {show ? "Hide" : "Show"}
          </Button>
        </span>
      </div>

      {error ? <div className={styles.alert}>{error}</div> : null}
    </div>
  );
}
