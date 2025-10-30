import * as React from "react";
import {useRef, useState} from "react";
// Reuse page styles to keep consistent look-and-feel
import styles from "@/app/events/create/page.module.scss";
import type {Category, Performance} from "@/api/events.request";
import {getVideoUploadUrl} from "@/api/events.request";
import Skeleton from "@/components/ui/Skeleton/Skeleton";
import Button from "@/components/ui/Button";
import {resetPerformancePassword} from "@/api/events.request";
import Loader from "@/components/widgets/Loader/Loader";
import Select from "@/components/ui/Select/Select";
import ColorPalettePicker from "@/components/ui/ColorPalettePicker/ColorPalettePicker";
import ColorDot from "@/components/ui/ColorDot/ColorDot";
import classNames from "classnames";
import {useToast} from "@/components/toast/ToastProvider";

export type EventSetupViewProps = {
  // mode
  mode?: "create" | "edit";
  // global
  loading: boolean;
  eventId: string | null;

  // event form state
  title: string;
  dateInput: string;
  isPublic: boolean;
  submitting: boolean;
  error: string | null;
  success: string | null;
  onChangeTitle: (v: string) => void;
  onChangeDate: (v: string) => void;
  onTogglePublic: (v: boolean) => void;
  onCreateEventSubmit: (e: React.FormEvent) => void;
  // finish action
  canFinish: boolean;
  finishDisabledReason?: string | null;
  onFinish: () => void;

  // categories
  catsLoading: boolean;
  categories: Category[];
  judgeEmailByCategory: Record<string, string>;
  // Blocks meta
  blocks: Array<{ id: string; name: string; key: string; order: number; color?: string | null }>;
  blocksLoading?: boolean;
  blocksError?: string | null;
  // Block form state (create/update)
  blockEditingId?: string | null;
  blockName?: string;
  blockKey?: string;
  blockColor?: string;
  blockOrder?: string;
  onBlockName?: (v: string) => void;
  onBlockKey?: (v: string) => void;
  onBlockColor?: (v: string) => void;
  onBlockOrder?: (v: string) => void;
  onEditBlock?: (id: string) => void;
  onDeleteBlock?: (id: string) => void;
  onSubmitBlock?: (e: React.FormEvent) => void;
  // Tie-break
  tieBreakBlockId?: string | null;
  onTieBreakChange?: (blockId: string | null) => void;
  catError: string | null;
  catSubmitting: boolean;
  editingId: string | null;
  catName: string;
  catColor: string;
  catWeightPct: string;
  catJudgeEmail: string;
  catBlockId?: string; // selected blockId
  onEditCategory: (c: Category) => void;
  onDeleteCategory: (id: string, name: string) => void;
  onCategorySubmit: (e: React.FormEvent) => void;
  onCatName: (v: string) => void;
  onCatColor: (v: string) => void;
  onCatWeight: (v: string) => void;
  onCatJudgeEmail: (v: string) => void;
  onCatBlockId?: (v: string) => void;
  onCancelCategoryEdit: () => void;

  // performances
  perfsLoading: boolean;
  performances: Performance[];
  perfError: string | null;
  perfSubmitting: boolean;
  perfEditingId: string | null;
  perfName: string;
  perfPassword: string;
  perfVideoUrl: string;
  perfVideoStart: string;
  // ISO string for datetime-local input
  perfScheduledAt?: string;
  perfClassification?: string;
  perfLocation?: string;
  onEditPerformance: (p: Performance) => void;
  onDeletePerformance: (id: string, name: string) => void;
  onPerformanceSubmit: (e: React.FormEvent) => void;
  onPerfName: (v: string) => void;
  onPerfPassword: (v: string) => void;
  onPerfVideoUrl: (v: string) => void;
  onPerfVideoStart: (v: string) => void;
  onPerfScheduledAt?: (v: string) => void;
  onPerfClassification?: (v: string) => void;
  onPerfLocation?: (v: string) => void;
  onCancelPerformanceEdit: () => void;
};

export default function EventSetupView(props: EventSetupViewProps) {
  const mode = props.mode ?? "create";
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [resetPwdInput, setResetPwdInput] = useState("");
  const [resetPwdLoading, setResetPwdLoading] = useState(false);
  // Floating CTA visibility to simulate a single button: fixed CTA shows until
  // we approach the in-block CTA area, then hides.
  const finishCtaRef = useRef<HTMLDivElement | null>(null);
  const [showFloatCta, setShowFloatCta] = useState(false);

  // Compute based on sticky CTA position relative to viewport (with 16px bottom margin)
  React.useLayoutEffect(() => {
    const handler = () => {
      const el = finishCtaRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const meetingLine = window.innerHeight - 16; // where floating sits
      // Show floating while the static CTA bottom is still below the meeting line
      // Add small epsilon to avoid flicker near the boundary.
      const epsilon = 2;
      const doc = document.documentElement;
      const atBottom = (window.scrollY + window.innerHeight) >= (doc.scrollHeight - 1);
      const shouldFloat = !atBottom && (rect.bottom > (meetingLine + epsilon));
      // If it's clearly inside the viewport area (<= threshold), prefer hiding float
      setShowFloatCta(shouldFloat);
    };
    // Run immediately and on next frame to catch late layout changes
    handler();
    try {
      window.requestAnimationFrame(() => handler());
    } catch { /* noop */
    }
    window.addEventListener('load', handler);
    window.addEventListener('scroll', handler, {passive: true});
    window.addEventListener('resize', handler);
    return () => {
      window.removeEventListener('load', handler as any);
      window.removeEventListener('scroll', handler as any);
      window.removeEventListener('resize', handler as any);
    };
  }, []);
  const editingPerf = React.useMemo(() => props.performances.find(p => p.id === props.perfEditingId) || null, [props.performances, props.perfEditingId]);
  if (props.loading) {
    return <Loader text="Checking access"/>;
  }

  const finishTitle = mode === "edit" ? "Finish editing" : "Finish setup";
  const finishNote = mode === "edit"
    ? "Review changes and return to the host dashboard"
    : "Complete initial setup to proceed to the host dashboard";
  const finishCta = mode === "edit" ? "Return to host dashboard" : "Continue to host dashboard";

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>{mode === "edit" ? "Edit event" : "Create event"}</h1>
        <p className={styles.subtitle}>
          {mode === "edit"
            ? "Edit event information. Manage categories and performances below."
            : "Fill in the event information. The Categories and Performances sections will be enabled after the event is created."}
        </p>
      </header>

      {/* Event Info */}
      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Event information</h2>
          <p className={styles.sectionNote}>Title, date/time and public flag</p>
        </div>
        <div className={styles.sectionBody}>
          <form className={styles.form} onSubmit={props.onCreateEventSubmit}>
            <div className={styles.grid}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="title">Event title</label>
                <input
                  id="title"
                  className={styles.input}
                  value={props.title}
                  onChange={(e) => props.onChangeTitle(e.target.value)}
                  placeholder="e.g., City Dance Cup"
                  required
                />
              </div>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="date">Date and time</label>
                <input
                  id="date"
                  type="datetime-local"
                  className={styles.datetime}
                  value={props.dateInput}
                  onChange={(e) => props.onChangeDate(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className={styles.checkboxRow}>
              <input
                id="public"
                type="checkbox"
                checked={props.isPublic}
                onChange={(e) => props.onTogglePublic(e.target.checked)}
              />
              <label htmlFor="public">Public event</label>
            </div>
            {props.error && (
              <div className={styles.error} role="alert" aria-live="assertive">{props.error}</div>
            )}
            {props.success && (
              <div className={styles.success} role="status" aria-live="polite">{props.success}</div>
            )}
            <div className={styles.actions}>
              <Button type="submit" disabled={props.submitting}>
                {mode === "edit"
                  ? (props.submitting ? "Saving…" : "Save changes")
                  : (props.submitting ? "Creating…" : props.eventId ? "Created" : "Create event")}
              </Button>
            </div>
          </form>
        </div>
      </section>

      {/* Categories section moved below Blocks */}

      {/* Blocks manager (Event Settings) */}
      <section className={`${styles.section} ${!props.eventId ? styles.sectionDisabled : ""}`}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Blocks</h2>
          <p className={styles.sectionNote}>Manage scoring blocks and tie-break</p>
        </div>
        <div className={styles.sectionBody}>
          {!props.eventId && (
            <div className={styles.disabledOverlay}>
              <p>Create the event first to manage blocks</p>
            </div>
          )}
          {props.eventId && (
            <>
              <div className={classNames(styles.listHeaderRow, styles.blocks)}>
                <div className={styles.listColName}>Name</div>
                <div className={styles.listColSmall}>Key</div>
                <div className={styles.listColSmall}>Order</div>
                <div className={styles.listColSmall}>Color</div>
                <div className={styles.listColSmall}>Tie-break</div>
                <div className={styles.listColActions}>Actions</div>
              </div>
              <div className={styles.listBody}>
                {props.blocksLoading ? (
                  <>
                    <Skeleton.Row height={56}/>
                    <Skeleton.Row height={56}/>
                  </>
                ) : props.blocks.length === 0 ? (
                  <div className={styles.placeholderText}>No blocks yet</div>
                ) : (
                  props.blocks.map((b) => (
                    <div className={classNames(styles.listRow, styles.blocks)} key={b.id}>
                      <div className={styles.listColName}>{b.name}</div>
                      <div className={styles.listColSmall}>{b.key}</div>
                      <div className={styles.listColSmall}>{b.order}</div>
                      <div className={styles.listColSmall}>
                        <ColorDot color={b.color || undefined}/>
                      </div>
                      <div className={styles.listColSmall}>
                        <input type="radio" name="tieBreak" checked={props.tieBreakBlockId === b.id}
                               onChange={() => props.onTieBreakChange && props.onTieBreakChange(b.id)}/>
                      </div>
                      <div className={styles.listColActions}>
                        <Button variant="ghost"
                                onClick={() => props.onEditBlock && props.onEditBlock(b.id)}>Edit</Button>
                        <Button variant="danger"
                                onClick={() => props.onDeleteBlock && props.onDeleteBlock(b.id)}>Delete</Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
              <form className={`${styles.form} ${styles.formInline}`} onSubmit={props.onSubmitBlock}>
                <div className={styles.grid}>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="blockName">Name</label>
                    <input id="blockName" className={styles.input} value={props.blockName || ''}
                           onChange={(e) => props.onBlockName && props.onBlockName(e.target.value)}/>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="blockOrder">Order</label>
                    <input id="blockOrder" type="number" className={styles.input} value={props.blockOrder || ''}
                           onChange={(e) => props.onBlockOrder && props.onBlockOrder(e.target.value)}/>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="blockColor">Color</label>
                    <ColorPalettePicker
                      id="blockColor"
                      value={props.blockColor || ''}
                      onChange={(hex) => props.onBlockColor && props.onBlockColor(hex)}
                    />
                  </div>
                </div>
                <div className={styles.actions}>
                  <Button type="submit">
                    {props.blockEditingId ? 'Save block' : 'Add block'}
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>
      </section>

      {/* Categories */}
      <section className={`${styles.section} ${!props.eventId ? styles.sectionDisabled : ""}`}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Categories</h2>
          <p className={styles.sectionNote}>Manage categories and assign judges</p>
        </div>
        <div className={styles.sectionBody}>
          {!props.eventId && (
            <div className={styles.disabledOverlay}>
              <p>Create the event first to manage categories</p>
            </div>
          )}
          {props.eventId && (
            <>
              <div className={classNames(styles.listHeaderRow, styles.cats)}>
                <div className={styles.listColName}>Name</div>
                <div className={styles.listColSmall}>Color</div>
                <div className={styles.listColSmall}>Weight</div>
                <div className={styles.listColJudge}>Judge email</div>
                <div className={styles.listColSmall}>Block</div>
                <div className={styles.listColActions}>Actions</div>
              </div>
              <div className={styles.listBody}>
                {props.catsLoading ? (
                  <>
                    <Skeleton.Row height={56}/>
                    <Skeleton.Row height={56}/>
                  </>
                ) : props.categories.length === 0 ? (
                  <div className={styles.placeholderText}>No categories yet</div>
                ) : (
                  props.categories.map((c) => (
                    <div className={classNames(styles.listRow, styles.cats)} key={c.id}>
                      <div className={styles.listColName}>{c.name}</div>
                      <div className={styles.listColSmall}>
                        <ColorDot color={c.color || undefined}/>
                      </div>
                      <div
                        className={styles.listColSmall}>{typeof c.weight === 'number' ? Math.round(c.weight * 100) + '%' : '—'}</div>
                      <div className={styles.listColJudge}>
                        {(c as any).judgeEmail || props.judgeEmailByCategory[c.id] || '—'}
                      </div>
                      <div className={styles.listColSmall}>{(c as any).blockId || '—'}</div>
                      <div className={styles.listColActions}>
                        <Button variant="ghost" onClick={() => props.onEditCategory(c)}>Edit</Button>
                        <Button variant="danger"
                                onClick={() => props.onDeleteCategory(c.id, c.name || 'category')}>Delete</Button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <form className={`${styles.form} ${styles.formInline}`} onSubmit={props.onCategorySubmit}>
                <div className={styles.grid}>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="catName">Name</label>
                    <input id="catName" className={styles.input} value={props.catName}
                           onChange={(e) => props.onCatName(e.target.value)}/>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="catColor">Color</label>
                    <ColorPalettePicker
                      id="catColor"
                      value={props.catColor}
                      onChange={(hex) => props.onCatColor(hex)}
                    />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="catWeight">Weight (%)</label>
                    <input id="catWeight" type="number" min={0} max={100} className={styles.input}
                           value={props.catWeightPct}
                           onChange={(e) => props.onCatWeight(e.target.value)}/>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="catJudge">Judge email</label>
                    <input id="catJudge" type="email" className={styles.input} value={props.catJudgeEmail}
                           onChange={(e) => props.onCatJudgeEmail(e.target.value)}/>
                  </div>
                  <div className={styles.field}>
                    <Select
                      id="catBlock"
                      label="Block"
                      placeholder="Select block"
                      value={props.catBlockId || ''}
                      onChange={(v) => props.onCatBlockId && props.onCatBlockId(v)}
                      options={(props.blocks || []).map((b) => ({value: b.id, label: `${b.name} (${b.key})`}))}
                      required
                    />
                  </div>
                </div>
                {props.catError && <div className={styles.error}>{props.catError}</div>}
                <div className={styles.actions}>
                  <Button type="submit" disabled={props.catSubmitting}>
                    {props.editingId ? (props.catSubmitting ? 'Saving…' : 'Save') : (props.catSubmitting ? 'Adding…' : 'Add category')}
                  </Button>
                  {props.editingId && (
                    <Button type="button" variant="ghost" onClick={props.onCancelCategoryEdit}>
                      Cancel
                    </Button>
                  )}
                </div>
              </form>
            </>
          )}
        </div>
      </section>

      {/* Performances */}
      <section className={`${styles.section} ${!props.eventId ? styles.sectionDisabled : ""}`}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Performances</h2>
          <p className={styles.sectionNote}>Add participant performances and manage them</p>
        </div>
        <div className={styles.sectionBody}>
          {!props.eventId && (
            <div className={styles.disabledOverlay}>
              <p>Create the event first to manage performances</p>
            </div>
          )}
          {props.eventId && (
            <>
              <div className={classNames(styles.listHeaderRow, styles.perf)}>
                <div className={styles.listColName}>Name</div>
                <div className={styles.listColSmall}>Status</div>
                <div className={styles.listColSmall}>Start (s)</div>
                <div className={styles.listColJudge}>Video URL</div>
                <div className={styles.listColSmall}>Class</div>
                <div className={styles.listColSmall}>Location</div>
                <div className={styles.listColActions}>Actions</div>
              </div>
              <div className={styles.listBody}>
                {props.perfsLoading ? (
                  <>
                    <Skeleton.Row height={56}/>
                    <Skeleton.Row height={56}/>
                    <Skeleton.Row height={56}/>
                  </>
                ) : props.performances.length === 0 ? (
                  <div className={styles.placeholderText}>No performances yet</div>
                ) : (
                  props.performances.map((p) => (
                    <div className={classNames(styles.listRow, styles.perf)} key={p.id}>
                      <div className={styles.listColName}>{p.name}</div>
                      <div className={styles.listColSmall}>
                        <span className={styles.statusBadge}>{p.status}</span>
                      </div>
                      <div className={styles.listColSmall}>{p.videoStartTs ?? "—"}</div>
                      <div className={styles.listColJudge} title={p.videoUrl || undefined}>{p.videoUrl || "—"}</div>
                      <div className={styles.listColSmall}>{p.classification || "—"}</div>
                      <div className={styles.listColSmall}>{p.location || "—"}</div>
                      <div className={styles.listColActions}>
                        <Button variant="ghost" onClick={() => props.onEditPerformance(p)}>Edit</Button>
                        <Button variant="danger"
                                onClick={() => props.onDeletePerformance(p.id, p.name || "performance")}>Delete</Button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <form className={`${styles.form} ${styles.formInline}`} onSubmit={async (e) => {
                // Ensure manual password set is applied on Save when editing
                try {
                  if (props.eventId && props.perfEditingId && resetPwdInput.trim()) {
                    await resetPerformancePassword(props.eventId, props.perfEditingId, {newGroupPasswordPlain: resetPwdInput.trim()});
                    toast.success("Group password updated");
                    setResetPwdInput("");
                  }
                } catch (err) {
                  toast.error((err as Error)?.message || "Failed to update password");
                } finally {
                  await props.onPerformanceSubmit(e);
                }
              }}>
                <div className={styles.grid}>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="perfName">Name</label>
                    <input id="perfName" className={styles.input} value={props.perfName}
                           onChange={(e) => props.onPerfName(e.target.value)}/>
                  </div>
                  {!props.perfEditingId && (
                    <div className={styles.field}>
                      <label className={styles.label} htmlFor="perfPass">Group password</label>
                      <input id="perfPass" type="password" className={styles.input} value={props.perfPassword}
                             onChange={(e) => props.onPerfPassword(e.target.value)}/>
                    </div>
                  )}
                  <div className={classNames(styles.field, styles.fieldNarrow)}>
                    <label className={styles.label} htmlFor="perfVideo">Video URL (optional)</label>
                    <input id="perfVideo" className={styles.input} value={props.perfVideoUrl}
                           onChange={(e) => props.onPerfVideoUrl(e.target.value)}/>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="perfStart">Start (seconds, optional)</label>
                    <input id="perfStart" type="number" min={0} className={styles.input} value={props.perfVideoStart}
                           onChange={(e) => props.onPerfVideoStart(e.target.value)}/>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="perfScheduled">Scheduled time (required)</label>
                    <input
                      id="perfScheduled"
                      type="time"
                      step={60}
                      required
                      className={styles.input}
                      value={props.perfScheduledAt ?? ""}
                      onChange={(e) => props.onPerfScheduledAt && props.onPerfScheduledAt(e.target.value)}
                    />
                  </div>
                  {/* Group password reset (edit mode) */}
                  {props.eventId && props.perfEditingId && (
                    <div className={styles.field}>
                      <label className={styles.label} htmlFor="perfNewPwd">New group password</label>
                      <div style={{display: "flex", gap: 8, alignItems: "center"}}>
                        <input
                          id="perfNewPwd"
                          type="text"
                          className={styles.input}
                          placeholder="Enter new group password"
                          value={resetPwdInput}
                          onChange={(e) => setResetPwdInput(e.target.value)}
                        />
                        <Button
                          type="button"
                          disabled={resetPwdLoading || !resetPwdInput.trim()}
                          onClick={async () => {
                            if (!props.eventId || !props.perfEditingId) return;
                            setResetPwdLoading(true);
                            try {
                              await resetPerformancePassword(props.eventId, props.perfEditingId, {newGroupPasswordPlain: resetPwdInput.trim()});
                              toast.success("Group password updated");
                              setResetPwdInput("");
                            } catch (e) {
                              toast.error((e as Error)?.message || "Failed to reset password");
                            } finally {
                              setResetPwdLoading(false);
                            }
                          }}
                        >
                          {resetPwdLoading ? "Saving…" : "Set password"}
                        </Button>
                      </div>
                    </div>
                  )}
                  {props.eventId && props.perfEditingId && (
                    <div className={classNames(styles.field, styles.fieldNarrow)}>
                      <label className={styles.label}>Video upload (alternative to URL)</label>
                      <div className={styles.uploader}>
                        <div className={styles.uploaderRow}>
                          <Button type="button" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                            {uploading ? "Uploading…" : "Choose file"}
                          </Button>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="video/mp4,video/webm,video/ogg,video/quicktime"
                            style={{display: "none"}}
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const allowed = new Set(["video/mp4", "video/webm", "video/ogg", "video/quicktime"]);
                              if (!allowed.has(file.type)) {
                                toast.error("Unsupported file type. Allowed: MP4, WebM, OGG, MOV.");
                                e.currentTarget.value = "";
                                return;
                              }
                              const maxMb = 1024;
                              if (file.size > maxMb * 1024 * 1024) {
                                toast.error(`File too large. Max ${maxMb} MB.`);
                                e.currentTarget.value = "";
                                return;
                              }
                              try {
                                if (!props.eventId || !props.perfEditingId) return;
                                setUploading(true);
                                setProgress(0);
                                setStatusText("Preparing upload…");
                                const {url, token, downloadUrl} = await getVideoUploadUrl(
                                  props.eventId,
                                  props.perfEditingId,
                                  file.type,
                                  file.size,
                                );
                                await new Promise<void>((resolve, reject) => {
                                  const xhr = new XMLHttpRequest();
                                  xhr.open("PUT", url, true);
                                  xhr.setRequestHeader("Content-Type", file.type);
                                  xhr.setRequestHeader("x-goog-meta-firebaseStorageDownloadTokens", token);
                                  xhr.upload.onprogress = (ev) => {
                                    if (ev.lengthComputable) {
                                      const pct = Math.round((ev.loaded / ev.total) * 100);
                                      setProgress(pct);
                                      setStatusText(`Uploaded ${pct}%`);
                                    }
                                  };
                                  xhr.onload = () => {
                                    if (xhr.status >= 200 && xhr.status < 300) resolve();
                                    else reject(new Error(`Upload failed with status ${xhr.status}`));
                                  };
                                  xhr.onerror = () => reject(new Error("Network error during upload"));
                                  xhr.send(file);
                                });
                                setStatusText("Finalizing…");
                                props.onPerfVideoUrl(downloadUrl);
                                setStatusText("Video uploaded. Click \"Save\" to persist changes.");
                                toast.success("Video uploaded. Don't forget to click Save.");
                              } catch (err) {
                                const msg = err instanceof Error ? err.message : "Failed to upload video";
                                toast.error(msg);
                                setStatusText(msg);
                              } finally {
                                setUploading(false);
                                setTimeout(() => setStatusText(null), 4000);
                                setProgress(0);
                                if (e.currentTarget) e.currentTarget.value = "";
                              }
                            }}
                          />
                          {editingPerf?.videoUrl ? (
                            <span className={styles.uploaderHint} title={editingPerf.videoUrl}>
                              Current video: {editingPerf.videoUrl}
                            </span>
                          ) : (
                            <span
                              className={styles.uploaderHint}>Supported formats: MP4, WebM, OGG, MOV. Limit ~1GB.</span>
                          )}
                        </div>
                        {uploading && (
                          <div className={styles.progress}>
                            <div className={styles.progressTrack}>
                              <div className={styles.progressFill} style={{width: `${progress}%`}}/>
                            </div>
                            <div className={styles.progressText}>{statusText || `${progress}%`}</div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="perfClass">Classification (optional)</label>
                    <input id="perfClass" className={styles.input}
                           value={props.perfClassification ?? ""}
                           onChange={(e) => props.onPerfClassification && props.onPerfClassification(e.target.value)}
                           placeholder="e.g., AA, AAA"/>
                  </div>
                  <div className={classNames(styles.field, styles.fieldNarrow)}>
                    <label className={styles.label} htmlFor="perfLocation">Location (optional)</label>
                    <input id="perfLocation" className={styles.input}
                           value={props.perfLocation ?? ""}
                           onChange={(e) => props.onPerfLocation && props.onPerfLocation(e.target.value)}
                           placeholder="e.g., City HS"/>
                  </div>
                </div>
                {props.perfError && <div className={styles.error}>{props.perfError}</div>}
                <div className={styles.actions}>
                  <Button type="submit" disabled={props.perfSubmitting}>
                    {props.perfEditingId ? (props.perfSubmitting ? "Saving…" : "Save") : (props.perfSubmitting ? "Adding…" : "Add performance")}
                  </Button>
                  {props.perfEditingId && (
                    <Button type="button" variant="ghost" onClick={props.onCancelPerformanceEdit}>
                      Cancel
                    </Button>
                  )}
                </div>
              </form>
            </>
          )}
        </div>
      </section>

      {/* Finish setup */}
      {props.eventId && (
        <section className={`${styles.section} ${styles.sectionAllowSticky}`}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>{finishTitle}</h2>
            <p className={styles.sectionNote}>{finishNote}</p>
          </div>
          <div className={styles.sectionBody}>
            {!props.canFinish && props.finishDisabledReason && (
              <div className={styles.error} role="alert" aria-live="assertive">{props.finishDisabledReason}</div>
            )}
            <div ref={finishCtaRef} className={classNames([styles.actions, styles.returnButton, showFloatCta ? styles.hide : null])}>
              <Button type="button" onClick={props.onFinish} disabled={!props.canFinish}>
                {finishCta}
              </Button>
            </div>
          </div>
        </section>
      )}

      {showFloatCta && (
        <div className={styles.actionsFloat}>
          <Button type="button" onClick={props.onFinish} disabled={!props.canFinish}>
            {finishCta}
          </Button>
        </div>
      )}
    </div>
  );
}
