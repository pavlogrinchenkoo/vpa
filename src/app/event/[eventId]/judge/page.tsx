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
  // Indicates whether the judge chose manual input (true) or accepted suggested (false)
  onFinalUsedManual?: (manual: boolean) => void;
  onAudioPathChange: (path: string | null) => void;
  micStream?: MediaStream | null;
  scoringEnabled?: boolean;
  onExit?: () => void; // exit current performance (move to summary)
  // Clock skew (serverNow - clientNow) to align sample timestamps to server time
  clockSkewMs?: number;
};
function ScoringView({ eventId, perfId, perfName, onFinalScoreChange, onFinalUsedManual, onAudioPathChange, micStream, scoringEnabled = true, onExit, clockSkewMs = 0 }: ScoringViewProps) {
  // Slider + timeline
  const [sliderValue, setSliderValue] = useState<number>(50);
  const [displayValue, setDisplayValue] = useState<number>(50);
  const [scorePoints, setScorePoints] = useState<ScorePoint[]>([]);
  const scoringStartRef = useRef<number | null>(null);
  const [recordSec, setRecordSec] = useState(0);
  // LocalStorage persistence for per-second samples (all points + pending to send)
  const sampleStorageKey = useMemo(() => `judge:samples:${eventId}:${perfId}`, [eventId, perfId]);
  // Simple values-only storage for verification (no seconds)
  const simpleValuesKey = useMemo(() => `judge:values:${eventId}:${perfId}`, [eventId, perfId]);
  const allPointsRef = useRef<ScorePoint[]>([]); // full session points for average (visual or reloaded)
  const pendingRef = useRef<Array<{ t: number; v: number }>>([]); // raw samples awaiting upload
  const sendingRef = useRef<boolean>(false);
  const sampleTimerRef = useRef<number | null>(null);
  const lastSampleSecRef = useRef<number>(-1);
  const [avgAll, setAvgAll] = useState<number>(50);
  const [hasInteracted, setHasInteracted] = useState<boolean>(false);
  const firstMountAtRef = useRef<number>(0);

  useEffect(() => {
    // Reset only on first mount; do not reset on scoringEnabled toggle or host actions
    setSliderValue(50);
    setDisplayValue(50);
    setScorePoints([]);
    // Initialize visual timeline start once; keep it stable across mode changes
    if (scoringStartRef.current == null) {
      scoringStartRef.current = Date.now() + (Number.isFinite(clockSkewMs) ? clockSkewMs : 0);
    }
    setRecordSec(0);
    return () => {
      scoringStartRef.current = null;
      setScorePoints([]);
    };
    // Intentionally run only on mount/unmount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  

  // Load saved samples from LocalStorage (to survive reloads) and initialize avgAll
  useEffect(() => {
    try {
      const raw = typeof window !== "undefined" ? window.localStorage.getItem(sampleStorageKey) : null;
      if (!raw) return;
      const obj = JSON.parse(raw) as { points?: Array<{ t: number; v: number }>; pending?: Array<{ t: number; v: number }> };
      const pts = Array.isArray(obj?.points) ? obj.points.filter((p) => Number.isFinite(p?.t) && Number.isFinite(p?.v)) : [];
      const pend = Array.isArray(obj?.pending) ? obj.pending.filter((p) => Number.isFinite(p?.t) && Number.isFinite(p?.v)) : [];
      allPointsRef.current = pts.map((p, i) => ({ t: i, v: Math.max(0, Math.min(100, Math.round(p.v))) })); // normalize for average calc
      pendingRef.current = pend;
      // If we have restored any points or pending samples, consider interaction started
      if ((allPointsRef.current.length > 0) || (pendingRef.current.length > 0)) {
        setHasInteracted(true);
      }
      // Seed stats
      if (allPointsRef.current.length > 0) {
        const s = allPointsRef.current.reduce((acc, p) => acc + p.v, 0);
        const avg = Math.round(s / allPointsRef.current.length);
        setAvgAll(avg);
        try { onFinalScoreChange(avg); } catch { /* noop */ }
        // Last recorded absolute second from pending raw timestamps for dedupe
        const lastAbs = pend.length > 0 ? pend[pend.length - 1]?.t : undefined;
        if (Number.isFinite(lastAbs)) lastSampleSecRef.current = Math.floor((lastAbs as number) / 1000);
      }
    } catch {
      // ignore parse errors
    }
  }, [sampleStorageKey, onFinalScoreChange]);

  // Exit prompt state
  const [exitOpen, setExitOpen] = useState(false);
  const avgScore = useMemo(() => {
    // visual-only average (timeline points since component mount)
    if (!scorePoints || scorePoints.length === 0) return 50;
    const s = scorePoints.reduce((acc, p) => acc + p.v, 0);
    return Math.round(s / scorePoints.length);
  }, [scorePoints]);
  const [customScore, setCustomScore] = useState<string>("");
  const applyExit = useCallback(async (val: number, manual: boolean) => {
    const clamped = Math.max(0, Math.min(100, Math.round(val)));
    onFinalScoreChange(clamped);
    try {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(`judge:finalChoice:${eventId}:${perfId}`,
          JSON.stringify({ score: clamped, usedManual: Boolean(manual) })
        );
        window.localStorage.setItem(`judge:finalized:${eventId}:${perfId}`, "1");
      }
    } catch { /* ignore */ }
    try { onFinalUsedManual && onFinalUsedManual(Boolean(manual)); } catch { /* noop */ }
    // Stop recording to finalize audio and trigger upload
    try {
      const mr = mediaRecRef.current;
      if (mr && mr.state !== "inactive") {
        try { mr.requestData(); } catch { /* ignore */ }
        try { mr.stop(); } catch { /* ignore */ }
      }
    } finally {
      setRecording(false);
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
    }
    // Try to flush any remaining pending samples
    try {
      for (let i = 0; i < 3; i++) {
        if (pendingRef.current.length === 0) break;
        // eslint-disable-next-line no-await-in-loop
        await maybeSendPending();
      }
    } catch { /* ignore */ }
    setExitOpen(false);
    // Clear local samples cache for this performance
    try {
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(sampleStorageKey);
        window.localStorage.removeItem(simpleValuesKey);
      }
    } catch { /* ignore */ }
    onExit && onExit();
  }, [onFinalScoreChange, onFinalUsedManual, onExit, sampleStorageKey, simpleValuesKey, eventId, perfId]);

  const saveLocal = useCallback(() => {
    try {
      const payload = {
        // store absolute-time pending samples for reliable host aggregation; points are only for average calc
        points: allPointsRef.current.map((p) => ({ t: p.t, v: p.v })),
        pending: pendingRef.current,
      };
      if (typeof window !== "undefined") window.localStorage.setItem(sampleStorageKey, JSON.stringify(payload));
    } catch { /* ignore */ }
  }, [sampleStorageKey]);

  // Save simple array of scores (values only) for quick verification
  const saveSimpleValues = useCallback(() => {
    try {
      const vals = allPointsRef.current.map((p) => p.v);
      if (typeof window !== "undefined") window.localStorage.setItem(simpleValuesKey, JSON.stringify(vals));
    } catch { /* ignore */ }
  }, [simpleValuesKey]);

  const maybeSendPending = useCallback(async (force: boolean = false) => {
    if (sendingRef.current) return;
    if (!force && !scoringEnabled) return;
    if (pendingRef.current.length === 0) return;
    sendingRef.current = true;
    try {
      // Send in chunks to respect backend max 500 samples per request
      const batch = pendingRef.current.slice(0, 300);
      await postSamples(eventId, perfId, batch);
      pendingRef.current = pendingRef.current.slice(batch.length);
      saveLocal();
    } catch {
      // keep pending on failure
    } finally {
      sendingRef.current = false;
    }
  }, [eventId, perfId, scoringEnabled, saveLocal]);

  const tickAndQueueSample = useCallback(() => {
    if (!scoringEnabled) return;
    // Use server-aligned time for absolute sample timestamps
    const now = Date.now() + (Number.isFinite(clockSkewMs) ? clockSkewMs : 0);
    const sec = Math.floor(now / 1000);
    if (sec === lastSampleSecRef.current) return; // only one sample per second
    lastSampleSecRef.current = sec;
    const val = sliderValue;
    // Update visual timeline using seconds since local mount
    const tSec = scoringStartRef.current ? Math.max(0, Math.floor((now - scoringStartRef.current) / 1000)) : 0;
    setScorePoints((pts) => [...pts, { t: tSec, v: val }]);
    setDisplayValue(val);
    // Update full-session points for average
    allPointsRef.current.push({ t: allPointsRef.current.length, v: val });
    // Queue raw sample with absolute t for backend
    pendingRef.current.push({ t: now, v: val });
    // Recompute average across all points and lift up
    const sum = allPointsRef.current.reduce((acc, p) => acc + p.v, 0);
    const avg = Math.round(sum / Math.max(1, allPointsRef.current.length));
    setAvgAll(avg);
    try { onFinalScoreChange(avg); } catch { /* ignore */ }
    // Persist and try to flush
    saveLocal();
    saveSimpleValues();
    void maybeSendPending();
  }, [scoringEnabled, sliderValue, onFinalScoreChange, saveLocal, saveSimpleValues, maybeSendPending, clockSkewMs]);

  // Log computed average when scoring is turned off (end evaluation)
  const prevScoringRef = useRef<boolean>(scoringEnabled);
  useEffect(() => {
    if (prevScoringRef.current && !scoringEnabled) {
      const vals = allPointsRef.current.map((p) => p.v);
      const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      // Print local verification to console with two decimals
      // eslint-disable-next-line no-console
      console.log("[Judge] Local samples average:", Number(avg.toFixed(2)), "count:", vals.length);
      // Attempt final flush of any remaining pending samples after scoring is disabled
      // Try a few times to overcome network latency
      (async () => {
        try {
          for (let i = 0; i < 3; i++) {
            if (pendingRef.current.length === 0) break;
            // eslint-disable-next-line no-await-in-loop
            await maybeSendPending(true);
            if (pendingRef.current.length === 0) break;
            // small delay between attempts
            // eslint-disable-next-line no-await-in-loop
            await new Promise((r) => setTimeout(r, 200));
          }
        } catch { /* ignore */ }
      })();
    }
    prevScoringRef.current = scoringEnabled;
  }, [scoringEnabled, maybeSendPending]);

  // Immediate UI update when user releases the slider within the same second (server will get the next-tick value)
  const sendSingleSample = useCallback(() => {
    if (!scoringEnabled) return;
    const now = Date.now();
    const tSec = scoringStartRef.current ? Math.max(0, Math.floor((now - scoringStartRef.current) / 1000)) : 0;
    setDisplayValue(sliderValue);
    setScorePoints((pts) => {
      if (pts.length === 0) return [{ t: tSec, v: sliderValue }];
      const next = pts.slice();
      next[next.length - 1] = { ...next[next.length - 1], v: sliderValue };
      return next;
    });
  }, [scoringEnabled, sliderValue]);

  // Start per-second sampler
  useEffect(() => {
    if (!scoringEnabled || !hasInteracted) return;
    if (sampleTimerRef.current) {
      window.clearInterval(sampleTimerRef.current);
      sampleTimerRef.current = null;
    }
    // Fire first tick immediately to avoid waiting full second on start
    try { tickAndQueueSample(); } catch { /* ignore */ }
    sampleTimerRef.current = window.setInterval(() => {
      try { tickAndQueueSample(); } catch { /* ignore */ }
    }, 1000);
    return () => {
      if (sampleTimerRef.current) {
        window.clearInterval(sampleTimerRef.current);
        sampleTimerRef.current = null;
      }
      // Fire-and-forget flush pending on unmount (force to bypass scoringEnabled)
      try { void maybeSendPending(true); } catch { /* ignore */ }
    };
  }, [scoringEnabled, hasInteracted, tickAndQueueSample]);

  const onSliderChange = useCallback((v: number) => {
    setSliderValue(v);
    setHasInteracted(true);
  }, []);

  // Audio recording and upload
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const recordTimerRef = useRef<number | null>(null);
  const startingRef = useRef<boolean>(false); // avoid concurrent start attempts
  // Live level meter
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const destNodeRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const keepAliveGainRef = useRef<GainNode | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const useProcessedRef = useRef<boolean>(false);
  const vuRafRef = useRef<number | null>(null);
  const [vu, setVu] = useState(0);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  useEffect(() => { mutedRef.current = muted; }, [muted]);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadedPath, setUploadedPath] = useState<string | null>(null);
  const uploadedPathRef = useRef<string | null>(null);
  useEffect(() => { uploadedPathRef.current = uploadedPath; }, [uploadedPath]);
  const [needsGesture, setNeedsGesture] = useState<boolean>(false);
  const resumeAudioContext = useCallback(async () => {
    try {
      const ctx = audioCtxRef.current as any;
      if (ctx && typeof ctx.resume === 'function' && ctx.state !== 'running') {
        await ctx.resume();
      }
    } catch { /* ignore */ }
  }, []);
  const [audioError, setAudioError] = useState<string | null>(null);
  const uploadingRef = useRef<boolean>(false);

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
    if (!scoringEnabled) return;
    postStatus(true, !muted);
  }, [postStatus, muted, scoringEnabled]);
  useEffect(() => {
    return () => {
      // Suppress StrictMode double-invoke cleanup immediately after mount
      const elapsed = Date.now() - mountAtRef.current;
      if (elapsed < JUDGE_STATUS_DEDUP_MS) return;
      if (lastStatusRef.current?.evaluating) {
        postStatus(false, !mutedRef.current);
      }
    };
  }, [postStatus]);

  const uploadAudio = useCallback(async (blob: Blob) => {
    setUploadProgress(0);
    try {
      if (uploadingRef.current) return; // prevent concurrent uploads
      if (!blob || blob.size === 0) {
        setAudioError("No audio captured (muted or empty session). Skipping upload.");
        return;
      }
      uploadingRef.current = true;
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
    finally {
      uploadingRef.current = false;
    }
  }, [eventId, perfId, onAudioPathChange]);

  const startRecording = useCallback(async () => {
    setAudioError(null);
    try {
      if (startingRef.current) return;
      startingRef.current = true;
      if (mediaRecRef.current && mediaRecRef.current.state === 'recording') return;
      // Choose a valid (live) stream: reuse shared if possible, otherwise request a new one
      const hasLiveAudio = (st: MediaStream | null | undefined) => !!st && st.getAudioTracks().some((t) => t.readyState === "live");
      let s: MediaStream | null = hasLiveAudio(micStream) ? micStream! : null;
      let shared = !!s;
      if (!s) {
        s = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            noiseSuppression: true,
            echoCancellation: true,
            autoGainControl: true,
          } as MediaTrackConstraints,
        });
        shared = false;
      }
      // Ensure audio tracks are enabled
      try { s.getAudioTracks().forEach((t) => (t.enabled = true)); } catch { /* ignore */ }
      // Setup WebAudio graph: mic -> gain -> analyser & destination (MediaStream)
      try {
        const AC: any = (window as any).AudioContext || (window as any).webkitAudioContext;
        const ctx: AudioContext | null = audioCtxRef.current ?? (AC ? new AC() : null);
        if (ctx) {
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(s);
          const gain = ctx.createGain();
          const analyser = ctx.createAnalyser();
          const dest = ctx.createMediaStreamDestination();
          // Try to resume context if suspended (autoplay policies)
          try { if ((ctx as any).state === "suspended") { await (ctx as any).resume(); } } catch { /* ignore */ }
          // If still suspended (no gesture), ask user to enable and postpone recorder start
          if ((ctx as any).state !== 'running') {
            setNeedsGesture(true);
            return;
          }
          // Wire graph
          try {
            src.connect(gain);
            gain.connect(analyser);
            gain.connect(dest);
            // Keep the graph active in some browsers by connecting to destination via zero-gain node (inaudible)
            const keepAlive = ctx.createGain();
            keepAlive.gain.value = 0;
            gain.connect(keepAlive);
            keepAlive.connect(ctx.destination);
            keepAliveGainRef.current = keepAlive;
          } catch { /* ignore */ }
          // Store refs
          gainRef.current = gain;
          destNodeRef.current = dest;
          // Apply initial mute state immediately to the gain node (covers case when user muted before recording started)
          try {
            gain.gain.value = mutedRef.current ? 0 : 1;
          } catch { /* ignore */ }
          // VU settings
          analyser.fftSize = 2048;
          analyser.smoothingTimeConstant = 0.85;
          analyserRef.current = analyser;
          const data = new Uint8Array(analyser.fftSize);
          const tick = () => {
            if (!analyserRef.current) return;
            analyserRef.current.getByteTimeDomainData(data);
            // Compute RMS amplitude for a more stable VU
            let sum = 0;
            for (let i = 0; i < data.length; i++) {
              const v = (data[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / data.length);
            const next = Math.max(0, Math.min(1, rms * 2));
            setVu((prev) => prev * 0.8 + next * 0.2);
            vuRafRef.current = window.requestAnimationFrame(tick);
          };
          if (vuRafRef.current) window.cancelAnimationFrame(vuRafRef.current);
          vuRafRef.current = window.requestAnimationFrame(tick);
        }
      } catch {
        // Ignore analyser errors
      }
      // Pick MIME per browser: Chrome/Edge/Firefox -> WebM/Opus; Safari -> AAC/MP4
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const isSafari = /Safari\//.test(ua) && !/Chrome\//.test(ua) && !/CriOS\//.test(ua) && !/Android/.test(ua);
      const preferred: string[] = isSafari
        ? [
            "audio/mp4;codecs=aac",
            "audio/mp4",
            "audio/webm;codecs=opus",
            "audio/webm",
          ]
        : [
            "audio/webm;codecs=opus",
            "audio/webm",
            "audio/mp4;codecs=aac",
            "audio/mp4",
          ];
      const mime = preferred.find((m) => (window as any).MediaRecorder?.isTypeSupported?.(m)) || (isSafari ? "audio/mp4" : "audio/webm");
      // Prefer processed stream (GainNode-controlled) whenever available; fallback to raw mic only if destination is missing
      const canProcess = !!destNodeRef.current;
      const recStream: MediaStream = canProcess ? (destNodeRef.current as MediaStreamAudioDestinationNode).stream : s;
      useProcessedRef.current = canProcess;
      const mr: MediaRecorder = new MediaRecorder(recStream, { mimeType: mime, audioBitsPerSecond: 96000 });
      recStreamRef.current = recStream;
      audioChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        // Always collect chunks to avoid empty blobs on stop; when muted, chunks encode silence via GainNode
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        // Some browsers dispatch the final dataavailable slightly after stop.
        // Retry a few times before finalizing to avoid zero-size blobs.
        const finalize = (attempt: number = 0) => {
          if (audioChunksRef.current.length === 0 && attempt < 10) {
            window.setTimeout(() => finalize(attempt + 1), 50);
            return;
          }
          const blob = new Blob(audioChunksRef.current, { type: mime });
          const url = URL.createObjectURL(blob);
          setAudioUrl(url);
          if (!uploadedPathRef.current) {
            void uploadAudio(blob);
          }
          // Only stop local tracks; keep shared stream alive across performances
          if (!shared) {
            s.getTracks().forEach((t) => t.stop());
          }
          // Stop VU meter and close audio context
          if (vuRafRef.current) {
            window.cancelAnimationFrame(vuRafRef.current);
            vuRafRef.current = null;
          }
          try { analyserRef.current = null; } catch {}
          try { gainRef.current = null; } catch {}
          try { destNodeRef.current = null; } catch {}
          try { audioCtxRef.current?.close(); } catch {}
          audioCtxRef.current = null;
          setVu(0);
        };
        finalize();
      };
      // Use short timeslice so we always receive at least one dataavailable chunk before stopping
      mr.start(300);
      mediaRecRef.current = mr;
      setRecording(true);
      setNeedsGesture(false);
      setRecordSec(0);
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
      // Keep tracks enabled; muting is handled via GainNode so recorder continues to emit data
      try { recStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = true)); } catch { /* ignore */ }
      // Also attempt to resume AudioContext ASAP in case browser required gesture
      void resumeAudioContext();
    } catch (e) {
      setAudioError(e instanceof Error ? e.message : "Failed to start recording");
    } finally {
      startingRef.current = false;
    }
  }, [uploadAudio]);

  // Apply mute by changing gain to 0/1 on the audio graph; recording continues with silence when muted
  useEffect(() => {
    const ctx = audioCtxRef.current;
    const g = gainRef.current;
    if (!ctx || !g) return;
    try { if ((ctx as any).state === "suspended") { (ctx as any).resume?.(); } } catch { /* ignore */ }
    try {
      const t = (ctx as any).currentTime || 0;
      // Fast, click-free transition
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(muted ? 0 : 1, t, 0.01);
    } catch { /* ignore */ }
    // Keep MediaStream tracks enabled at all times; muting is applied via GainNode
    try { recStreamRef.current?.getAudioTracks().forEach((tr) => (tr.enabled = true)); } catch { /* ignore */ }
  }, [muted]);

  const stopRecordingInternal = useCallback(() => {
    const mr = mediaRecRef.current;
    if (mr && mr.state !== "inactive") {
      try { mr.requestData(); } catch { /* ignore */ }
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
    firstMountAtRef.current = Date.now();
    void startRecording();
    // One-time user-interaction fallback to resume AudioContext if browser policy requires it
    const resumeOnTap = async () => {
      try {
        const ctx = audioCtxRef.current;
        if (ctx && (ctx as any).state === "suspended") {
          await (ctx as any).resume();
        }
      } catch { /* ignore */ }
    };
    window.addEventListener('click', resumeOnTap, { capture: true, once: true } as any);
    return () => {
      // Avoid stopping the recorder during React StrictMode's intentional re-mount in dev
      // Skip cleanup if unmounted very shortly after first mount (simulated cycle)
      if (Date.now() - firstMountAtRef.current < 2000) {
        return;
      }
      try { stopRecordingInternal(); } catch { /* ignore */ }
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      try { window.removeEventListener('click', resumeOnTap as any, { capture: true } as any); } catch { /* ignore */ }
    };
    // Intentionally run only on mount/unmount. ScoringView is re-mounted per mode/perf.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        {scoringEnabled && (
          <>
            <div style={{ marginBottom: 12 }}>
              <ScoreTimeline
                points={scorePoints}
                nowSec={recordSec}
                currentValue={displayValue}
                initial={50}
                smoothing={0.0}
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
                disabled={!scoringEnabled}
              />
              <div className={styles.valueBox}>{sliderValue}</div>
            </div>
            <div className={styles.hint}>Drag the slider to send samples in real time.</div>
          </>
        )}

        <div className={styles.audioSection}>
          {needsGesture && (
            <div className={styles.notice} role="status" aria-live="polite" style={{ marginBottom: 8 }}>
              Please click to enable audio processing. <button className={styles.linkBtn} onClick={async () => { await resumeAudioContext(); await startRecording(); }}>Enable audio</button>
            </div>
          )}
          <div className={styles.controlsRow}>
            <button
              className={muted ? styles.btnDanger : styles.btn}
              onClick={async () => { await resumeAudioContext(); setMuted((m) => !m); }}
              disabled={!perfId}
            >{muted ? "MICROPHONE MUTED" : "MICROPHONE ON"}</button>
            <button className={styles.btn} onClick={onPingHost} disabled={!perfId}>Notify host</button>
            {recording && <span className={styles.recIndicator}>● REC</span>}
            {recording && (
              <span className={styles.timer}>
                {Math.floor(recordSec / 60).toString().padStart(2, "0")}:{(recordSec % 60).toString().padStart(2, "0")}
              </span>
            )}
            <div className={styles.micStatus}>
              <span className={`${styles.micLabel} ${muted ? styles.micLabelMuted : ""}`}>{muted ? "MICROPHONE MUTED" : "MICROPHONE ON"}</span>
              <div className={styles.vu}>
                <div className={`${styles.vuFill} ${muted ? styles.vuFillMuted : ""}`} style={{ width: `${muted ? 0 : Math.round(vu * 100)}%` }} />
              </div>
            </div>
            {!scoringEnabled && (
              <button className={styles.btnDanger} onClick={() => setExitOpen(true)} disabled={!perfId}>Exit Evaluation</button>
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

        {/* Exit confirmation prompt for final score */}
        {exitOpen && (
          <div className={styles.overlay}>
            <div className={styles.countdownBox} style={{ maxWidth: 420 }}>
              <div className={styles.countdownLabel}>Manual Input</div>
              <div style={{ marginTop: 10, color: 'var(--text)' }}>
                Based on the performance graphical information, your score is <strong>{avgAll}</strong>.
              </div>
              <div style={{ marginTop: 8, color: 'var(--muted)', fontSize: 13 }}>You may accept this score or enter your own.</div>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 8, marginTop: 12, alignItems: 'center' }}>
                <input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Manual score (0-100)"
                  value={customScore}
                  onChange={(e) => setCustomScore(e.target.value)}
                  className={styles.valueBox}
                />
                <button
                  className={styles.btnDanger}
                  disabled={customScore.trim() === '' || !Number.isFinite(Number(customScore))}
                  onClick={() => {
                    const s = customScore.trim();
                    if (s === '') return;
                    const n = Number(s);
                    if (!Number.isFinite(n)) return;
                    applyExit(n, true);
                  }}
                >Submit</button>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button className={styles.btn} onClick={() => applyExit(avgAll, false)}>Use Suggestion</button>
                <button className={styles.btn} onClick={() => setExitOpen(false)}>Cancel</button>
              </div>
            </div>
          </div>
        )}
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

  type Mode = "waiting" | "countdown" | "scoring" | "commenting" | "summary";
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
      // When a performance is actively In Progress, always go to scoring/countdown.
      // Do not auto-redirect to Summary based on previous local flags to avoid premature stop.
      const startedAtMs = toMillis((inProg as Performance).startedAt);
      const nowSkewed = Date.now() + skewRef.current;
      // Countdown strictly to startedAt (no artificial delay)
      const leftMs = startedAtMs ? Math.max(0, startedAtMs - nowSkewed) : 0;
      setActivePerfId(inProg.id);
      lastScoredPerfIdRef.current = inProg.id;
      try {
        if (typeof window !== "undefined") sessionStorage.setItem(storageKey, inProg.id);
      } catch {
      }
      const scoringEnabled = (inProg as any).scoringEnabled !== false;
      if (!scoringEnabled) {
        setMode("commenting");
        setCountdownMs(0);
      } else if (leftMs > 0) {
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
  const [usedManual, setUsedManual] = useState<boolean>(false);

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
      // Always submit judge's chosen score (manual or suggestion); fallback to LocalStorage after reload
      let chosenScore: number | null = (typeof lastScore === 'number' ? lastScore : null);
      try {
        if ((chosenScore === null || !Number.isFinite(chosenScore)) && typeof window !== 'undefined') {
          const raw = window.localStorage.getItem(`judge:finalChoice:${eventId}:${perfId}`);
          if (raw) {
            const o = JSON.parse(raw) as any;
            if (typeof o.score === 'number' && Number.isFinite(o.score)) chosenScore = o.score;
          }
        }
      } catch { /* ignore */ }
      const body: ScoreSubmitRequest = (typeof chosenScore === 'number')
        ? { items: [{ categoryId: assignedCategory.id, score: Math.max(0, Math.min(100, Math.round(chosenScore))) }] }
        : {};
      if (withAudio && audioPath) {
        body.audio = {path: audioPath};
      }
      await submitPerformanceScores(eventId, perfId, body);
      submittedSetRef.current.add(key);
      setSubmitOk(true);
      // Mark completed only after audio submit succeeds (withAudio path)
      if (withAudio) {
        try {
          if (typeof window !== "undefined") {
            window.localStorage.setItem(`judge:completed:${eventId}:${perfId}`, "1");
          }
        } catch { /* ignore */ }
      }
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : "Failed to submit score");
    } finally {
      setSubmitBusy(false);
    }
  }, [assignedCategory, eventId, keyFor, usedManual, lastScore]);

  // Autosave numeric score removed: evaluation totals are computed from per-second samples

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

  // Keep SummaryView visible until user navigates away (no auto-return)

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

        {/* Early microphone permission prompt on the home screen (only in waiting mode) */}
        {!micReady && mode === "waiting" && (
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

        {(mode === "scoring" || mode === "commenting") && activePerf && (
          <div
            // Override primary accent locally so ScoreTimeline (and related accents) use host-assigned category color
            style={assignedCategory?.color ? ({ ['--primary' as any]: assignedCategory.color } as any) : undefined}
          >
            <ScoringView
              key={`${activePerfId || '-'}`}
              eventId={eventId}
              perfId={activePerf.id}
              perfName={activePerf.name || 'Active performance'}
              onFinalScoreChange={setLastScore}
              onFinalUsedManual={setUsedManual}
              onAudioPathChange={setLastAudioPath}
              micStream={micStreamRef.current}
              scoringEnabled={mode === 'scoring'}
              clockSkewMs={skewRef.current}
              onExit={() => setMode('summary')}
            />
          </div>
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