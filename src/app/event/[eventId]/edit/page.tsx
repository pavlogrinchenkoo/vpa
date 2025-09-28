"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import EventSetupView from "@/components/views/EventSetupView/EventSetupView";
import { useToast } from "@/components/toast/ToastProvider";
import {
  getEvent,
  updateEvent,
  upsertCategory,
  deleteCategory,
  addPerformance,
  updatePerformance as updatePerf,
  deletePerformance as deletePerf,
  type Category,
  type Performance,
} from "@/api/events.request";

export default function EditEventPage() {
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";
  const router = useRouter();
  const toast = useToast();

  // Global
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Event form state
  const [title, setTitle] = useState("");
  const [dateInput, setDateInput] = useState("");
  const [isPublic, setIsPublic] = useState(false);

  // Categories
  const [categories, setCategories] = useState<Category[]>([]);
  const [catsLoading, setCatsLoading] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [catName, setCatName] = useState("");
  const [catColor, setCatColor] = useState("#2563eb");
  const [catWeightPct, setCatWeightPct] = useState<string>("20");
  const [catJudgeEmail, setCatJudgeEmail] = useState<string>("");
  const [catSubmitting, setCatSubmitting] = useState(false);
  const [judgeEmailByCategory, setJudgeEmailByCategory] = useState<Record<string, string>>({});

  // Performances
  const [performances, setPerformances] = useState<Performance[]>([]);
  const [perfsLoading, setPerfsLoading] = useState(false);
  const [perfError, setPerfError] = useState<string | null>(null);
  const [perfSubmitting, setPerfSubmitting] = useState(false);
  const [perfEditingId, setPerfEditingId] = useState<string | null>(null);
  const [perfName, setPerfName] = useState("");
  const [perfPassword, setPerfPassword] = useState("");
  const [perfVideoUrl, setPerfVideoUrl] = useState("");
  const [perfVideoStart, setPerfVideoStart] = useState<string>("");

  // Initial load
  useEffect(() => {
    let cancelled = false;
    const toLocalDateTimeInput = (iso: string): string => {
      // Robust conversion to yyyy-MM-ddTHH:mm in local time for <input type="datetime-local">
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "";
      const pad = (n: number) => String(n).padStart(2, "0");
      const yyyy = d.getFullYear();
      const MM = pad(d.getMonth() + 1);
      const dd = pad(d.getDate());
      const hh = pad(d.getHours());
      const mm = pad(d.getMinutes());
      return `${yyyy}-${MM}-${dd}T${hh}:${mm}`;
    };
    async function loadAll() {
      setLoading(true);
      setError(null);
      try {
        const ev = await getEvent(eventId);
        if (cancelled) return;
        setTitle(ev.title || "");
        setDateInput(ev.date ? toLocalDateTimeInput(ev.date) : "");
        setIsPublic(!!ev.public);
        // Normalize to strict shapes expected by UI types
        const cats = (ev.categories || []).map((c: Category) => ({
          id: String(c.id),
          name: String(c.name ?? ""),
          color: String(c.color ?? "#2563eb"),
          weight: typeof c.weight === "number" ? c.weight : 0,
          judgeId: typeof c.judgeId === "string" ? c.judgeId : (c.judgeId ?? null),
          judgeEmail: typeof c.judgeEmail === "string" ? c.judgeEmail : (c.judge && c.judge.email ? String(c.judge.email) : null),
        }));
        const perfs = (ev.performances || []).map((p: Performance) => {
          const raw = String(p.status ?? "Pending");
          const status: Performance["status"] = raw === "In Progress" ? "In Progress" : raw === "Evaluated" ? "Evaluated" : "Pending";
          return {
            id: String(p.id),
            name: String(p.name ?? ""),
            status,
            videoUrl: p.videoUrl ?? null,
            videoStartTs: typeof p.videoStartTs === "number" ? p.videoStartTs : (p.videoStartTs === null ? null : undefined),
            startedAt: (typeof p.startedAt === "string" || p.startedAt === null) ? p.startedAt : null,
            evaluatedAt: (typeof p.evaluatedAt === "string" || p.evaluatedAt === null) ? p.evaluatedAt : null,
            released: typeof p.released === "boolean" ? p.released : undefined,
          } as Performance;
        });
        setCategories(cats as Category[]);
        setPerformances(perfs as Performance[]);
        // Build judge email map from either judgeEmail or judge.email
        const judgeMap: Record<string, string> = {};
        cats.forEach((c: Category) => {
          if (c && c.id) {
            const email = c.judgeEmail || (c.judge && c.judge.email);
            if (email) judgeMap[c.id] = String(email);
          }
        });
        setJudgeEmailByCategory(judgeMap);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Failed to load event";
        setError(msg);
      } finally {
        setLoading(false);
        setCatsLoading(false);
        setPerfsLoading(false);
      }
    }
    if (eventId) loadAll();
    return () => { cancelled = true; };
  }, [eventId]);

  // Edit event submit (update)
  const onSubmitEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const t = title.trim();
    if (!t) { setError("Enter event title"); return; }
    if (!dateInput) { setError("Select event date and time"); return; }
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) { setError("Invalid date/time"); return; }

    setSubmitting(true);
    try {
      await updateEvent(eventId, { title: t, date: d.toISOString(), public: isPublic });
      setSuccess("Event updated.");
      toast.success("Event updated successfully");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "An error occurred while updating the event";
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const onCancelPerformanceEdit = () => {
    setPerfEditingId(null);
    setPerfName("");
    setPerfPassword("");
    setPerfVideoUrl("");
    setPerfVideoStart("");
  };

  // Category actions
  const onEditCategory = (c: Category) => {
    setEditingId(c.id);
    setCatName(c.name || "");
    setCatColor(c.color || "#2563eb");
    setCatWeightPct(String(Math.round((c.weight || 0) * 100)));
    setCatJudgeEmail(judgeEmailByCategory[c.id] ?? (c as Category).judgeEmail ?? "");
  };

  const onDeleteCategory = async (id: string, name: string) => {
    const ok = window.confirm(`Delete category “${name}”?`);
    if (!ok) return;
    try {
      await deleteCategory(eventId, id);
      setCategories(prev => prev.filter(x => x.id !== id));
      toast.success("Category deleted");
    } catch (e) {
      const msg = (e as Error).message || "Failed to delete category";
      toast.error(msg);
    }
  };

  const onCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCatError(null);
    setCatSubmitting(true);
    try {
      const name = catName.trim();
      if (!name) throw new Error("Enter category name");
      const pct = Number(catWeightPct);
      if (Number.isNaN(pct) || pct < 0 || pct > 100) throw new Error("Weight must be 0–100");
      const normalized = pct / 100;
      const email = catJudgeEmail.trim();
      if (!email) throw new Error("Judge email is required");
      const res = await upsertCategory(eventId, {
        categoryId: editingId || undefined,
        name,
        color: catColor,
        weight: normalized,
        judgeEmail: email,
      });
      setCategories(prev => {
        const idx = prev.findIndex(x => x.id === res.id);
        if (idx >= 0) { const copy = [...prev]; copy[idx] = res; return copy; }
        return [res, ...prev];
      });
      setEditingId(null);
      setCatName("");
      setCatColor("#2563eb");
      setCatWeightPct("20");
      setCatJudgeEmail("");
    } catch (e) {
      const msg = (e as Error).message || "Failed to save category";
      setCatError(msg);
      toast.error(msg);
    } finally {
      setCatSubmitting(false);
    }
  };

  const onCancelCategoryEdit = () => {
    setEditingId(null);
    setCatName("");
    setCatColor("#2563eb");
    setCatWeightPct("20");
    setCatJudgeEmail("");
  };

  // Performances actions
  const onEditPerformance = (p: Performance) => {
    setPerfEditingId(p.id);
    setPerfName(p.name || "");
    setPerfVideoUrl(p.videoUrl || "");
    setPerfVideoStart(typeof p.videoStartTs === "number" && !Number.isNaN(p.videoStartTs) ? String(p.videoStartTs) : "");
    setPerfPassword("");
  };

  const onDeletePerformance = async (id: string, name: string) => {
    const ok = window.confirm(`Delete performance “${name}”?`);
    if (!ok) return;
    try {
      await deletePerf(eventId, id);
      setPerformances(prev => prev.filter(x => x.id !== id));
      toast.success("Performance deleted");
    } catch (e) {
      const msg = (e as Error).message || "Failed to delete performance";
      toast.error(msg);
    }
  };

  const onPerformanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPerfError(null);
    setPerfSubmitting(true);
    try {
      const name = perfName.trim();
      if (!name) throw new Error("Enter performance name");
      const start = perfVideoStart.trim() === "" ? null : Number(perfVideoStart);
      if (start !== null && (Number.isNaN(start) || start < 0)) throw new Error("Start must be a non-negative number");

      if (perfEditingId) {
        const updated = await updatePerf(eventId, perfEditingId, {
          name,
          videoUrl: perfVideoUrl ? perfVideoUrl.trim() : null,
          videoStartTs: start,
        });
        setPerformances(prev => prev.map(x => (x.id === updated.id ? updated : x)));
      } else {
        if (!perfPassword.trim()) throw new Error("Enter group password to create");
        const created = await addPerformance(eventId, {
          name,
          groupPasswordPlain: perfPassword.trim(),
          videoUrl: perfVideoUrl ? perfVideoUrl.trim() : null,
          videoStartTs: start,
        });
        setPerformances(prev => [created, ...prev]);
      }

      setPerfEditingId(null);
      setPerfName("");
      setPerfPassword("");
      setPerfVideoUrl("");
      setPerfVideoStart("");
    } catch (e) {
      const msg = (e as Error).message || "Failed to save performance";
      setPerfError(msg);
      toast.error(msg);
    } finally {
      setPerfSubmitting(false);
    }
  };

  // Finish (navigate back to host) with guards
  const hasCategory = categories.length > 0;
  const hasPerformance = performances.length > 0;

  const onFinish = () => {
    // at least one performance
    if (!hasPerformance) { toast.error("Add at least one performance."); return; }
    // categories total weight must be 100%
    const total = categories.reduce((acc, c) => acc + (typeof c.weight === "number" ? c.weight : 0), 0);
    const pct = Math.round(total * 100);
    if (pct !== 100) { toast.error("The total categories weight must be exactly 100%."); return; }
    router.push(`/event/${encodeURIComponent(eventId)}/host`);
  };

  return (
    <EventSetupView
      mode="edit"
      loading={loading}
      eventId={eventId}
      title={title}
      dateInput={dateInput}
      isPublic={isPublic}
      submitting={submitting}
      error={error}
      success={success}
      onChangeTitle={setTitle}
      onChangeDate={setDateInput}
      onTogglePublic={setIsPublic}
      onCreateEventSubmit={onSubmitEvent}
      canFinish={Boolean(eventId && hasCategory && hasPerformance)}
      finishDisabledReason={(!hasCategory || !hasPerformance) ? [
        hasCategory ? null : "Add at least one category",
        hasPerformance ? null : "Add at least one performance",
      ].filter(Boolean).join(" • ") : null}
      onFinish={onFinish}

      catsLoading={catsLoading}
      categories={categories}
      judgeEmailByCategory={judgeEmailByCategory}
      catError={catError}
      catSubmitting={catSubmitting}
      editingId={editingId}
      catName={catName}
      catColor={catColor}
      catWeightPct={catWeightPct}
      catJudgeEmail={catJudgeEmail}
      onEditCategory={onEditCategory}
      onDeleteCategory={onDeleteCategory}
      onCategorySubmit={onCategorySubmit}
      onCatName={setCatName}
      onCatColor={setCatColor}
      onCatWeight={setCatWeightPct}
      onCatJudgeEmail={setCatJudgeEmail}
      onCancelCategoryEdit={onCancelCategoryEdit}

      perfsLoading={perfsLoading}
      performances={performances}
      perfError={perfError}
      perfSubmitting={perfSubmitting}
      perfEditingId={perfEditingId}
      perfName={perfName}
      perfPassword={perfPassword}
      perfVideoUrl={perfVideoUrl}
      perfVideoStart={perfVideoStart}
      onEditPerformance={onEditPerformance}
      onDeletePerformance={onDeletePerformance}
      onPerformanceSubmit={onPerformanceSubmit}
      onPerfName={setPerfName}
      onPerfPassword={setPerfPassword}
      onPerfVideoUrl={setPerfVideoUrl}
      onPerfVideoStart={setPerfVideoStart}
      onCancelPerformanceEdit={onCancelPerformanceEdit}
    />
  );
}
