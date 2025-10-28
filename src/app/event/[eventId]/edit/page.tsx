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
  type Block,
  listBlocks,
  createBlock,
  updateBlock,
  deleteBlock,
} from "@/api/events.request";
import { DEFAULT_COLOR } from "@/lib/colorPalette";
import { comparePerformancesByScheduledAt, formatScheduledHHMM } from "@/lib/scheduledAt";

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
  const [catColor, setCatColor] = useState(DEFAULT_COLOR);
  const [catWeightPct, setCatWeightPct] = useState<string>("20");
  const [catJudgeEmail, setCatJudgeEmail] = useState<string>("");
  const [catBlockId, setCatBlockId] = useState<string>("");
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
  const [perfClassification, setPerfClassification] = useState<string>("");
  const [perfLocation, setPerfLocation] = useState<string>("");
  const [perfScheduledAt, setPerfScheduledAt] = useState<string>("");

  // Blocks manager
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [blocksLoading, setBlocksLoading] = useState(false);
  const [blocksError, setBlocksError] = useState<string | null>(null);
  const [blockEditingId, setBlockEditingId] = useState<string | null>(null);
  const [blockName, setBlockName] = useState<string>("");
  const [blockKey, setBlockKey] = useState<string>("");
  const [blockColor, setBlockColor] = useState<string>("");
  const [blockOrder, setBlockOrder] = useState<string>("");
  const [tieBreakBlockId, setTieBreakBlockId] = useState<string | null>(null);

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
          color: String(c.color ?? DEFAULT_COLOR),
          weight: typeof c.weight === "number" ? c.weight : 0,
          judgeId: typeof c.judgeId === "string" ? c.judgeId : (c.judgeId ?? null),
          judgeEmail: typeof c.judgeEmail === "string" ? c.judgeEmail : (c.judge && c.judge.email ? String(c.judge.email) : null),
          blockId: c.blockId ?? null,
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
            scheduledAt: (typeof (p as any).scheduledAt === "string" || (p as any).scheduledAt === null) ? (p as any).scheduledAt as string | null : null,
            startedAt: (typeof p.startedAt === "string" || p.startedAt === null) ? p.startedAt : null,
            evaluatedAt: (typeof p.evaluatedAt === "string" || p.evaluatedAt === null) ? p.evaluatedAt : null,
            released: typeof p.released === "boolean" ? p.released : undefined,
            classification: p.classification ?? null,
            location: p.location ?? null,
          } as Performance;
        });
        setCategories(cats as Category[]);
        setPerformances((perfs as Performance[]).slice().sort(comparePerformancesByScheduledAt));
        // Build judge email map from either judgeEmail or judge.email
        const judgeMap: Record<string, string> = {};
        cats.forEach((c: Category) => {
          if (c && c.id) {
            const email = c.judgeEmail || (c.judge && c.judge.email);
            if (email) judgeMap[c.id] = String(email);
          }
        });
        setJudgeEmailByCategory(judgeMap);
        // Load blocks list
        setBlocksLoading(true); setBlocksError(null);
        try {
          const bl = await listBlocks(eventId);
          if (!cancelled) setBlocks((bl || []).slice().sort((a, b) => (a.order - b.order)));
        } catch (e) {
          if (!cancelled) setBlocksError((e as Error)?.message || "Failed to load blocks");
        } finally {
          if (!cancelled) setBlocksLoading(false);
        }
        // Read tie-break from event settings if available
        const settings = (ev as unknown as { settings?: { tieBreakBlockId?: string | null } }).settings;
        setTieBreakBlockId(settings?.tieBreakBlockId ?? null);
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
    setPerfClassification("");
    setPerfLocation("");
  };

  // Category actions
  const onEditCategory = (c: Category) => {
    setEditingId(c.id);
    setCatName(c.name || "");
    setCatColor(c.color || DEFAULT_COLOR);
    setCatWeightPct(String(Math.round((c.weight || 0) * 100)));
    setCatJudgeEmail(judgeEmailByCategory[c.id] ?? (c as Category).judgeEmail ?? "");
    setCatBlockId(c.blockId ? String(c.blockId) : "");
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
      if (!catBlockId) throw new Error("Select a block for the category");
      const res = await upsertCategory(eventId, {
        categoryId: editingId || undefined,
        name,
        color: catColor,
        weight: normalized,
        judgeEmail: email,
        blockId: catBlockId,
      });
      setCategories(prev => {
        const idx = prev.findIndex(x => x.id === res.id);
        if (idx >= 0) { const copy = [...prev]; copy[idx] = res; return copy; }
        return [res, ...prev];
      });
      setEditingId(null);
      setCatName("");
      setCatColor(DEFAULT_COLOR);
      setCatWeightPct("20");
      setCatJudgeEmail("");
      setCatBlockId("");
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
    setCatColor(DEFAULT_COLOR);
    setCatWeightPct("20");
    setCatJudgeEmail("");
    setCatBlockId("");
  };

  // Performances actions
  const onEditPerformance = (p: Performance) => {
    setPerfEditingId(p.id);
    setPerfName(p.name || "");
    setPerfVideoUrl(p.videoUrl || "");
    setPerfVideoStart(typeof p.videoStartTs === "number" && !Number.isNaN(p.videoStartTs) ? String(p.videoStartTs) : "");
    setPerfPassword("");
    setPerfClassification((p.classification ?? "") as string);
    setPerfLocation((p.location ?? "") as string);
    setPerfScheduledAt(formatScheduledHHMM((p as any).scheduledAt) || "");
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

      // Validate required scheduled time HH:MM
      const sched = perfScheduledAt.trim();
      if (!/^\d{1,2}:\d{2}$/.test(sched)) throw new Error("Вкажіть час у форматі ГГ:ХХ");

      if (perfEditingId) {
        const updated = await updatePerf(eventId, perfEditingId, {
          name,
          videoUrl: perfVideoUrl ? perfVideoUrl.trim() : null,
          videoStartTs: start,
          classification: (perfClassification.trim() === "" ? null : perfClassification.trim()),
          location: (perfLocation.trim() === "" ? null : perfLocation.trim()),
          // Send HH:MM only
          scheduledAt: sched,
        });
        setPerformances(prev => prev.map(x => (x.id === updated.id ? updated : x)).slice().sort(comparePerformancesByScheduledAt));
      } else {
        if (!perfPassword.trim()) throw new Error("Enter group password to create");
        const created = await addPerformance(eventId, {
          name,
          groupPasswordPlain: perfPassword.trim(),
          videoUrl: perfVideoUrl ? perfVideoUrl.trim() : null,
          videoStartTs: start,
          classification: (perfClassification.trim() === "" ? null : perfClassification.trim()),
          location: (perfLocation.trim() === "" ? null : perfLocation.trim()),
          // Send HH:MM only
          scheduledAt: sched,
        });
        setPerformances(prev => [created, ...prev].slice().sort(comparePerformancesByScheduledAt));
      }

      setPerfEditingId(null);
      setPerfName("");
      setPerfPassword("");
      setPerfVideoUrl("");
      setPerfVideoStart("");
      setPerfClassification("");
      setPerfLocation("");
      setPerfScheduledAt("");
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

  // Note: blocks are loaded in initial loadAll(); tie-break is set from event settings there as well.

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
      blocks={blocks}
      blocksLoading={blocksLoading}
      blocksError={blocksError}
      catError={catError}
      catSubmitting={catSubmitting}
      editingId={editingId}
      catName={catName}
      catColor={catColor}
      catWeightPct={catWeightPct}
      catJudgeEmail={catJudgeEmail}
      catBlockId={catBlockId}
      onEditCategory={onEditCategory}
      onDeleteCategory={onDeleteCategory}
      onCategorySubmit={onCategorySubmit}
      onCatName={setCatName}
      onCatColor={setCatColor}
      onCatWeight={setCatWeightPct}
      onCatJudgeEmail={setCatJudgeEmail}
      onCatBlockId={setCatBlockId}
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
      perfScheduledAt={perfScheduledAt}
      perfClassification={perfClassification}
      perfLocation={perfLocation}
      onEditPerformance={onEditPerformance}
      onDeletePerformance={onDeletePerformance}
      onPerformanceSubmit={onPerformanceSubmit}
      onPerfName={setPerfName}
      onPerfPassword={setPerfPassword}
      onPerfVideoUrl={setPerfVideoUrl}
      onPerfVideoStart={setPerfVideoStart}
      onPerfScheduledAt={setPerfScheduledAt}
      onPerfClassification={setPerfClassification}
      onPerfLocation={setPerfLocation}
      onCancelPerformanceEdit={onCancelPerformanceEdit}

      // Blocks manager handlers
      blockEditingId={blockEditingId}
      blockName={blockName}
      blockKey={blockKey}
      blockColor={blockColor}
      blockOrder={blockOrder}
      onBlockName={setBlockName}
      onBlockKey={setBlockKey}
      onBlockColor={setBlockColor}
      onBlockOrder={setBlockOrder}
      onEditBlock={(id) => {
        setBlockEditingId(id);
        const b = blocks.find(x => x.id === id);
        if (!b) return;
        setBlockName(b.name || "");
        setBlockKey(b.key || "");
        setBlockColor((b.color || "") as string);
        setBlockOrder(String(b.order ?? ""));
      }}
      onDeleteBlock={async (id) => {
        try {
          await deleteBlock(eventId, id);
          setBlocks(prev => prev.filter(x => x.id !== id));
        } catch (e) {
          toast.error((e as Error)?.message || 'Failed to delete block');
        }
      }}
      onSubmitBlock={async (e) => {
        e.preventDefault();
        try {
          if (!blockName.trim()) throw new Error('Enter block name');
          const generatedKey = (() => {
            const s = blockName.toLowerCase().trim()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '')
              .replace(/-{2,}/g, '-');
            return s || 'block';
          })();
          const ord = blockOrder.trim() === '' ? undefined : Number(blockOrder);
          if (!blockColor || !blockColor.trim()) throw new Error('Select block color');
          if (typeof ord !== 'undefined' && (!Number.isFinite(ord) || ord < 0)) throw new Error('Order must be a non-negative number');
          if (blockEditingId) {
            const b = await updateBlock(eventId, { blockId: blockEditingId, name: blockName.trim(), key: generatedKey, order: ord, color: blockColor.trim() });
            setBlocks(prev => prev.map(x => x.id === b.id ? b : x));
          } else {
            const b = await createBlock(eventId, { name: blockName.trim(), key: generatedKey, order: ord, color: blockColor.trim() });
            setBlocks(prev => [...prev, b].sort((a, c) => (a.order - c.order)));
          }
          setBlockEditingId(null);
          setBlockName(''); setBlockKey(''); setBlockColor(''); setBlockOrder('');
        } catch (e2) {
          toast.error((e2 as Error)?.message || 'Failed to save block');
        }
      }}
      tieBreakBlockId={tieBreakBlockId}
      onTieBreakChange={async (id) => {
        try {
          setTieBreakBlockId(id);
          await updateEvent(eventId, { settings: { tieBreakBlockId: id } });
          toast.success('Tie-break updated');
        } catch (e) {
          toast.error((e as Error)?.message || 'Failed to update tie-break');
        }
      }}
    />
  );
}