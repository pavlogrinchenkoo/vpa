"use client";

import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {useParams, useRouter} from "next/navigation";
import Protected from "@/components/Protected";
import styles from "./JudgeView.module.scss";
import {useEventStream, type UseEventStreamState} from "@/hooks/useEventStream";
import type {
  InitialSnapshotPayload,
  EventUpdatedPayload,
  CategoryUpsertedPayload,
  CategoryDeletedPayload,
  PerformanceAddedPayload,
  PerformanceUpdatedPayload,
  PerformanceDeletedPayload
} from "@/types/stream";
import type {Category, Performance, EventDetails} from "@/api/events.request";
import {
  postSamples,
  submitPerformanceScores,
  type ScoreSubmitRequest,
  getAudioUploadUrl,
  postJudgeStatus,
  postJudgePing,
} from "@/api/events.request";
import {getMe, type UserProfile} from "@/api/users.request";
import Badge from "@/components/ui/Badge";
import ScoreTimeline, {type ScorePoint} from "@/components/widgets/ScoreTimeline/ScoreTimeline";
import { comparePerformancesByScheduledAt, formatScheduledHHMM } from "@/lib/scheduledAt";

// Dedup cache for judge status posts to avoid duplicates in React StrictMode and rapid toggles
const judgeStatusCache = new Map<string, { evaluating: boolean; micEnabled: boolean; ts: number }>();
const JUDGE_STATUS_DEDUP_MS = 2000;

function toMillis(v: unknown): number | null {
  if (!v) return null;
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : null;
  }
  if (typeof v === "number") return v;
  if (typeof v === "object") {
    const o = v as { _seconds?: number; seconds?: number };
    const sec = typeof o._seconds === "number" ? o._seconds : typeof o.seconds === "number" ? o.seconds : undefined;
    if (typeof sec === "number") return sec * 1000;
  }
  return null;
}

// --- Subviews ---
type WaitingViewProps = { performances: Performance[] };
function WaitingView({ performances }: WaitingViewProps) {
  return (
    <section className={`${styles.waiting} ${styles.section}`}>
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>Performances</h2>
      </div>
      <div className={styles.sectionBody}>
        <ul className={styles.list}>
          {performances.map((p) => {
            const t = formatScheduledHHMM((p as any).scheduledAt);
            return (
              <li key={p.id} className={styles.item}>
                <div>
                  {t && <span className={styles.perfTime}>{t}</span>} <span className={styles.perfName}>{p.name}</span>
                </div>
                <Badge label={p.status}/>
              </li>
            );
          })}
        </ul>
        {performances.length === 0 && <div className={styles.placeholder}>No performances</div>}
      </div>
    </section>
  );
}

type CountdownViewProps = { initialMs: number; onFinish: () => void };
function CountdownView({ initialMs, onFinish }: CountdownViewProps) {
  const [ms, setMs] = useState<number>(Math.max(0, initialMs));
  const timerRef = useRef<number | null>(null);
  const finishedRef = useRef(false);
  useEffect(() => {
    setMs(Math.max(0, initialMs));
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    finishedRef.current = false;
    const tick = () => {
      setMs((prev) => {
        const next = Math.max(0, prev - 250);
        if (next <= 0) {
          if (timerRef.current) {
            window.clearInterval(timerRef.current);
            timerRef.current = null;
          }
          // Defer to next macrotask to avoid parent state update during child render
          if (!finishedRef.current) {
            finishedRef.current = true;
            window.setTimeout(() => { try { onFinish(); } catch { /* noop */ } }, 0);
          }
        }
        return next;
      });
    };
    timerRef.current = window.setInterval(tick, 250);
    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [initialMs, onFinish]);

  return (
    <div className={styles.overlay}>
      <div className={styles.countdownBox}>
        <div className={styles.countdownLabel}>Scoring starts in</div>
        <div className={styles.countdownValue}>{Math.ceil(ms / 1000)}</div>
      </div>
    </div>
  );
}

type ScoringViewProps = {
  eventId: string;
  perfId: string;
  perfName: string;
  onFinalScoreChange: (v: number) => void;
  onAudioPathChange: (path: string | null) => void;
  micStream?: MediaStream | null;
};
function ScoringView({ eventId, perfId, perfName, onFinalScoreChange, onAudioPathChange, micStream }: ScoringViewProps) {
  // Slider + timeline
  const [sliderValue, setSliderValue] = useState<number>(50);
  const [displayValue, setDisplayValue] = useState<number>(50);
  const [scorePoints, setScorePoints] = useState<ScorePoint[]>([]);
  const scoringStartRef = useRef<number | null>(null);
  const [recordSec, setRecordSec] = useState(0);

  useEffect(() => {
    // Reset on mount
    setSliderValue(50);
    setDisplayValue(50);
    setScorePoints([]);
    scoringStartRef.current = Date.now();
    setRecordSec(0);
    return () => {
      scoringStartRef.current = null;
      setScorePoints([]);
    };
  }, []);

  const sendSingleSample = useCallback(async () => {
    const now = Date.now();
    if (scoringStartRef.current === null) scoringStartRef.current = now;
    const tSec = Math.max(0, Math.floor((now - scoringStartRef.current) / 1000));
    const s = { t: now, v: sliderValue };
    try {
      await postSamples(eventId, perfId, s);
      setDisplayValue(sliderValue);
      setScorePoints((pts) => {
        const last = pts[pts.length - 1];
        if (last && last.t === tSec && last.v === s.v) return pts;
        return [...pts, { t: tSec, v: s.v }];
      });
      onFinalScoreChange(sliderValue);
    } catch {
      // ignore transient errors
    }
  }, [eventId, perfId, sliderValue, onFinalScoreChange]);

  const onSliderChange = useCallback((v: number) => {
    setSliderValue(v);
  }, []);

  // Audio recording and upload
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const recordTimerRef = useRef<number | null>(null);
  // Cache a single MediaStream across the session to avoid repeated permission prompts
  const micStreamRef = useRef<MediaStream | null>(null);
  const [micReady, setMicReady] = useState<boolean>(false);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  useEffect(() => { mutedRef.current = muted; }, [muted]);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadedPath, setUploadedPath] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  // Post judge status: evaluating true on mount and when mute toggles; false on unmount
  const lastStatusRef = useRef<{ evaluating: boolean; micEnabled: boolean } | null>(null);
  const mountAtRef = useRef<number>(Date.now());
  useEffect(() => { mountAtRef.current = Date.now(); }, []);
  const statusKey = useMemo(() => `${eventId}:${perfId}`, [eventId, perfId]);
  const postStatus = useCallback((evaluating: boolean, micEnabled: boolean) => {
    const prev = lastStatusRef.current;
    const now = Date.now();
    const cached = judgeStatusCache.get(statusKey);
    if (prev && prev.evaluating === evaluating && prev.micEnabled === micEnabled) return;
    if (cached && cached.evaluating === evaluating && cached.micEnabled === micEnabled && now - cached.ts < JUDGE_STATUS_DEDUP_MS) {
      lastStatusRef.current = { evaluating, micEnabled };
      return;
    }
    lastStatusRef.current = { evaluating, micEnabled };
    judgeStatusCache.set(statusKey, { evaluating, micEnabled, ts: now });
    void postJudgeStatus(eventId, perfId, { evaluating, micEnabled }).catch(() => void 0);
  }, [eventId, perfId, statusKey]);
  useEffect(() => {
    const evaluating = true;
    const micEnabled = !muted;
    postStatus(evaluating, micEnabled);
  }, [postStatus, muted]);
  useEffect(() => {
    return () => {
      // Suppress StrictMode double-invoke cleanup immediately after mount
      const elapsed = Date.now() - mountAtRef.current;
      if (elapsed < JUDGE_STATUS_DEDUP_MS) return;
      const evaluating = false;
      const micEnabled = !mutedRef.current;
      postStatus(evaluating, micEnabled);
    };
  }, [postStatus]);

  const uploadAudio = useCallback(async (blob: Blob) => {
    setUploadProgress(0);
    try {
      const { url, path } = await getAudioUploadUrl(eventId, perfId, blob.type || "audio/webm");
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", url, true);
        xhr.setRequestHeader("Content-Type", blob.type || "audio/webm");
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) setUploadProgress(Math.round((e.loaded / e.total) * 100));
        };
        xhr.onerror = () => reject(new Error("Upload failed"));
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            setUploadedPath(path);
            onAudioPathChange(path);
            resolve();
          } else {
            reject(new Error(`Upload error: ${xhr.status}`));
          }
        };
        xhr.send(blob);
      });
    } catch (e) {
      setAudioError(e instanceof Error ? e.message : "Audio upload failed");
    }
  }, [eventId, perfId, onAudioPathChange]);

  const startRecording = useCallback(async () => {
    setAudioError(null);
    try {
      const shared = !!micStream;
      const stream = micStream ?? await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          noiseSuppression: true,
          echoCancellation: true,
          autoGainControl: true,
        } as MediaTrackConstraints,
      });
      // Prefer Safari-friendly AAC; then fall back to WebM/Opus
      const preferred: string[] = [
        "audio/mp4;codecs=aac",
        "audio/mp4",
        "audio/webm;codecs=opus",
        "audio/webm",
      ];
      const mime = preferred.find((m) => (window as any).MediaRecorder?.isTypeSupported?.(m)) || "audio/webm";
      const mr = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 96000 });
      audioChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0 && !mutedRef.current) audioChunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: mime });
        const url = URL.createObjectURL(blob);
        setAudioUrl(url);
        void uploadAudio(blob);
        // Only stop local tracks; keep shared stream alive across performances
        if (!shared) {
          stream.getTracks().forEach((t) => t.stop());
        }
      };
      // Larger timeslice reduces chunking overhead
      mr.start(4000);
      mediaRecRef.current = mr;
      setRecording(true);
      setRecordSec(0);
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
    } catch (e) {
      setAudioError(e instanceof Error ? e.message : "Failed to start recording");
    }
  }, [uploadAudio]);

  const stopRecordingInternal = useCallback(() => {
    const mr = mediaRecRef.current;
    if (mr && mr.state !== "inactive") {
      try { mr.stop(); } catch { /* ignore */ }
    }
    setRecording(false);
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  }, []);

  // Start on mount; cleanup on unmount
  useEffect(() => {
    void startRecording();
    return () => {
      try { stopRecordingInternal(); } catch { /* ignore */ }
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [startRecording, stopRecordingInternal, audioUrl]);

  // Host ping with cooldown
  const pingCooldownRef = useRef<number>(0);
  const onPingHost = useCallback(async () => {
    const now = Date.now();
    if (now - pingCooldownRef.current < 2000) return;
    pingCooldownRef.current = now;
    try { await postJudgePing(eventId, perfId); } catch { /* ignore */ }
  }, [eventId, perfId]);

  return (
    <section className={`${styles.scoring} ${styles.section}`}>
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>{perfName}</h2>
      </div>
      <div className={styles.sectionBody}>
        <div style={{ marginBottom: 12 }}>
          <ScoreTimeline
            points={scorePoints}
            nowSec={recordSec}
            currentValue={displayValue}
            initial={50}
            smoothing={0.5}
          />
        </div>
        <div className={styles.sliderRow}>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={sliderValue}
            onChange={(e) => onSliderChange(Number(e.target.value))}
            onMouseUp={() => { void sendSingleSample(); }}
            onTouchEnd={() => { void sendSingleSample(); }}
            onKeyUp={() => { void sendSingleSample(); }}
            className={styles.slider}
          />
          <div className={styles.valueBox}>{sliderValue}</div>
        </div>
        <div className={styles.hint}>Drag the slider to send samples in real time.</div>

        <div className={styles.audioSection}>
          <div className={styles.controlsRow}>
            <button
              className={muted ? styles.btn : styles.btnDanger}
              onClick={() => setMuted((m) => !m)}
              disabled={!perfId}
            >{muted ? "Unmute microphone" : "Mute microphone"}</button>
            <button className={styles.btn} onClick={onPingHost} disabled={!perfId}>Notify host</button>
            {recording && <span className={styles.recIndicator}>● REC</span>}
            {recording && (
              <span className={styles.timer}>
                {Math.floor(recordSec / 60).toString().padStart(2, "0")}:{(recordSec % 60).toString().padStart(2, "0")}
              </span>
            )}
          </div>
          {uploadProgress > 0 && (
            <div className={styles.progressBar}>
              <div className={styles.progressInner} style={{ width: `${uploadProgress}%` }} />
            </div>
          )}
          {uploadedPath && <div className={styles.audioStatus}>Uploaded: <code>{uploadedPath}</code></div>}
          {audioError && <div className={styles.error}>Audio error: {audioError}</div>}
        </div>
      </div>
    </section>
  );
}

type SummaryViewProps = {
  uploadedPath: string | null;
  submitBusy: boolean;
  submitOk: boolean;
  submitError: string | null;
  onBack: () => void;
};
function SummaryView({ uploadedPath, submitBusy, submitOk, submitError, onBack }: SummaryViewProps) {
  return (
    <div className={styles.summaryWrap}>
      <div className={styles.summaryBanner}>
        Session finished{submitBusy ? " — submitting..." : submitOk ? " — score saved" : submitError ? ` — ${submitError}` : ""}
      </div>
      {!uploadedPath && <div className={styles.warning}>No audio was attached.</div>}
      <button className={styles.btn} onClick={onBack}>Back</button>
    </div>
  );
}

export default function JudgePage() {
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";
  const router = useRouter();
  const storageKey = useMemo(() => `judge:lastPerf:${eventId}`, [eventId]);
  const [me, setMe] = useState<UserProfile | null>(null);
  // Microphone pre-permission state
  const [micReady, setMicReady] = useState<boolean>(false);
  const micStreamRef = useRef<MediaStream | null>(null);
  const prewarmMic = useCallback(async () => {
    try {
      if (micStreamRef.current) { setMicReady(true); return; }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          noiseSuppression: true,
          echoCancellation: true,
          autoGainControl: true,
        } as MediaTrackConstraints,
      });
      micStreamRef.current = stream;
      setMicReady(true);
    } catch (e) {
      setMicReady(false);
    }
  }, []);

  // Cleanup shared stream on unmount
  useEffect(() => {
    return () => {
      try { micStreamRef.current?.getTracks().forEach((t) => t.stop()); } catch {}
      micStreamRef.current = null;
    };
  }, []);

  // Check Permissions API on mount; if granted, hide banner and quietly prewarm
  useEffect(() => {
    let perm: any = null;
    let mounted = true;
    const run = async () => {
      try {
        const nav: any = navigator as any;
        if (!nav?.permissions?.query) return;
        perm = await nav.permissions.query({ name: 'microphone' as any });
        const handle = () => {
          if (!mounted) return;
          if (perm.state === 'granted') {
            setMicReady(true);
            // Try to prewarm silently to save time; ignore errors (Safari may require a gesture)
            prewarmMic().catch(() => void 0);
          }
        };
        handle();
        perm.onchange = handle;
      } catch {
        // Ignore unsupported browsers
      }
    };
    void run();
    return () => {
      mounted = false;
      if (perm) {
        try { perm.onchange = null; } catch {}
      }
    };
  }, [prewarmMic]);

  type BaseEvent = Pick<EventDetails, "id" | "title" | "date" | "public">;
  type VmState = { event: BaseEvent | null; categories: Category[]; performances: Performance[] };
  const [vm, setVm] = useState<VmState>({event: null, categories: [], performances: []});

  const [streamState, setStreamState] = useState<UseEventStreamState>({
    connecting: false,
    connected: false,
    error: null,
    fallback: false
  });

  type Mode = "waiting" | "countdown" | "scoring" | "summary";
  const [mode, setMode] = useState<Mode>("waiting");
  // Stable handler to switch from countdown to scoring
  const handleCountdownFinish = useCallback(() => setMode("scoring"), []);

  const [activePerfId, setActivePerfId] = useState<string | null>(null);
  const lastScoredPerfIdRef = useRef<string | null>(null);

  const [countdownMs, setCountdownMs] = useState<number>(0);

  const skewRef = useRef<number>(0);
  const setSkew = useCallback((serverNow?: number) => {
    if (typeof serverNow === "number" && Number.isFinite(serverNow)) {
      skewRef.current = serverNow - Date.now();
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    getMe().then((u) => {
      if (mounted) setMe(u);
    }).catch(() => {
    });
    return () => {
      mounted = false;
    };
  }, []);

  const assignedCategory = useMemo(() => {
    if (!me) return null;
    return vm.categories.find((c) => (c.judgeId || null) === me.id) || null;
  }, [vm.categories, me]);

  const ensureModeFromPerformances = useCallback((perfs: Performance[], serverNow?: number) => {
    setSkew(serverNow);
    const inProg = perfs.find((p) => p.status === "In Progress");
    if (inProg) {
      const startedAtMs = toMillis((inProg as Performance).startedAt);
      const nowSkewed = Date.now() + skewRef.current;
      const leftMs = startedAtMs ? startedAtMs + 5000 - nowSkewed : 0;
      setActivePerfId(inProg.id);
      lastScoredPerfIdRef.current = inProg.id;
      try {
        if (typeof window !== "undefined") sessionStorage.setItem(storageKey, inProg.id);
      } catch {
      }
      if (leftMs > 0) {
        setMode("countdown");
        setCountdownMs(leftMs);
      } else {
        setMode("scoring");
        setCountdownMs(0);
      }
      return;
    }
    const prevId = activePerfId || (typeof window !== "undefined" ? sessionStorage.getItem(storageKey) || null : null);
    if (prevId) {
      const prev = perfs.find((p) => p.id === prevId);
      if (prev && prev.status === "Evaluated") {
        setMode("summary");
        try {
          if (typeof window !== "undefined") sessionStorage.removeItem(storageKey);
        } catch {
        }
        setActivePerfId(null);
        return;
      }
    }
    setMode("waiting");
  }, [activePerfId, setSkew, storageKey, mode]);

  // Countdown ticking is handled inside CountdownView

  const handlers = useMemo(() => ({
    onInitialSnapshot: (p: InitialSnapshotPayload) => {
      const base: BaseEvent = {id: p.event.id, title: p.event.title, date: p.event.date, public: p.event.public};
      setVm({event: base, categories: p.categories || [], performances: p.performances || []});
      ensureModeFromPerformances(p.performances || [], p.serverNow);
    },
    onEventUpdated: (p: EventUpdatedPayload) => {
      setVm((s) => ({...s, event: s.event ? {...s.event, ...p} : {...(p as BaseEvent)}}));
    },
    onCategoryUpserted: (p: CategoryUpsertedPayload) => {
      setVm((s) => {
        const idx = s.categories.findIndex((c) => c.id === p.id);
        const categories = idx >= 0 ? Object.assign([...s.categories], {[idx]: p}) : [p, ...s.categories];
        return {...s, categories};
      });
    },
    onCategoryDeleted: (p: CategoryDeletedPayload) => {
      setVm((s) => ({...s, categories: s.categories.filter((c) => c.id !== p.id)}));
    },
    onPerformanceAdded: (p: PerformanceAddedPayload) => {
      setSkew(p.serverNow);
      setVm((s) => {
        if (s.performances.some((x) => x.id === p.id)) return s;
        return {...s, performances: [p as Performance, ...s.performances]};
      });
      ensureModeFromPerformances([p as Performance, ...vm.performances], p.serverNow);
    },
    onPerformanceUpdated: (p: PerformanceUpdatedPayload) => {
      setSkew(p.serverNow);
      setVm((s) => {
        const idx = s.performances.findIndex((x) => x.id === p.id);
        const perfs = idx >= 0 ? Object.assign([...s.performances], {[idx]: p as Performance}) : [p as Performance, ...s.performances];
        ensureModeFromPerformances(perfs, p.serverNow);
        return {...s, performances: perfs};
      });
    },
    onPerformanceDeleted: (p: PerformanceDeletedPayload) => {
      setVm((s) => ({...s, performances: s.performances.filter((x) => x.id !== p.id)}));
      if (activePerfId === p.id) {
        setMode("waiting");
        setActivePerfId(null);
      }
    }
  }), [ensureModeFromPerformances, setSkew, activePerfId, vm.performances]);

  const stream = useEventStream(eventId, handlers);
  useEffect(() => setStreamState(stream), [stream]);

  const headerStatus = mode === "countdown" || mode === "scoring" ? "In Progress" : mode === "summary" ? "Evaluated" : "Waiting";
  const activePerf = useMemo(() => (activePerfId ? vm.performances.find((p) => p.id === activePerfId) || null : null), [vm.performances, activePerfId]);

  function onLeave() {
    router.push("/events");
  }

  const noAssignment = me && !assignedCategory;

  // Lifted results from ScoringView
  const [lastScore, setLastScore] = useState<number | null>(null);
  const [lastAudioPath, setLastAudioPath] = useState<string | null>(null);

  // Reset lifted values at the start of each scoring session
  useEffect(() => {
    if (mode === "scoring") {
      setLastScore(50);
      setLastAudioPath(null);
    }
  }, [mode]);

  const submittedSetRef = useRef<Set<string>>(new Set());
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitOk, setSubmitOk] = useState(false);

  const keyFor = useCallback((perfId: string | null, withAudio: boolean) => `${eventId}:${perfId || "-"}:${withAudio ? "audio" : "noaudio"}`, [eventId]);

  const doSubmit = useCallback(async (withAudio: boolean, audioPath?: string) => {
    const perfId = lastScoredPerfIdRef.current;
    if (!perfId || !assignedCategory) return;
    const key = keyFor(perfId, withAudio);
    if (submittedSetRef.current.has(key)) return;
    setSubmitBusy(true);
    setSubmitError(null);
    try {
      const scoreVal = lastScore ?? 50;
      const body: ScoreSubmitRequest = {
        items: [{categoryId: assignedCategory.id, score: scoreVal}]
      };
      if (withAudio && audioPath) {
        body.audio = {path: audioPath};
      }
      await submitPerformanceScores(eventId, perfId, body);
      submittedSetRef.current.add(key);
      setSubmitOk(true);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : "Failed to submit score");
    } finally {
      setSubmitBusy(false);
    }
  }, [assignedCategory, lastScore, eventId, keyFor]);

  // Autosave latest score while in scoring mode (debounced) so host can finish safely
  const autosaveTimerRef = useRef<number | null>(null);
  useEffect(() => {
    // Only autosave during active scoring and when a category is assigned
    if (mode !== "scoring" || !assignedCategory) return;
    const perfId = lastScoredPerfIdRef.current || activePerfId;
    if (!perfId || lastScore == null) return;
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      void submitPerformanceScores(eventId, perfId, {
        items: [{ categoryId: assignedCategory.id, score: lastScore }]
      }).catch(() => void 0);
    }, 1200);
    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  }, [mode, lastScore, assignedCategory, eventId, activePerfId]);

  useEffect(() => {
    if (mode === "summary") {
      void doSubmit(false);
    } else {
      setSubmitOk(false);
      setSubmitError(null);
    }
  }, [mode, doSubmit]);

  // Scoring audio and judge status are isolated inside ScoringView

  useEffect(() => {
    if (mode === "summary" && lastAudioPath) {
      void doSubmit(true, lastAudioPath);
    }
  }, [mode, lastAudioPath, doSubmit]);

  // Auto-return from SummaryView back to waiting after a short delay
  useEffect(() => {
    if (mode !== "summary") return;
    const t = window.setTimeout(() => setMode("waiting"), 2500);
    return () => window.clearTimeout(t);
  }, [mode]);

  // Sort performances by scheduled time (HH:MM, ISO, or Firestore Timestamp)
  const sortedPerformances = useMemo(() => {
    return [...vm.performances].sort(comparePerformancesByScheduledAt);
  }, [vm.performances]);

  return (
    <Protected requiredRole="judge" eventId={eventId}>
      <div className={styles.page}>
        <header className={styles.header}>
          <div className={styles.headerLeft}>
            <div className={styles.eventTitle}>{vm.event?.title || "Event"}</div>
            <div className={styles.metaRow}>
              <span className={styles.metaItem}>Judge: {me?.name || me?.email || "—"}</span>
              <span className={styles.metaItem}>Category: {assignedCategory?.name || "—"}</span>
            </div>
          </div>
          <div className={styles.headerRight}>
            <Badge label={headerStatus}/>
            <Badge
              label={streamState.connected ? "Connected" : streamState.connecting ? "Connecting…" : "Disconnected"}/>
            <button className={styles.leaveBtn} onClick={onLeave}>Leave</button>
          </div>
        </header>

        {noAssignment && (
          <div className={styles.notice}>No assignment. <button className={styles.linkBtn}
                                                                onClick={onLeave}>Back</button></div>
        )}

        {/* Early microphone permission prompt on the home screen */}
        {!micReady && (
          <div className={styles.notice} role="status" aria-live="polite">
            To avoid delay at the start, please enable microphone access now. <button className={styles.linkBtn} onClick={prewarmMic}>Enable microphone</button>
          </div>
        )}

        {mode === "waiting" && (
          <WaitingView key={`${mode}:${activePerfId || '-'}`} performances={sortedPerformances} />
        )}

        {mode === "countdown" && (
          <CountdownView
            key={`${mode}:${activePerfId || '-'}`}
            initialMs={countdownMs}
            onFinish={handleCountdownFinish}
          />
        )}

        {mode === "scoring" && activePerf && (
          <ScoringView
            key={`${mode}:${activePerfId || '-'}`}
            eventId={eventId}
            perfId={activePerf.id}
            perfName={activePerf.name || 'Active performance'}
            onFinalScoreChange={setLastScore}
            onAudioPathChange={setLastAudioPath}
            micStream={micStreamRef.current}
          />
        )}

        {mode === "summary" && (
          <SummaryView
            key={`${mode}:${lastScoredPerfIdRef.current || '-'}`}
            uploadedPath={lastAudioPath}
            submitBusy={submitBusy}
            submitOk={submitOk}
            submitError={submitError}
            onBack={() => setMode('waiting')}
          />
        )}

        {streamState.error && <div className={styles.error}>Stream error: {streamState.error}</div>}
      </div>
    </Protected>
  );
}