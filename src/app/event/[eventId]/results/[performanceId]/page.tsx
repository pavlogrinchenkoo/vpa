"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_COLOR } from "@/lib/colorPalette";
import { useParams, useRouter } from "next/navigation";
import styles from "./page.module.scss";
import {
  getParticipantSummary,
  getParticipantTimeline,
  type ParticipantSummaryResponse,
  type ParticipantTimelineResponse,
  getEvent,
} from "@/api/events.request";
import Badge from "@/components/ui/Badge";
import ScoreTimeline from "@/components/widgets/ScoreTimeline/ScoreTimeline";

const tokenKey = (eventId: string, performanceId: string) =>
  `participant:${eventId}:${performanceId}:token`;

export default function ResultsPackagePage() {
  const params = useParams<{ eventId: string; performanceId: string }>();
  const router = useRouter();
  const eventId = (params?.eventId as string) || "";
  const performanceId = (params?.performanceId as string) || "";

  const [summary, setSummary] = useState<ParticipantSummaryResponse | null>(null);
  const [timeline, setTimeline] = useState<ParticipantTimelineResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());
  const [selectedJudge, setSelectedJudge] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [nowT, setNowT] = useState(0);
  const rafRef = useRef<number | null>(null);
  const jsClockAnchor = useRef<{ startedAtMs: number; baseNow: number } | null>(null);
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const [unsupportedAudio, setUnsupportedAudio] = useState<Record<string, boolean>>({});
  const [snapRev, setSnapRev] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const scrubWasPlayingRef = useRef(false);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);
  const [videoMuted, setVideoMuted] = useState(true);
  const refreshOnceRef = useRef(false);
  // Judge meta for labels: category name by judgeId, and judge email by judgeId
  const [categoryNameByJudgeId, setCategoryNameByJudgeId] = useState<Record<string, string>>({});
  const [judgeEmailById, setJudgeEmailById] = useState<Record<string, string>>({});

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        setLoading(true);
        const token = sessionStorage.getItem(tokenKey(eventId, performanceId));
        if (!token) {
          router.replace(
            `/event/${encodeURIComponent(eventId)}/participant?perf=${encodeURIComponent(performanceId)}&reauth=1`
          );
          return;
        }
        const [s, t] = await Promise.all([
          getParticipantSummary(eventId, performanceId, token),
          getParticipantTimeline(eventId, performanceId, token),
        ]);
        if (!mounted) return;
        setSummary(s);
        setTimeline(t);
      } catch (e: any) {
        const code = String(e?.code || "").toLowerCase();
        const status = Number(e?.status || 0);
        if (status === 401 || code === "expired_token") {
          try {
            sessionStorage.removeItem(tokenKey(eventId, performanceId));
          } catch {}
          router.replace(
            `/event/${encodeURIComponent(eventId)}/participant?perf=${encodeURIComponent(performanceId)}&reauth=1`
          );
          return;
        }
        if (code === "not_released") setError("Results are not released yet.");
        else if (code === "not_evaluated") setError("This performance has not been evaluated yet.");
        else setError("Failed to load results.");
      } finally {
        if (mounted) setLoading(false);
      }
    }
    if (eventId && performanceId) load();
    return () => {
      mounted = false;
    };
  }, [eventId, performanceId, router]);

  const hasVideo = useMemo(() => !!timeline?.timeline.videoUrl, [timeline]);
  const durationSec = useMemo(
    () => Math.max(1, Math.floor((timeline?.timeline.durationMs || 0) / 1000)),
    [timeline]
  );

  function getOffsetMs(judgeId: string) {
    const j = timeline?.judges.find((x) => x.judgeId === judgeId);
    return j?.audio?.offsetMs ?? 0;
  }

  function guessMime(url: string | null | undefined) {
    if (!url) return null;
    try {
      const u = new URL(url);
      const m = /\/o\/([^?]+)/.exec(u.pathname);
      const path = decodeURIComponent(m ? m[1] : "");
      const lower = path.toLowerCase();
      if (lower.endsWith(".webm")) return "audio/webm";
      if (lower.endsWith(".ogg") || lower.endsWith(".oga")) return "audio/ogg";
      if (lower.endsWith(".mp3")) return "audio/mpeg";
      if (lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4";
      return null;
    } catch {
      return null;
    }
  }

  function canPlay(mime: string | null) {
    if (!mime) return true;
    const a = document.createElement("audio");
    return a.canPlayType(mime) !== "";
  }

  useEffect(() => {
    if (!timeline) return;
    const vis: Record<string, boolean> = {};
    timeline.judges.forEach((j) => (vis[j.judgeId] = true));
    setVisible(vis);
    const firstWithAudio = timeline.judges.find((j) => !!j.audio?.audioUrl)?.judgeId || null;
    if (firstWithAudio) setSelectedJudge(firstWithAudio);
    const uns: Record<string, boolean> = {};
    timeline.judges.forEach((j) => (uns[j.judgeId] = !canPlay(guessMime(j.audio?.audioUrl))));
    setUnsupportedAudio(uns);
  }, [timeline]);

  // Map judgeId -> categoryName from summary
  useEffect(() => {
    if (!summary) return;
    const map: Record<string, string> = {};
    (summary.categories || []).forEach((c) => {
      if (c.judgeId) map[c.judgeId] = c.categoryName;
    });
    setCategoryNameByJudgeId(map);
  }, [summary]);

  // Fetch judge emails from event categories (judgeEmail) to display after category name
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const ev = await getEvent(eventId);
        if (!mounted) return;
        const map: Record<string, string> = {};
        (ev.categories || []).forEach((c) => {
          if (c.judgeId && c.judgeEmail) map[c.judgeId] = c.judgeEmail;
        });
        setJudgeEmailById(map);
      } catch {
        // ignore; will fallback to displayName
      }
    })();
    return () => { mounted = false; };
  }, [eventId]);

  useEffect(() => {
    if (!timeline || !hasVideo) return;
    const v = videoRef.current;
    const startTs = Number(timeline.timeline.videoStartTs || 0);
    const onPlay = () => {
      setPlaying(true);
      if (selectedJudge) playSelectedAudio();
      if (v) jsClockAnchor.current = { startedAtMs: Date.now(), baseNow: Math.max(0, (v.currentTime || 0) - startTs) };
    };
    const onPause = () => {
      // If video paused because it reached its own end, do not stop master playback
      const vd = v && Number.isFinite(v.duration) ? v.duration : null;
      const nearEnd = !!(v && vd !== null && (v.currentTime || 0) >= (vd as number) - 0.02);
      if (nearEnd) return;
      setPlaying(false);
      pauseAllAudio();
    };
    const onTime = () => {
      if (!v) return;
      const t = Math.max(0, (v.currentTime || 0) - startTs);
      setNowT(t);
      syncAudioToTime(t);
    };
    const onSeek = () => {
      if (!v) return;
      const t = Math.max(0, (v.currentTime || 0) - startTs);
      setNowT(t);
      syncAudioToTime(t);
      setSnapRev((r) => r + 1);
    };
    const onEnded = () => {
      // Do nothing: keep master timeline running; audio continues.
      // Video will stay at end frame until master window finishes or user seeks back.
    };
    const onMeta = () => {
      if (!v) return;
      setVideoDuration(Number.isFinite(v.duration) ? v.duration : null);
    };
    v?.addEventListener("play", onPlay);
    v?.addEventListener("pause", onPause);
    v?.addEventListener("timeupdate", onTime);
    v?.addEventListener("seeked", onSeek);
    v?.addEventListener("seeking", onSeek);
    v?.addEventListener("ended", onEnded);
    v?.addEventListener("loadedmetadata", onMeta);
    if (v && Number.isFinite(v.duration)) setVideoDuration(v.duration);
    return () => {
      v?.removeEventListener("play", onPlay);
      v?.removeEventListener("pause", onPause);
      v?.removeEventListener("timeupdate", onTime);
      v?.removeEventListener("seeked", onSeek);
      v?.removeEventListener("seeking", onSeek);
      v?.removeEventListener("ended", onEnded);
      v?.removeEventListener("loadedmetadata", onMeta);
    };
  }, [timeline, hasVideo, selectedJudge]);

  // Master clock driving audio-only or after video end. Do not force video currentTime during normal playback.
  useEffect(() => {
    if (!timeline) return;
    if (!playing) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      return;
    }
    if (!jsClockAnchor.current) { jsClockAnchor.current = { startedAtMs: Date.now(), baseNow: nowT }; }

    // If we have video and we are within its media range and not scrubbing, rely on native video clock (timeupdate)
    if (hasVideo && videoRef.current) {
      const v = videoRef.current;
      const startTs = Number(timeline?.timeline.videoStartTs || 0);
      const target = startTs + nowT;
      const vd = Number.isFinite(v.duration) ? v.duration : null;
      const withinVideo = vd !== null && target <= vd - 0.01;
      if (withinVideo && !scrubbing) {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
        return;
      }
    }
    const loop = () => {
      const a = jsClockAnchor.current;
      if (a) {
        const t = a.baseNow + (Date.now() - a.startedAtMs) / 1000;
        const clamped = Math.min(durationSec, Math.max(0, t));
        setNowT(clamped);
        syncAudioToTime(clamped);
        if (clamped >= durationSec - 0.01) {
          setPlaying(false);
          pauseAllAudio();
          if (hasVideo && videoRef.current) {
            try { videoRef.current.pause(); } catch {}
          }
          if (rafRef.current) cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
          return;
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [timeline, hasVideo, playing, nowT, durationSec, scrubbing]);

  function setMasterTime(t: number) {
    const clamped = Math.min(durationSec, Math.max(0, t));
    setNowT(clamped);
    syncAudioToTime(clamped);
    if (hasVideo && videoRef.current) {
      const v = videoRef.current;
      const startTs = Number(timeline?.timeline.videoStartTs || 0);
      const target = startTs + clamped;
      const vd = Number.isFinite(v.duration) ? v.duration : null;
      if (vd === null || target <= vd - 0.02) {
        try { v.currentTime = target; } catch {}
      }
    }
  }

  function playMaster() {
    setPlaying(true);
    jsClockAnchor.current = { startedAtMs: Date.now(), baseNow: nowT };
    if (hasVideo && videoRef.current) {
      const v = videoRef.current;
      const startTs = Number(timeline?.timeline.videoStartTs || 0);
      const target = startTs + nowT;
      const vd = Number.isFinite(v.duration) ? v.duration : null;
      if (vd === null || target <= vd - 0.02) {
        try { v.currentTime = target; } catch {}
        try { void v.play(); } catch {}
      } else {
        try { v.pause(); } catch {}
      }
    }
    if (selectedJudge) playSelectedAudio();
  }

  function pauseMaster() {
    setPlaying(false);
    pauseAllAudio();
    if (videoRef.current) {
      try { videoRef.current.pause(); } catch {}
    }
  }

  // Switch judge audio instantly during playback (only when selection changes)
  useEffect(() => {
    if (!timeline) return;
    pauseAllAudio();
    if (!selectedJudge) return;
    const a = audioRefs.current.get(selectedJudge);
    const desired = Math.max(0, nowT - getOffsetMs(selectedJudge) / 1000);
    if (a) {
      try {
        if (Math.abs(desired - (a.currentTime || 0)) > 0.05) a.currentTime = desired;
        if (a.readyState === 0) a.load();
        if (playing) a.play();
      } catch {}
    }
  }, [selectedJudge, timeline]);

  function pauseAllAudio() {
    audioRefs.current.forEach((a) => {
      try {
        a.pause();
      } catch {}
    });
  }

  function playSelectedAudio() {
    if (!selectedJudge) return;
    const a = audioRefs.current.get(selectedJudge);
    if (!a) return;
    const startTs = Number(timeline?.timeline.videoStartTs || 0);
    const t = hasVideo && videoRef.current ? Math.max(0, (videoRef.current.currentTime || 0) - startTs) : nowT;
    const desired = Math.max(0, t - getOffsetMs(selectedJudge) / 1000);
    try {
      if (Math.abs(desired - (a.currentTime || 0)) > 0.05) a.currentTime = desired;
      if (a.readyState === 0) a.load();
      a.play();
    } catch {}
  }

  function syncAudioToTime(t: number) {
    if (!selectedJudge) return;
    const a = audioRefs.current.get(selectedJudge);
    if (!a) return;
    const desired = Math.max(0, t - getOffsetMs(selectedJudge) / 1000);
    if (Math.abs(desired - (a.currentTime || 0)) > 0.2) a.currentTime = desired;
  }

  const series = useMemo(() => {
    if (!timeline) return [];
    const order: string[] = [];
    if (selectedJudge) order.push(selectedJudge);
    timeline.judges.forEach((j) => {
      if (j.judgeId !== selectedJudge && visible[j.judgeId]) order.push(j.judgeId);
    });
    const withSamples = timeline.judges.filter((j) => (j.samples || []).length > 0);
    withSamples.forEach((j) => {
      if (!order.includes(j.judgeId)) order.push(j.judgeId);
    });
    const chosen = Array.from(new Set(order)).slice(0, 2);
    return chosen.map((id) => {
      const j = timeline.judges.find((x) => x.judgeId === id)!;
      return {
        label: j.judgeDisplayName || id,
        color: j.color || DEFAULT_COLOR,
        points: (j.samples || []).map((s) => ({ t: (s.t || 0) / 1000, v: s.v })),
        visible: true,
      };
    });
  }, [timeline, selectedJudge, visible]);

  const headerMeta = useMemo(() => {
    if (!summary) return null;
    const dt = new Date(summary.event.date);
    const dateStr = isNaN(dt.getTime()) ? summary.event.date : dt.toLocaleDateString();
    return {
      title: summary.event.title,
      date: dateStr,
      perf: summary.performance.name,
      cls: summary.performance.classification,
      released: !!summary.performance.released,
    };
  }, [summary]);

  async function refreshTimeline(reason?: string) {
    try {
      const token = sessionStorage.getItem(tokenKey(eventId, performanceId));
      if (!token) return;
      const t = await getParticipantTimeline(eventId, performanceId, token);
      setTimeline(t);
      if (reason) {
        try {
          console.info("Refreshed:", reason);
        } catch {}
      }
    } catch (e: any) {
      const code = String(e?.code || "").toLowerCase();
      const status = Number(e?.status || 0);
      if (status === 401 || code === "expired_token") {
        try {
          sessionStorage.removeItem(tokenKey(eventId, performanceId));
        } catch {}
        router.replace(
          `/event/${encodeURIComponent(eventId)}/participant?perf=${encodeURIComponent(performanceId)}&reauth=1`
        );
      }
    }
  }

  return (
    <div className={styles.page}>
      {headerMeta && (
        <header className={styles.header}>
          <div className={styles.headerLeft}>
            <h1 className={styles.title}>{headerMeta.title}</h1>
            <div className={styles.metaRow}>
              <span className={styles.metaItem}>{headerMeta.date}</span>
              <span className={styles.metaSep} />
              <span className={styles.metaItem}>
                {headerMeta.perf}
                {headerMeta.cls ? ` — ${headerMeta.cls}` : ""}
              </span>
            </div>
          </div>
          <div className={styles.headerRight}>
            {headerMeta.released ? <Badge label="Released" /> : <Badge label="Pending" />}
          </div>
        </header>
      )}

      {loading && <div className={styles.placeholder}>Loading…</div>}
      {error && !loading && <div className={styles.error}>{error}</div>}

      {!loading && !error && summary && (
        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>Scores</h2>
          </div>
          <div className={styles.sectionBody}>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                <tr>
                  <th>Category</th>
                  <th>Judge</th>
                  <th>Weight</th>
                  <th>Score</th>
                  <th>Weighted</th>
                </tr>
                </thead>
                <tbody>
                {summary.categories.map((c) => (
                  <tr key={c.categoryId}>
                    <td className={styles.catCell}>
                      <span className={styles.dot} style={{ backgroundColor: c.color }} />
                      <span className={styles.cellText}>{c.categoryName}</span>
                    </td>
                    <td>{c.judgeDisplayName || "—"}</td>
                    <td>{c.weightDisplay}</td>
                    <td>{c.score ?? "—"}</td>
                    <td>{c.weighted ?? "—"}</td>
                  </tr>
                ))}
                </tbody>
                <tfoot>
                {summary.blocks &&
                  Object.entries(summary.blocks)
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([key, val]) => (
                      <tr key={`blk-${key}`}>
                        <td colSpan={4} className={styles.totalLabel}>
                          {(key || "").replace(/^\w/, (m) => m.toUpperCase())}
                        </td>
                        <td className={styles.totalValue}>{(val ?? 0).toFixed(2)}</td>
                      </tr>
                    ))}
                <tr>
                  <td colSpan={4} className={styles.totalLabel}>
                    Total
                  </td>
                  <td className={styles.totalValue}>{summary.total.toFixed(2)}</td>
                </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </section>
      )}

      {!loading && !error && timeline && (
        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>Playback</h2>
          </div>
          <div className={styles.sectionBody}>
            {timeline.timeline.videoUrl ? (
              <div className={styles.videoWrap}>
                <video
                  ref={videoRef}
                  className={styles.video}
                  src={timeline.timeline.videoUrl}
                  muted={videoMuted}
                  playsInline
                  onClick={() => {
                    const v = videoRef.current;
                    if (!v) return;
                    const next = !v.muted;
                    v.muted = next;
                    setVideoMuted(next);
                  }}
                />
                {/* UI overlay pinned to video area only (not the whole wrap) */}
                <div className={styles.videoUiOverlay} aria-hidden={!hasVideo}>
                  <button
                    type="button"
                    className={styles.muteBtn}
                    aria-label={videoMuted ? "Unmute video" : "Mute video"}
                    onClick={(e) => {
                      e.stopPropagation();
                      const v = videoRef.current;
                      if (!v) return;
                      const next = !videoMuted;
                      v.muted = next;
                      setVideoMuted(next);
                    }}
                  >
                    {videoMuted ? (
                      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                        <path fill="currentColor" d="M16.5 12c0-1.77-.77-3.35-2-4.44v8.88c1.23-1.09 2-2.67 2-4.44zM5 9v6h4l5 5V4L9 9H5zm12.59 3l1.91 1.91-1.41 1.41L16.17 13l-1.91 1.91-1.41-1.41L14.76 11l-1.91-1.91 1.41-1.41L16.17 9l1.91-1.91 1.41 1.41L17.59 11z"/>
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                        <path fill="currentColor" d="M3 9v6h4l5 5V4L7 9H3zm11.5 3c0-1.77-.77-3.35-2-4.44v8.88c1.23-1.09 2-2.67 2-4.44zM14 3.23v2.06c2.89 1 5 3.77 5 6.71s-2.11 5.71-5 6.71v2.06c4.01-1.12 7-4.89 7-8.77s-2.99-7.65-7-8.77z"/>
                      </svg>
                    )}
                  </button>
                </div>
                <div className={styles.playerBox}>
                  <div className={styles.playerTop}>
                    {!playing ? (
                      <button
                        className={styles.btn}
                        onClick={() => {
                          playMaster();
                        }}
                      >
                        Play
                      </button>
                    ) : (
                      <button
                        className={styles.btn}
                        onClick={() => {
                          pauseMaster();
                        }}
                      >
                        Pause
                      </button>
                    )}
                    <div className={styles.time}>
                      {Math.floor(nowT / 60).toString().padStart(2, "0")}:{Math.floor(nowT % 60)
                        .toString()
                        .padStart(2, "0")} / {Math.floor(durationSec / 60).toString().padStart(2, "0")}:{
                        Math.floor(durationSec % 60)
                          .toString()
                          .padStart(2, "0")
                      }
                    </div>
                  </div>
                  <input
                    className={styles.scrubber}
                    type="range"
                    min={0}
                    max={durationSec}
                    step={0.05}
                    value={nowT}
                    onMouseDown={() => {
                      scrubWasPlayingRef.current = playing;
                      if (playing) pauseMaster();
                      setScrubbing(true);
                    }}
                    onTouchStart={() => {
                      scrubWasPlayingRef.current = playing;
                      if (playing) pauseMaster();
                      setScrubbing(true);
                    }}
                    onChange={(e) => {
                      const t = Number(e.target.value);
                      setMasterTime(t);
                      setSnapRev((r) => r + 1);
                    }}
                    onMouseUp={() => {
                      setScrubbing(false);
                      jsClockAnchor.current = { startedAtMs: Date.now(), baseNow: nowT };
                      if (scrubWasPlayingRef.current) playMaster();
                    }}
                    onTouchEnd={() => {
                      setScrubbing(false);
                      jsClockAnchor.current = { startedAtMs: Date.now(), baseNow: nowT };
                      if (scrubWasPlayingRef.current) playMaster();
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className={styles.playerBox}>
                <div className={styles.playerTop}>
                  <div className={styles.placeholderSmall}>No video. Internal timer is used.</div>
                  {!playing ? (
                    <button
                      className={styles.btn}
                      onClick={() => {
                        playMaster();
                      }}
                    >
                      Play
                    </button>
                  ) : (
                    <button
                      className={styles.btn}
                      onClick={() => {
                        pauseMaster();
                      }}
                    >
                      Pause
                    </button>
                  )}
                </div>
                <input
                  className={styles.scrubber}
                  type="range"
                  min={0}
                  max={durationSec}
                  step={0.05}
                  value={nowT}
                  onChange={(e) => {
                    const t = Number(e.target.value);
                    setMasterTime(t);
                    setSnapRev((r) => r + 1);
                  }}
                  onMouseDown={() => {
                    scrubWasPlayingRef.current = playing;
                    if (playing) pauseMaster();
                    setScrubbing(true);
                  }}
                  onTouchStart={() => {
                    scrubWasPlayingRef.current = playing;
                    if (playing) pauseMaster();
                    setScrubbing(true);
                  }}
                  onMouseUp={() => {
                    setScrubbing(false);
                    jsClockAnchor.current = { startedAtMs: Date.now(), baseNow: nowT };
                    if (scrubWasPlayingRef.current) playMaster();
                  }}
                  onTouchEnd={() => {
                    setScrubbing(false);
                    jsClockAnchor.current = { startedAtMs: Date.now(), baseNow: nowT };
                    if (scrubWasPlayingRef.current) playMaster();
                  }}
                />
              </div>
            )}
          </div>
        </section>
      )}

      {!loading && !error && timeline && (
        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>Judges’ audio</h2>
          </div>
          <div className={styles.sectionBody}>
            <div className={styles.judges}>
              {timeline.judges.map((j) => {
                const key = j.judgeId;
                const noAudio = !j.audio?.audioUrl;
                const notSupported = !!unsupportedAudio[j.judgeId];
                const aEl = audioRefs.current.get(key);
                const offsetSec = (j.audio?.offsetMs || 0) / 1000;
                const ended = !!(aEl && isFinite(aEl.duration) && nowT - offsetSec >= aEl.duration - 0.05);
                return (
                  <div
                    key={key}
                    className={[
                      styles.judgeItem,
                      selectedJudge === key ? styles.judgeItemSelected : "",
                      (noAudio || notSupported) ? styles.judgeItemDisabled : "",
                    ].filter(Boolean).join(" ")}
                    onClick={() => {
                      if (noAudio || notSupported) return;
                      setSelectedJudge(key);
                    }}
                    role="button"
                    aria-pressed={selectedJudge === key}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        if (!(noAudio || notSupported)) setSelectedJudge(key);
                      }
                    }}
                  >
                    <div className={styles.judgeHeader}>
                      <span className={styles.dot} style={{ backgroundColor: j.color }} />
                      <span className={styles.judgeName}>
                        {categoryNameByJudgeId[key] || "—"} — {judgeEmailById[key] || j.judgeDisplayName || key}
                      </span>
                      {noAudio && <span className={styles.badgeMuted}>No audio</span>}
                      {!noAudio && notSupported && <span className={styles.badgeInfo}>Unsupported</span>}
                      {!noAudio && ended && <span className={styles.badgeInfo}>Finished</span>}
                    </div>
                    {j.audio?.audioUrl && (
                      <audio
                        ref={(el) => {
                          if (el) audioRefs.current.set(key, el);
                          else audioRefs.current.delete(key);
                        }}
                        preload="auto"
                        crossOrigin="anonymous"
                        playsInline
                        onError={() => {
                          if (!refreshOnceRef.current) {
                            refreshOnceRef.current = true;
                            void refreshTimeline("audio error (maybe expired URL)");
                            setTimeout(() => {
                              refreshOnceRef.current = false;
                            }, 30000);
                          }
                        }}
                      >
                        <source src={j.audio.audioUrl} type={guessMime(j.audio.audioUrl) || undefined} />
                      </audio>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Legend removed per requirements */}
          </div>
        </section>
      )}

      {!loading && !error && timeline && (
        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>Timeline</h2>
          </div>
          <div className={styles.sectionBody}>
            <ScoreTimeline
              series={series}
              nowSec={nowT}
              xMode="time"
              windowSec={120}
              smoothing={0.35}
              snapRev={snapRev}
              title="Score over time"
              hideHeadTime={false}
              hideLegend
            />
          </div>
        </section>
      )}
    </div>
  );
}