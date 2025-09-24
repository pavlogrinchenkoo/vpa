"use client";

import type { ReactNode } from "react";
import styles from "./AuthLayout.module.scss";

export default function AuthLayout({
                                     title,
                                     subtitle,
                                     children,
                                   }: {
  title: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    <div className={styles.root}>
      <div className={styles.shell}>
        <section className={styles.promo} aria-hidden="true">
          <h1>Visual Performance Assessment</h1>
          <p>Fast, precise scoring with roles and secure access.</p>
          <p>• Quick sign-in & registration</p>
          <p>• Roles: Host / Judge / Participant</p>
          <p>• Light & dark modes</p>
          <div className={`${styles.blob} ${styles.bl1}`} />
          <div className={`${styles.blob} ${styles.bl2}`} />
        </section>

        <section className={styles.card}>
          <h2>{title}</h2>
          {subtitle ? <p className={styles.sub}>{subtitle}</p> : null}
          {children}
        </section>
      </div>
    </div>
  );
}