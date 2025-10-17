"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import styles from "./page.module.scss";
import { getEvent, type Performance, verifyPerformancePassword } from "@/api/events.request";
import Badge from "@/components/ui/Badge";

const tokenKey = (eventId: string, performanceId: string) =>
  `participant:${eventId}:${performanceId}:token`;

export default function ParticipantPage() {
  const params = useParams<{ eventId: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const eventId = (params?.eventId as string) || "";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [performances, setPerformances] = useState<Performance[]>([]);

  const [query, setQuery] = useState("");
  const [releasedOnly, setReleasedOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedPerf, setSelectedPerf] = useState<Performance | null>(null);
  const [pwd, setPwd] = useState("");
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdLoading, setPwdLoading] = useState(false);
  const autoOpenedRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    async function load() {
      if (!eventId) return;
      setLoading(true);
      setError(null);
      try {
        const ev = await getEvent(eventId);
        if (!mounted) return;
        const list = (ev.performances || []).map((p) => ({ ...p, released: !!p.released })) as Performance[];
        setPerformances(list);

        const perfId = search?.get("perf");
        const reauth = search?.get("reauth");
        if (!autoOpenedRef.current && perfId && reauth === "1") {
          const found = list.find((p) => String(p.id) === String(perfId));
          if (found && (found as any).released) {
            autoOpenedRef.current = true;
            setTimeout(() => openFor(found as Performance), 0);
          }
        }
      } catch (e: any) {
        setError(e?.message || "Failed to load performances");
      } finally {
        if (mounted) setLoading(false);
      }
    }
    load();
    return () => {
      mounted = false;
    };
  }, [eventId, search]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let items = performances;
    if (releasedOnly) items = items.filter((p) => !!p.released);
    if (q) {
      items = items.filter((p) => {
        const name = (p.name || "").toLowerCase();
        const cls = (p.classification || "").toLowerCase();
        return name.includes(q) || cls.includes(q);
      });
    }
    return items;
  }, [performances, query, releasedOnly]);

  function openFor(perf: Performance) {
    const token = sessionStorage.getItem(tokenKey(eventId, perf.id));
    if (token) {
      router.push(`/event/${encodeURIComponent(eventId)}/results/${encodeURIComponent(perf.id)}`);
      return;
    }
    setSelectedPerf(perf);
    setPwd("");
    setPwdError(null);
    setModalOpen(true);
  }

  async function onSubmitPwd(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPerf || !pwd.trim()) return;
    setPwdLoading(true);
    setPwdError(null);
    try {
      const { access } = await verifyPerformancePassword(eventId, selectedPerf.id, pwd.trim());
      sessionStorage.setItem(tokenKey(eventId, selectedPerf.id), access);
      setModalOpen(false);
      router.push(`/event/${encodeURIComponent(eventId)}/results/${encodeURIComponent(selectedPerf.id)}`);
    } catch (err: any) {
      const code = String(err?.code || "").toUpperCase();
      if (code === "INVALID_GROUP_PASSWORD") setPwdError("Invalid password. Please try again.");
      else setPwdError("An unexpected error occurred. Please try again later.");
    } finally {
      setPwdLoading(false);
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Public results</h1>
          <p className={styles.subtitle}>Choose a performance with released results and enter the group password.</p>
        </div>
        <div className={styles.tools}>
          <div className={styles.search}>
            <input
              className={styles.input}
              placeholder="Search by name or classification…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <svg className={styles.searchIcon} viewBox="0 0 24 24" aria-hidden>
              <path d="M15.5 14h-.79l-.28-.27A6.5 6.5 0 1 0 14 15.5l.27.28v.79L20 21.5 21.5 20l-6-6zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z" />
            </svg>
          </div>
          <label className={styles.switch}>
            <input
              type="checkbox"
              checked={releasedOnly}
              onChange={(e) => setReleasedOnly(e.target.checked)}
            />
            <span>Released only</span>
          </label>
        </div>
      </header>

      {error && <div className={styles.error}>{error}</div>}

      {loading ? (
        <div className={styles.placeholder}>Loading…</div>
      ) : (
        <section className={styles.section}>
          <ul className={styles.list}>
            {filtered.map((p) => (
              <li key={p.id} className={styles.item}>
                <div className={styles.itemLeft}>
                  <div className={styles.itemTitle}>
                    {p.name}
                    {p.released ? <span className={styles.dot} /> : null}
                  </div>
                  <div className={styles.itemMeta}>
                    {p.classification ? <span className={styles.metaTag}>{p.classification}</span> : <span className={styles.metaMuted}>No class</span>}
                    {p.status ? <span className={styles.metaSep} /> : null}
                    {p.status ? <span className={styles.metaMuted}>{p.status}</span> : null}
                  </div>
                </div>
                <div className={styles.itemRight}>
                  {p.released ? (
                    <button className={styles.btn} onClick={() => openFor(p)}>View</button>
                  ) : (
                    <Badge label="Not released" />
                  )}
                </div>
              </li>
            ))}
            {filtered.length === 0 && (
              <li className={styles.placeholder}>No performances match your filters</li>
            )}
          </ul>
        </section>
      )}

      {modalOpen && selectedPerf && (
        <div className={styles.modalBackdrop} onClick={() => !pwdLoading && setModalOpen(false)}>
          <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
            <h2 className={styles.modalTitle}>Access: {selectedPerf.name}</h2>
            <form className={styles.form} onSubmit={onSubmitPwd}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="groupPwd">Group password</label>
                <input
                  id="groupPwd"
                  className={styles.input}
                  type="password"
                  value={pwd}
                  onChange={(e) => setPwd(e.target.value)}
                  autoFocus
                />
              </div>
              {pwdError && <div className={styles.error}>{pwdError}</div>}
              <div className={styles.actions}>
                <button type="button" className={styles.btnGhost} onClick={() => setModalOpen(false)} disabled={pwdLoading}>
                  Cancel
                </button>
                <button type="submit" className={styles.btn} disabled={pwdLoading || !pwd.trim()}>
                  {pwdLoading ? "Checking…" : "Confirm"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
