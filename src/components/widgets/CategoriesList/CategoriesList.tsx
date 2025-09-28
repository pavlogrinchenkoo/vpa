import React from "react";
import styles from "./CategoriesList.module.scss";
import type { Category } from "@/api/events.request";

type Props = {
  items: Category[];
};

export default function CategoriesList({ items }: Props) {
  if (!items.length) return <div className={styles.empty}>No categories</div>;
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Name</th>
            <th>Weight</th>
            <th>Color</th>
            <th>Judge</th>
          </tr>
        </thead>
        <tbody>
          {items.map((c) => (
            <tr key={c.id}>
              <td>{c.name}</td>
              <td>{Math.round((c.weight ?? 0) * 100)}%</td>
              <td>
                <span className={styles.color} style={{ background: c.color }} />
                <span>{c.color}</span>
              </td>
              <td className={styles.muted}>{c.judgeEmail ?? c.judgeId ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
