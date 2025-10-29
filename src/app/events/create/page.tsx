"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import {
  createEvent,
  listCategories,
  upsertCategory,
  deleteCategory,
  type Category,
  listPerformances,
  addPerformance,
  updatePerformance,
  deletePerformance,
  type Performance,
  getEvent,
  listBlocks,
  createBlock,
  updateBlock,
  deleteBlock,
  updateEvent,
  type Block,
} from "@/api/events.request";
import { useToast } from "@/components/toast/ToastProvider";
import EventSetupView from "@/components/views/EventSetupView/EventSetupView";
import { DEFAULT_COLOR } from "@/lib/colorPalette";
import { comparePerformancesByScheduledAt, formatScheduledHHMM } from "@/lib/scheduledAt";

// Stage 0: Skeleton page for creating an event
// - No Chakra UI, SCSS modules only
// - Minimal auth guard (redirect to /login if unauthenticated)
// - Three sections: Event Info, Categories, Performances
// - Categories and Performances are disabled until event is created (no logic yet)

export default function CreateEventPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const toast = useToast();

  // Placeholder state: when an event is created, we'll store its ID here
  // For Stage 0 it's always null to keep Categories/Performances disabled
  const [eventId, setEventId] = useState<string | null>(null);

  // Local form state (Stage 1)
  const [title, setTitle] = useState("");
  const [dateInput, setDateInput] = useState(""); // HTML datetime-local value
  const [isPublic, setIsPublic] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Categories state (Stage 2)
  const [categories, setCategories] = useState<Category[]>([]);
  const [catsLoading, setCatsLoading] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [catName, setCatName] = useState("");
  const [catColor, setCatColor] = useState(DEFAULT_COLOR);
  const [catWeightPct, setCatWeightPct] = useState<string>("20"); // show percent in UI
  const [catJudgeEmail, setCatJudgeEmail] = useState<string>("");
  const [catBlockId, setCatBlockId] = useState<string>("");
  const [catSubmitting, setCatSubmitting] = useState(false);
  const [judgeEmailByCategory, setJudgeEmailByCategory] = useState<Record<string, string>>({});

  // Blocks (become available after event is created)
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [blocksLoading, setBlocksLoading] = useState(false);
  const [blocksError, setBlocksError] = useState<string | null>(null);

  // Blocks form state (enabled after event is created)
  const [blockEditingId, setBlockEditingId] = useState<string | null>(null);
  const [blockName, setBlockName] = useState<string>("");
  const [blockKey, setBlockKey] = useState<string>("");
  const [blockColor, setBlockColor] = useState<string>("");
  const [blockOrder, setBlockOrder] = useState<string>("");
  const [tieBreakBlockId, setTieBreakBlockId] = useState<string | null>(null);

  // Load categories when eventId becomes available
  useEffect(() => {
    if (!eventId) return;
    setCatsLoading(true);
    listCategories(eventId)
      .then((list) => setCategories(list))
      .catch((e) => setCatError((e as Error).message || "Failed to load categories"))
      .finally(() => setCatsLoading(false));
  }, [eventId]);

  // Load judge emails from event details if available (Stage 4)
  useEffect(() => {
    if (!eventId) return;
    getEvent(eventId)
      .then((ev) => {
        const map: Record<string, string> = {};
        ev.categories?.forEach((c) => {
          if (c.id && c.judgeEmail) map[c.id] = c.judgeEmail;
        });
        setJudgeEmailByCategory(map);
        // Initialize tie-break from event settings if available
        try {
          const tb = (ev as unknown as { settings?: { tieBreakBlockId?: string | null } }).settings?.tieBreakBlockId ?? null;
          setTieBreakBlockId(tb);
        } catch {}
      })
      .catch(() => {
        // No-op; optional enrichment
      });
  }, [eventId]);

  // Load blocks for the event (used by categories form)
  useEffect(() => {
    if (!eventId) return;
    setBlocksLoading(true);
    setBlocksError(null);
    listBlocks(eventId)
      .then((list) => {
        const arr = (list || []).slice().sort((a, b) => (a.order - b.order));
        setBlocks(arr);
      })
      .catch((e) => setBlocksError((e as Error).message || "Failed to load blocks"))
      .finally(() => setBlocksLoading(false));
  }, [eventId]);

  // --- Blocks handlers ---
  const onEditBlock = (id: string) => {
    const b = blocks.find((x) => x.id === id);
    if (!b) return;
    setBlockEditingId(id);
    setBlockName(b.name || "");
    setBlockKey(b.key || "");
    setBlockOrder(String(typeof b.order === "number" ? b.order : ""));
    setBlockColor(b.color || "");
  };

  const onDeleteBlockHandler = async (id: string) => {
    if (!eventId) return;
    const ok = window.confirm("Delete block?");
    if (!ok) return;
    try {
      await deleteBlock(eventId, id);
      setBlocks((prev) => prev.filter((x) => x.id !== id));
      if (blockEditingId === id) {
        setBlockEditingId(null);
        setBlockName("");
        setBlockKey("");
        setBlockOrder("");
        setBlockColor("");
      }
      toast.success("Block deleted");
    } catch (e) {
      const msg = (e as Error).message || "Failed to delete block";
      toast.error(msg);
    }
  };

  const onSubmitBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId) return;
    const name = blockName.trim();
    const key = (() => {
      const s = name.toLowerCase().trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .replace(/-{2,}/g, "-");
      return s || "block";
    })();
    const ord = blockOrder.trim() === "" ? undefined : Number(blockOrder);
    const color = blockColor.trim();
    if (!name) return toast.error("Enter block name");
    if (!color) return toast.error("Select block color");
    if (typeof ord === "number" && (Number.isNaN(ord) || ord < 0)) return toast.error("Order must be a non-negative number");
    try {
      if (blockEditingId) {
        const updated = await updateBlock(eventId, {
          blockId: blockEditingId,
          name,
          key,
          order: typeof ord === "number" ? ord : undefined,
          color,
        });
        setBlocks((prev) => {
          const next = prev.map((x) => (x.id === updated.id ? updated : x));
          return next.slice().sort((a, b) => (a.order - b.order));
        });
        toast.success("Block updated");
      } else {
        const created = await createBlock(eventId, {
          name,
          key,
          order: typeof ord === "number" ? ord : undefined,
          color,
        });
        setBlocks((prev) => {
          const next = [created, ...prev];
          return next.slice().sort((a, b) => (a.order - b.order));
        });
        toast.success("Block added");
      }
      // reset form
      setBlockEditingId(null);
      setBlockName("");
      setBlockKey("");
      setBlockOrder("");
      setBlockColor("");
    } catch (e) {
      const msg = (e as Error).message || "Failed to save block";
      toast.error(msg);
    }
  };

  const onTieBreakChange = async (blockId: string | null) => {
    setTieBreakBlockId(blockId);
    if (!eventId) return;
    try {
      await updateEvent(eventId, { settings: { tieBreakBlockId: blockId } });
      toast.success("Tie-break updated");
    } catch (e) {
      toast.error((e as Error).message || "Failed to update tie-break");
    }
  };

  // Performances state (Stage 3)
  const [performances, setPerformances] = useState<Performance[]>([]);
  const [perfsLoading, setPerfsLoading] = useState(false);
  const [perfError, setPerfError] = useState<string | null>(null);
  const [perfSubmitting, setPerfSubmitting] = useState(false);
  const [perfEditingId, setPerfEditingId] = useState<string | null>(null);
  const [perfName, setPerfName] = useState("");
  const [perfPassword, setPerfPassword] = useState("");
  const [perfVideoUrl, setPerfVideoUrl] = useState("");
  const [perfVideoStart, setPerfVideoStart] = useState<string>("");
  const [perfScheduledAt, setPerfScheduledAt] = useState<string>("");
  const [perfClassification, setPerfClassification] = useState<string>("");
  const [perfLocation, setPerfLocation] = useState<string>("");

  useEffect(() => {
    if (!eventId) return;
    setPerfsLoading(true);
    listPerformances(eventId)
      .then((list) => {
        const sorted = (list || []).slice().sort(comparePerformancesByScheduledAt);
        setPerformances(sorted);
      })
      .catch((e) => setPerfError((e as Error).message || "Failed to load performances"))
      .finally(() => setPerfsLoading(false));
  }, [eventId]);

  useEffect(() => {
    if (!loading && !user) {
      // router.replace("/login");
    }
  }, [user, loading, router]);

  const onCreateEventSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const t = title.trim();
    if (!t) {
      setError("Enter event title");
      return;
    }
    if (!dateInput) {
      setError("Select event date and time");
      return;
    }
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) {
      setError("Invalid date/time");
      return;
    }
    setSubmitting(true);
    try {
      const payload = { title: t, date: d.toISOString(), public: isPublic };
      const res = await createEvent(payload);
      setEventId(res.eventId);
      setSuccess("Event created. You can now manage categories and performances.");
      toast.success("Event created successfully");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "An error occurred while creating the event";
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const onEditCategory = (c: Category) => {
    setEditingId(c.id);
    setCatName(c.name || "");
    setCatColor(c.color || DEFAULT_COLOR);
    setCatWeightPct(String(Math.round((c.weight || 0) * 100)));
    // Prefill judge email from local map (preferred) or category payload fallback
    setCatJudgeEmail(judgeEmailByCategory[c.id] ?? (c as unknown as { judgeEmail?: string | null })?.judgeEmail ?? "");
    setCatBlockId((c as unknown as { blockId?: string | null })?.blockId || "");
  };

  const onDeleteCategory = async (id: string, name: string) => {
    if (!eventId) return;
    const ok = window.confirm(`Delete category “${name}”?`);
    if (!ok) return;
    try {
      await deleteCategory(eventId, id);
      setCategories((prev) => prev.filter((x) => x.id !== id));
      toast.success("Category deleted");
    } catch (e) {
      const msg = (e as Error).message || "Failed to delete category";
      toast.error(msg);
    }
  };

  const onCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId) return;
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
      if (!catBlockId) throw new Error("Select block for category");
      const res = await upsertCategory(eventId, {
        categoryId: editingId || undefined,
        name,
        color: catColor,
        weight: normalized,
        judgeEmail: email,
        blockId: catBlockId,
      });
      setCategories((prev) => {
        const idx = prev.findIndex((x) => x.id === res.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = res;
          return copy;
        }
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

  const onEditPerformance = (p: Performance) => {
    setPerfEditingId(p.id);
    setPerfName(p.name || "");
    setPerfVideoUrl(p.videoUrl || "");
    setPerfVideoStart(typeof p.videoStartTs === "number" && !Number.isNaN(p.videoStartTs) ? String(p.videoStartTs) : "");
    setPerfPassword("");
    // Map existing scheduledAt to HH:MM for <input type="time">
    setPerfScheduledAt(formatScheduledHHMM((p as any).scheduledAt) || "");
    setPerfClassification(p.classification || "");
    setPerfLocation(p.location || "");
  };

  const onDeletePerformance = async (id: string, name: string) => {
    if (!eventId) return;
    const ok = window.confirm(`Delete performance “${name}”?`);
    if (!ok) return;
    try {
      await deletePerformance(eventId, id);
      setPerformances((prev) => prev.filter((x) => x.id !== id));
      toast.success("Performance deleted");
    } catch (e) {
      const msg = (e as Error).message || "Failed to delete performance";
      toast.error(msg);
    }
  };

  const onPerformanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId) return;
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
        const updated = await updatePerformance(eventId, perfEditingId, {
          name,
          videoUrl: perfVideoUrl ? perfVideoUrl.trim() : null,
          videoStartTs: start,
          // Send HH:MM only
          scheduledAt: sched,
          classification: perfClassification.trim() ? perfClassification.trim() : null,
          location: perfLocation.trim() ? perfLocation.trim() : null,
        });
        // Refetch to normalize shapes and resort
        const list = await listPerformances(eventId);
        setPerformances((list || []).slice().sort(comparePerformancesByScheduledAt));
      } else {
        if (!perfPassword.trim()) throw new Error("Enter group password to create");
        const created = await addPerformance(eventId, {
          name,
          groupPasswordPlain: perfPassword.trim(),
          videoUrl: perfVideoUrl ? perfVideoUrl.trim() : null,
          videoStartTs: start,
          // Send HH:MM only
          scheduledAt: sched,
          classification: perfClassification.trim() ? perfClassification.trim() : null,
          location: perfLocation.trim() ? perfLocation.trim() : null,
        });
        // Refetch to normalize
        const list = await listPerformances(eventId);
        setPerformances((list || []).slice().sort(comparePerformancesByScheduledAt));
      }

      setPerfEditingId(null);
      setPerfName("");
      setPerfPassword("");
      setPerfVideoUrl("");
      setPerfVideoStart("");
      setPerfScheduledAt("");
      setPerfClassification("");
      setPerfLocation("");
    } catch (e) {
      const msg = (e as Error).message || "Failed to save performance";
      setPerfError(msg);
      toast.error(msg);
    } finally {
      setPerfSubmitting(false);
    }
  };

  const onCancelPerformanceEdit = () => {
    setPerfEditingId(null);
    setPerfName("");
    setPerfPassword("");
    setPerfVideoUrl("");
    setPerfVideoStart("");
    setPerfScheduledAt("");
    setPerfClassification("");
    setPerfLocation("");
  };

  // Finish button validation
  const hasTitle = title.trim().length > 0;
  const hasValidDate = (() => {
    if (!dateInput) return false;
    const d = new Date(dateInput);
    return !Number.isNaN(d.getTime());
  })();
  const hasCategory = categories.length > 0;
  const hasPerformance = performances.length > 0;
  const canFinish = Boolean(eventId && hasTitle && hasValidDate && hasCategory && hasPerformance);
  const finishDisabledReason = canFinish
    ? null
    : [
        hasTitle ? null : "Title is required",
        hasValidDate ? null : "Date/time is required",
        hasCategory ? null : "Add at least one category",
        hasPerformance ? null : "Add at least one performance",
      ]
        .filter(Boolean)
        .join(" • ");

  const onFinish = () => {
    if (!eventId) return;
    // Ensure at least one performance is added
    if (!performances.length) {
      toast.error("Add at least one performance.");
      return;
    }
    // Validate total categories weight equals 100%
    const total = categories.reduce((acc, c) => acc + (typeof c.weight === "number" ? c.weight : 0), 0);
    const pct = Math.round(total * 100);
    if (pct !== 100) {
      toast.error("The total categories weight must be exactly 100%.");
      return;
    }
    router.push(`/event/${encodeURIComponent(eventId)}/host`);
  };

  return (
    <EventSetupView
      mode="create"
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
      onCreateEventSubmit={onCreateEventSubmit}
      canFinish={canFinish}
      finishDisabledReason={finishDisabledReason}
      onFinish={onFinish}
      catsLoading={catsLoading}
      categories={categories}
      judgeEmailByCategory={judgeEmailByCategory}
      blocks={blocks}
      blocksLoading={blocksLoading}
      blocksError={blocksError}
      blockEditingId={blockEditingId}
      blockName={blockName}
      blockKey={blockKey}
      blockColor={blockColor}
      blockOrder={blockOrder}
      onBlockName={setBlockName}
      onBlockKey={setBlockKey}
      onBlockColor={setBlockColor}
      onBlockOrder={setBlockOrder}
      onEditBlock={onEditBlock}
      onDeleteBlock={onDeleteBlockHandler}
      onSubmitBlock={onSubmitBlock}
      tieBreakBlockId={tieBreakBlockId}
      onTieBreakChange={onTieBreakChange}
      catBlockId={catBlockId}
      onCatBlockId={setCatBlockId}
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
    />
  );
}