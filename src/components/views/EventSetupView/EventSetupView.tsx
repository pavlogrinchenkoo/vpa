import * as React from "react";
// Reuse page styles to keep consistent look-and-feel
import styles from "@/app/events/create/page.module.scss";
import type { Category, Performance } from "@/api/events.request";
import Skeleton from "@/components/ui/Skeleton/Skeleton";
import Button from "@/components/ui/Button";
import Loader from "@/components/widgets/Loader/Loader";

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
  catError: string | null;
  catSubmitting: boolean;
  editingId: string | null;
  catName: string;
  catColor: string;
  catWeightPct: string;
  catJudgeEmail: string;
  onEditCategory: (c: Category) => void;
  onDeleteCategory: (id: string, name: string) => void;
  onCategorySubmit: (e: React.FormEvent) => void;
  onCatName: (v: string) => void;
  onCatColor: (v: string) => void;
  onCatWeight: (v: string) => void;
  onCatJudgeEmail: (v: string) => void;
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
  onEditPerformance: (p: Performance) => void;
  onDeletePerformance: (id: string, name: string) => void;
  onPerformanceSubmit: (e: React.FormEvent) => void;
  onPerfName: (v: string) => void;
  onPerfPassword: (v: string) => void;
  onPerfVideoUrl: (v: string) => void;
  onPerfVideoStart: (v: string) => void;
  onCancelPerformanceEdit: () => void;
};

export default function EventSetupView(props: EventSetupViewProps) {
  const mode = props.mode ?? "create";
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

      {/* Categories */}
      <section className={`${styles.section} ${!props.eventId ? styles.sectionDisabled : ""}`}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Categories</h2>
          <p className={styles.sectionNote}>Add or edit evaluation categories</p>
        </div>
        <div className={styles.sectionBody}>
          {!props.eventId && (
            <div className={styles.disabledOverlay}>
              <p>Create the event first to manage categories</p>
            </div>
          )}
          {props.eventId && (
            <>
              <div className={styles.listHeaderRow}>
                <div className={styles.listColName}>Name</div>
                <div className={styles.listColSmall}>Color</div>
                <div className={styles.listColSmall}>Weight %</div>
                <div className={styles.listColJudge}>Judge email</div>
                <div className={styles.listColActions}>Actions</div>
              </div>
              <div className={styles.listBody}>
                {props.catsLoading ? (
                  <>
                    <Skeleton.Row height={56} />
                    <Skeleton.Row height={56} />
                    <Skeleton.Row height={56} />
                  </>
                ) : props.categories.length === 0 ? (
                  <div className={styles.placeholderText}>No categories yet</div>
                ) : (
                  props.categories.map((c) => (
                    <div className={styles.listRow} key={c.id}>
                      <div className={styles.listColName}>{c.name}</div>
                      <div className={styles.listColSmall}>
                        <span className={styles.colorDot} style={{background: c.color}}/> {c.color}
                      </div>
                      <div className={styles.listColSmall}>{Math.round((c.weight || 0) * 100)}</div>
                      <div className={styles.listColJudge}>{
                        props.judgeEmailByCategory[c.id] || (c as any).judgeEmail || (c as any).judge?.email || "—"
                      }</div>
                      <div className={styles.listColActions}>
                        <Button variant="ghost" onClick={() => props.onEditCategory(c)}>Edit</Button>
                        <Button variant="danger" onClick={() => props.onDeleteCategory(c.id, c.name || "category")}>Delete</Button>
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
                    <input id="catColor" type="text" className={styles.input} value={props.catColor}
                           onChange={(e) => props.onCatColor(e.target.value)}/>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="catWeight">Weight (%)</label>
                    <input id="catWeight" type="number" className={styles.input} min={0} max={100}
                           value={props.catWeightPct} onChange={(e) => props.onCatWeight(e.target.value)}/>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="catJudge">Judge email</label>
                    <input id="catJudge" type="email" className={styles.input} value={props.catJudgeEmail}
                           onChange={(e) => props.onCatJudgeEmail(e.target.value)}/>
                  </div>
                </div>
                {props.catError && <div className={styles.error}>{props.catError}</div>}
                <div className={styles.actions}>
                  <Button type="submit" disabled={props.catSubmitting} variant="primary">
                    {props.editingId ? (props.catSubmitting ? "Saving…" : "Save") : (props.catSubmitting ? "Adding…" : "Add category")}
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
              <div className={styles.listHeaderRow}>
                <div className={styles.listColName}>Name</div>
                <div className={styles.listColSmall}>Status</div>
                <div className={styles.listColSmall}>Start (s)</div>
                <div className={styles.listColJudge}>Video URL</div>
                <div className={styles.listColActions}>Actions</div>
              </div>
              <div className={styles.listBody}>
                {props.perfsLoading ? (
                  <>
                    <Skeleton.Row height={56} />
                    <Skeleton.Row height={56} />
                    <Skeleton.Row height={56} />
                  </>
                ) : props.performances.length === 0 ? (
                  <div className={styles.placeholderText}>No performances yet</div>
                ) : (
                  props.performances.map((p) => (
                    <div className={styles.listRow} key={p.id}>
                      <div className={styles.listColName}>{p.name}</div>
                      <div className={styles.listColSmall}>
                        <span className={styles.statusBadge}>{p.status}</span>
                      </div>
                      <div className={styles.listColSmall}>{p.videoStartTs ?? "—"}</div>
                      <div className={styles.listColJudge} title={p.videoUrl || undefined}>{p.videoUrl || "—"}</div>
                      <div className={styles.listColActions}>
                        <Button variant="ghost" onClick={() => props.onEditPerformance(p)}>Edit</Button>
                        <Button variant="danger" onClick={() => props.onDeletePerformance(p.id, p.name || "performance")}>Delete</Button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <form className={`${styles.form} ${styles.formInline}`} onSubmit={props.onPerformanceSubmit}>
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
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="perfVideo">Video URL (optional)</label>
                    <input id="perfVideo" className={styles.input} value={props.perfVideoUrl}
                           onChange={(e) => props.onPerfVideoUrl(e.target.value)}/>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="perfStart">Start (seconds, optional)</label>
                    <input id="perfStart" type="number" min={0} className={styles.input} value={props.perfVideoStart}
                           onChange={(e) => props.onPerfVideoStart(e.target.value)}/>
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
        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>{finishTitle}</h2>
            <p className={styles.sectionNote}>{finishNote}</p>
          </div>
          <div className={styles.sectionBody}>
            {!props.canFinish && props.finishDisabledReason && (
              <div className={styles.error} role="alert" aria-live="assertive">{props.finishDisabledReason}</div>
            )}
            <div className={styles.actions}>
              <Button type="button" onClick={props.onFinish} disabled={!props.canFinish}>
                {finishCta}
              </Button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
