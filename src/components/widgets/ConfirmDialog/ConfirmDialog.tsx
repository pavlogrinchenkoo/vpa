"use client";

import React from "react";
import styles from "./ConfirmDialog.module.scss";
import Button from "@/components/ui/Button";

export type ConfirmDialogProps = {
  open: boolean;
  title?: string;
  description?: string;
  confirmText?: string; // e.g., "Підтвердити"
  cancelText?: string; // e.g., "Скасувати"
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export default function ConfirmDialog({ open, title, description, confirmText = "Confirm", cancelText = "Cancel", loading, onConfirm, onCancel, }: ConfirmDialogProps) {
  if (!open) return null;

  function onBackdrop(e: React.MouseEvent) {
    // close when clicking backdrop only (not modal)
    if (e.target === e.currentTarget) onCancel();
  }

  return (
    <div className={styles.backdrop} onMouseDown={onBackdrop}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-desc">
        {title && (
          <h3 id="confirm-title" className={styles.title}>{title}</h3>
        )}
        {description && (
          <p id="confirm-desc" className={styles.description}>{description}</p>
        )}
        <div className={styles.actions}>
          <Button variant="ghost" onClick={onCancel} disabled={loading}>{cancelText}</Button>
          <Button onClick={onConfirm} disabled={loading}>{loading ? "Please wait…" : confirmText}</Button>
        </div>
      </div>
    </div>
  );
}
