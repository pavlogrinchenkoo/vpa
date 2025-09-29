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
  type SamplePoint,
  submitPerformanceScores,
  type ScoreSubmitRequest,
  getAudioUploadUrl,
  deleteAudio,
  postJudgeStatus,
  postJudgePing,
} from "@/api/events.request";
import {getMe, type UserProfile} from "@/api/users.request";
import Badge from "@/components/ui/Badge";
import ScoreTimeline, {type ScorePoint} from "@/components/widgets/ScoreTimeline/ScoreTimeline";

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

export default function JudgePage() {
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";
  const router = useRouter();
  const storageKey = useMemo(() => `judge:lastPerf:${eventId}`, [eventId]);
  const [me, setMe] = useState<UserProfile | null>(null);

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

  const [activePerfId, setActivePerfId] = useState<string | null>(null);
  const lastScoredPerfIdRef = useRef<string | null>(null);
  const firstSampleLoggedRef = useRef<boolean>(false);

  const [countdownMs, setCountdownMs] = useState<number>(0);
  const timerRef = useRef<number | null>(null);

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
      if (mode !== "scoring") {
        firstSampleLoggedRef.current = false;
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
        window.setTimeout(() => {
          try {
            if (typeof window !== "undefined") sessionStorage.removeItem(storageKey);
          } catch {
          }
          setMode("waiting");
        }, 2500);
        setActivePerfId(null);
        return;
      }
    }
    setMode("waiting");
  }, [activePerfId, setSkew, storageKey, mode]);

  useEffect(() => {
    if (mode !== "countdown") {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    const tick = () => {
      const ms = Math.max(0, countdownMs - 250);
      setCountdownMs(ms);
      if (ms <= 0 && timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
        setMode("scoring");
      }
    };
    timerRef.current = window.setInterval(tick, 250);
    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [mode, countdownMs]);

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

  const [sliderValue, setSliderValue] = useState<number>(50);
  // Value shown on the chart cursor; updates only on release
  const [displayValue, setDisplayValue] = useState<number>(50);
  const sendTimerRef = useRef<number | null>(null);
  const queueRef = useRef<SamplePoint[]>([]);
  const lastSentValueRef = useRef<number | null>(null);

  const flushQueue = useCallback(async () => {
    if (!activePerfId || queueRef.current.length === 0) return;
    const chunk = queueRef.current.slice();
    queueRef.current = [];
    try {
      await postSamples(eventId, activePerfId, chunk);
      if (chunk.length > 0) lastSentValueRef.current = chunk[chunk.length - 1].v;
    } catch {
    }
  }, [eventId, activePerfId]);

  const scheduleFlush = useCallback(() => {
    if (sendTimerRef.current) return;
    sendTimerRef.current = window.setTimeout(async () => {
      sendTimerRef.current = null;
      await flushQueue();
    }, 250);
  }, [flushQueue]);

  const onSliderChange = useCallback((v: number) => {
    // Only move the slider; graph updates on release
    setSliderValue(v);
  }, []);

  const sendSingleSample = useCallback(async () => {
    if (mode !== "scoring" || !activePerfId) return;
    const now = Date.now();
    if (scoringStartRef.current === null) scoringStartRef.current = now;
    const tSec = Math.max(0, Math.floor((now - scoringStartRef.current) / 1000));
    const s = {t: now, v: sliderValue};
    try {
      await postSamples(eventId, activePerfId, s);
      lastSentValueRef.current = s.v;
      if (!firstSampleLoggedRef.current) firstSampleLoggedRef.current = true;
      // Update chart only after successful send
      setDisplayValue(sliderValue);
      setScorePoints((pts) => {
        const last = pts[pts.length - 1];
        if (last && last.t === tSec && last.v === s.v) return pts;
        return [...pts, { t: tSec, v: s.v }];
      });
    } catch {
      // ignore transient errors
    }
  }, [mode, activePerfId, sliderValue, eventId]);

  useEffect(() => {
    if (mode !== "scoring" && sendTimerRef.current) {
      window.clearTimeout(sendTimerRef.current);
      sendTimerRef.current = null;
      queueRef.current = [];
    }
  }, [mode]);

  useEffect(() => {
    if (mode === "summary") {
      flushQueue();
    }
  }, [mode, flushQueue]);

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
      const body: ScoreSubmitRequest = {
        items: [{categoryId: assignedCategory.id, score: sliderValue}]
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
  }, [assignedCategory, sliderValue, eventId, keyFor]);

  useEffect(() => {
    if (mode === "summary") {
      void doSubmit(false);
    } else {
      setSubmitOk(false);
      setSubmitError(null);
    }
  }, [mode, doSubmit]);

  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const recordTimerRef = useRef<number | null>(null);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);
  // Judge realtime status throttling
  const lastStatusRef = useRef<{ perfId: string | null; evaluating: boolean; micEnabled: boolean } | null>(null);

  // Post judge status when mode/mute/active performance changes (enter/exit scoring and mic toggle)
  useEffect(() => {
    const perfId = activePerfId;
    const evaluating = mode === "scoring";
    const micEnabled = !muted;
    if (!eventId || !perfId) return;
    const prev = lastStatusRef.current;
    if (prev && prev.perfId === perfId && prev.evaluating === evaluating && prev.micEnabled === micEnabled) return;
    lastStatusRef.current = { perfId, evaluating, micEnabled };
    void postJudgeStatus(eventId, perfId, { evaluating, micEnabled }).catch(() => void 0);
  }, [eventId, activePerfId, mode, muted]);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadedPath, setUploadedPath] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const pingCooldownRef = useRef<number>(0);
  const onPingHost = useCallback(async () => {
    if (!eventId || !activePerfId) return;
    const now = Date.now();
    if (now - pingCooldownRef.current < 2000) return; // 2s cooldown to prevent spam
    pingCooldownRef.current = now;
    try { await postJudgePing(eventId, activePerfId); } catch { /* ignore */ }
  }, [eventId, activePerfId]);

  // Timeline of score over time (in seconds from scoring start)
  const [scorePoints, setScorePoints] = useState<ScorePoint[]>([]);
  const scoringStartRef = useRef<number | null>(null);
  // Initialize scoring timeline on enter/leave scoring
  useEffect(() => {
    if (mode === "scoring") {
      if (scoringStartRef.current === null) scoringStartRef.current = Date.now();
    } else {
      scoringStartRef.current = null;
      setScorePoints([]);
    }
  }, [mode]);

  const clearAudioState = useCallback(() => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioBlob(null);
    setAudioUrl(null);
    setUploadedPath(null);
    setUploadProgress(0);
  }, [audioUrl]);

  const stopRecordingInternal = useCallback(() => {
    const mr = mediaRecRef.current;
    if (mr && mr.state !== "inactive") {
      try {
        mr.stop();
      } catch {
      }
    }
    setRecording(false);
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  }, []);

  const stopRecording = useCallback(() => {
    stopRecordingInternal();
  }, [stopRecordingInternal]);

  const uploadAudio = useCallback(async (blob: Blob) => {
    if (!eventId || !activePerfId) return;
    setUploadProgress(0);
    try {
      const {url, path} = await getAudioUploadUrl(eventId, activePerfId, blob.type || "audio/webm");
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
  }, [eventId, activePerfId]);


  const startRecording = useCallback(async () => {
    setAudioError(null);
    if (!activePerfId) {
      setAudioError("No active performance.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          noiseSuppression: true,
          echoCancellation: true,
          autoGainControl: true,
          sampleRate: 16000,
        } as MediaTrackConstraints,
      });
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
      const mr = new MediaRecorder(stream, {mimeType: mime, audioBitsPerSecond: 16000});
      audioChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0 && !mutedRef.current) audioChunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        const blob = new Blob(audioChunksRef.current, {type: mime});
        setAudioBlob(blob);
        const url = URL.createObjectURL(blob);
        setAudioUrl(url);
        // auto-upload after stop
        void uploadAudio(blob);
        // stop input tracks
        stream.getTracks().forEach((t) => t.stop());
      };
      // Larger timeslice reduces chunk overhead a bit
      mr.start(3000);
      mediaRecRef.current = mr;
      setRecording(true);
      setRecordSec(0);
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSec((s) => s + 1);
      }, 1000);
    } catch (e) {
      setAudioError(e instanceof Error ? e.message : "Failed to start recording");
    }
  }, [activePerfId, uploadAudio]);

  const deleteRecording = useCallback(async () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(null);
    setAudioBlob(null);
    setRecordSec(0);
    if (uploadedPath) {
      try {
        const perfId = lastScoredPerfIdRef.current || activePerfId;
        if (perfId) await deleteAudio(eventId, perfId, uploadedPath);
      } catch {
      }
      setUploadedPath(null);
      setUploadProgress(0);
    }
  }, [audioUrl, uploadedPath, eventId, activePerfId]);

  const playRecording = useCallback(() => {
    if (!audioUrl) return;
    const a = new Audio(audioUrl);
    a.play().catch(() => {
    });
  }, [audioUrl]);

  useEffect(() => {
    if (recording && mode !== "scoring") {
      stopRecordingInternal();
    }
  }, [recording, mode, stopRecordingInternal]);

  // Auto-start continuous recording when scoring begins; cannot stop manually, only mute
  useEffect(() => {
    if (mode === "scoring" && !recording && !mediaRecRef.current) {
      void startRecording();
    }
  }, [mode, recording, startRecording]);

  useEffect(() => {
    if (mode === "summary" && uploadedPath) {
      void doSubmit(true, uploadedPath);
    }
  }, [mode, uploadedPath, doSubmit]);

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

        {mode === "waiting" && (
          <section className={`${styles.waiting} ${styles.section}`}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Performances</h2>
            </div>
            <div className={styles.sectionBody}>
              <ul className={styles.list}>
                {vm.performances.map((p) => (
                  <li key={p.id} className={styles.item}>
                    <span className={styles.perfName}>{p.name}</span>
                    <Badge label={p.status}/>
                  </li>
                ))}
              </ul>
              {vm.performances.length === 0 && <div className={styles.placeholder}>No performances</div>}
            </div>
          </section>
        )}

        {mode === "countdown" && (
          <div className={styles.overlay}>
            <div className={styles.countdownBox}>
              <div className={styles.countdownLabel}>Scoring starts in</div>
              <div className={styles.countdownValue}>{Math.ceil(Math.max(0, countdownMs) / 1000)}</div>
            </div>
          </div>
        )}

        {mode === "scoring" && (
          <section className={`${styles.scoring} ${styles.section}`}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>{activePerf?.name || "Active performance"}</h2>
            </div>
            <div className={styles.sectionBody}>
              <div style={{marginBottom: 12}}>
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
                  onMouseUp={() => {
                    void sendSingleSample();
                  }}
                  onTouchEnd={() => {
                    void sendSingleSample();
                  }}
                  onKeyUp={() => {
                    void sendSingleSample();
                  }}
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
                    disabled={!activePerfId}
                  >{muted ? "Unmute microphone" : "Mute microphone"}</button>
                  <button
                    className={styles.btn}
                    onClick={onPingHost}
                    disabled={!activePerfId}
                  >Notify host</button>
                  {recording && <span className={styles.recIndicator}>● REC</span>}
                  {recording && (
                    <span className={styles.timer}>
                      {Math.floor(recordSec / 60).toString().padStart(2, "0")}:{(recordSec % 60).toString().padStart(2, "0")}
                    </span>
                  )}
                </div>
                {uploadProgress > 0 && (
                  <div className={styles.progressBar}>
                    <div className={styles.progressInner} style={{width: `${uploadProgress}%`}}/>
                  </div>
                )}
                {uploadedPath && <div className={styles.audioStatus}>Uploaded: <code>{uploadedPath}</code></div>}
                {audioError && <div className={styles.error}>Audio error: {audioError}</div>}
              </div>
            </div>
          </section>
        )}

        {mode === "summary" && (
          <div className={styles.summaryWrap}>
            <div className={styles.summaryBanner}>
              Session
              finished{submitBusy ? " — submitting..." : submitOk ? " — score saved" : submitError ? ` — ${submitError}` : ""}
            </div>
            {!uploadedPath && <div className={styles.warning}>No audio was attached.</div>}
            <button className={styles.btn} onClick={() => setMode("waiting")}>Back</button>
          </div>
        )}

        {streamState.error && <div className={styles.error}>Stream error: {streamState.error}</div>}
      </div>
    </Protected>
  );
}