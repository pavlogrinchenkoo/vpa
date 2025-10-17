"use client";

import * as React from "react";
import styles from "./Select.module.scss";
import classNames from "classnames";

type Option = { value: string; label: string; disabled?: boolean };

type Props = {
  id: string;
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  hint?: string;
  className?: string;
};

export default function Select({
                                 id,
                                 label,
                                 placeholder = "Select…",
                                 value,
                                 onChange,
                                 options,
                                 required,
                                 disabled,
                                 invalid,
                                 hint,
                                 className,
                               }: Props) {
  return (
    <div className={classNames(styles.field, className)}>
      <label className={styles.label} htmlFor={id}>
        {label} {required ? <span aria-hidden="true" className={styles.required}>*</span> : null}
      </label>

      <div className={classNames(styles.selectWrap, invalid && styles.invalid, disabled && styles.disabled)}>
        <select
          id={id}
          className={styles.select}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          disabled={disabled}
          aria-invalid={invalid || undefined}
        >
          <option value="">{placeholder}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>

        <svg className={styles.chevron} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M6.7 9.7a1 1 0 0 1 1.4 0L12 13.6l3.9-3.9a1 1 0 1 1 1.4 1.4l-4.6 4.6a1 1 0 0 1-1.4 0L6.7 11.1a1 1 0 0 1 0-1.4z" />
        </svg>
      </div>

      {hint ? <div className={styles.hint}>{hint}</div> : null}
      {invalid ? <div className={styles.error}>Please select a block</div> : null}
    </div>
  );
}