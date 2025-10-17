"use client";

import * as React from "react";
import styles from "./ScoreTimeline.module.scss";

export type ScorePoint = { t: number; v: number };

export type SeriesLine = { label: string; color: string; points: ScorePoint[]; visible?: boolean };

type Props = {
  points?: ScorePoint[];
  nowSec?: number;
  currentValue?: number;
  windowSec?: number;
  min?: number;
  max?: number;
  initial?: number;
  smoothing?: number;
  title?: string;
  // When provided, component renders multi-series chart for host
  series?: SeriesLine[];
  // Minimal static mode: hide head, axes, grid, cursor, legend
  minimal?: boolean;
  // X axis mode: 'time' uses moving window, 'normalized' maps x=0..100 across all points
  xMode?: "time" | "normalized" | "absolute";
  // Optional display toggles for full design
  hideYGrid?: boolean;
  hideXTickLabels?: boolean;
  // Hide time text in header (right side)
  hideHeadTime?: boolean;
  // Absolute domain max for x when xMode='absolute'
  xMax?: number;
  // Hide vertical cursor line
  hideCursorLine?: boolean;
  // If true, draw the cursor at current time (nowSec) and reveal lines up to that point (useful for absolute alignment with media timeline)
  cursorAtNow?: boolean;
  // If true, do not animate view window towards nowSec — snap immediately (useful to reflect instant seeks)
  followNowStrict?: boolean;
  // Revision tick: when changed, snap view window to nowSec immediately once
  snapRev?: number;
  // Hide bottom legend for multi-series mode
  hideLegend?: boolean;
};

function useMeasure<T extends HTMLElement>() {
  const ref = React.useRef<T | null>(null);
  const [rect, setRect] = React.useState<{ width: number; height: number }>({ width: 0, height: 0 });
  React.useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((entries) => {
      const e = entries[0];
      if (e) setRect({ width: e.contentRect.width, height: e.contentRect.height });
    });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, rect };
}

function fmtTime(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n));
}

function buildPath(pts: Array<[number, number]>, smooth: number, minY: number, maxY: number) {
  if (pts.length <= 1) {
    const p = pts[0] || [0, 0];
    return `M ${p[0]} ${p[1]}`;
  }
  if (smooth <= 0.01) {
    return `M ${pts[0][0]} ${pts[0][1]} ` + pts.slice(1).map((p) => `L ${p[0]} ${p[1]}`).join(" ");
  }
  const k = smooth / 1.0;
  const d: string[] = [];
  d.push(`M ${pts[0][0]} ${pts[0][1]}`);
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = i === 0 ? pts[0] : pts[i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = i + 2 < pts.length ? pts[i + 2] : pts[i + 1];
    const c1x = p1[0] + ((p2[0] - p0[0]) * k) / 6;
    const c1y = clamp(p1[1] + ((p2[1] - p0[1]) * k) / 6, minY, maxY);
    const c2x = p2[0] - ((p3[0] - p1[0]) * k) / 6;
    const c2y = clamp(p2[1] - ((p3[1] - p1[1]) * k) / 6, minY, maxY);
    d.push(`C ${c1x} ${c1y} ${c2x} ${c2y} ${p2[0]} ${p2[1]}`);
  }
  return d.join(" ");
}

export default function ScoreTimeline({
                                        points = [],
                                        nowSec = 0,
                                        currentValue = 50,
                                        windowSec = 120,
                                        min = 0,
                                        max = 100,
                                        initial = 50,
                                        smoothing = 0.08,
                                        title = "Score over time",
                                        series,
                                        minimal = false,
                                        xMode = "time",
                                        hideYGrid = false,
                                        hideXTickLabels = false,
                                        hideHeadTime = false,
                                        xMax = 0,
                                        hideCursorLine = false,
                                        cursorAtNow = false,
                                        followNowStrict = false,
                                        snapRev = 0,
                                        hideLegend = false,
                                      }: Props) {
  const uid = React.useId();
  const { ref, rect } = useMeasure<HTMLDivElement>();
  const w = Math.max(0, rect.width);
  const h = 240;
  const m = { top: 10, right: 12, bottom: 28, left: 36 };
  const iw = Math.max(10, w - m.left - m.right);
  const ih = Math.max(10, h - m.top - m.bottom);
  // xCursor is computed later after x() is defined

  const isMulti = Array.isArray(series) && series.length > 0;
  const isMinimalNormalizedSingle = minimal && xMode === "normalized" && !isMulti;
  const isAbsolute = xMode === "absolute";

  // Legend state for multi-series mode
  const [visibleArr, setVisibleArr] = React.useState<boolean[]>(() => (isMulti ? series!.map((s) => s.visible ?? true) : []));
  React.useEffect(() => {
    if (isMulti) setVisibleArr(series!.map((s) => s.visible ?? true));
  }, [isMulti, series]);

  const seeded = React.useMemo<ScorePoint[]>(() => {
    const sorted = [...points].sort((a, b) => a.t - b.t);
    if (sorted.length === 0 || sorted[0].t > 0) return [{ t: 0, v: initial }, ...sorted];
    return sorted;
  }, [points, initial]);

  const [viewNow, setViewNow] = React.useState(nowSec);
  React.useEffect(() => {
    if (isMinimalNormalizedSingle) { setViewNow(100); return; }
    if (isAbsolute) { setViewNow(Math.max(0, xMax)); return; }
    if (followNowStrict) { setViewNow(nowSec); return; }
    let raf = 0;
    const from = viewNow;
    const to = nowSec;
    const t0 = performance.now();
    const dur = 420;
    const step = (ts: number) => {
      const k = Math.min(1, (ts - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : -1 + (4 - 2 * k) * k;
      setViewNow(from + (to - from) * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [nowSec, isMinimalNormalizedSingle, isAbsolute, xMax, followNowStrict]);

  // Snap immediately when snapRev changes (e.g., user seek)
  React.useEffect(() => {
    if (isMinimalNormalizedSingle || isAbsolute) return;
    if (snapRev > 0) setViewNow(nowSec);
  }, [snapRev, nowSec, isMinimalNormalizedSingle, isAbsolute]);

  const [viewVal, setViewVal] = React.useState(currentValue);
  React.useEffect(() => {
    let raf = 0;
    const from = viewVal;
    const to = currentValue;
    const t0 = performance.now();
    const dur = 300;
    const step = (ts: number) => {
      const k = Math.min(1, (ts - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : -1 + (4 - 2 * k) * k;
      setViewVal(from + (to - from) * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [currentValue]);

  const x = React.useCallback(
    (t: number) => {
      if (xMode === "normalized" || isMinimalNormalizedSingle) {
        return m.left + (clamp(t, 0, 100) / 100) * iw;
      }
      if (isAbsolute) {
        const mxx = Math.max(1, xMax);
        return m.left + (clamp(t, 0, mxx) / mxx) * iw;
      }
      const leftT = viewNow - windowSec / 2;
      return m.left + ((t - leftT) / windowSec) * iw;
    },
    [iw, m.left, viewNow, windowSec, xMode, isMinimalNormalizedSingle, isAbsolute, xMax]
  );
  const y = React.useCallback(
    (v: number) => m.top + ih - ((v - min) / Math.max(1, max - min)) * ih,
    [ih, m.top, min, max]
  );

  // Compute time window edges for both modes
  const leftT = (xMode === "normalized" || isMinimalNormalizedSingle) ? 0 : (isAbsolute ? 0 : (viewNow - windowSec / 2));
  const rightT = (xMode === "normalized" || isMinimalNormalizedSingle) ? 100 : (isAbsolute ? Math.max(0, xMax) : viewNow);

  // Minimal normalized single-series rendering: only static line
  if (isMinimalNormalizedSingle) {
    const sorted = [...points].sort((a, b) => a.t - b.t);
    const scaled = sorted.map((p) => [x(p.t), y(p.v)] as [number, number]);
    const lineD = buildPath(scaled, smoothing, m.top, m.top + ih);
    return (
      <div ref={ref} className={styles.root}>
        <svg className={styles.chart} viewBox={`0 0 ${w || 600} ${h}`} preserveAspectRatio="none">
          <path className={styles.path} d={lineD} />
        </svg>
      </div>
    );
  }

  // Single-series computations (hooks must be unconditional)
  const prev = React.useMemo(() => {
    let p: ScorePoint | null = null;
    for (let i = seeded.length - 1; i >= 0; i--) {
      if (seeded[i].t <= leftT) { p = seeded[i]; break; }
    }
    return p;
  }, [seeded, leftT]);

  const next = React.useMemo(() => {
    for (let i = 0; i < seeded.length; i++) {
      if (seeded[i].t >= leftT) return seeded[i];
    }
    return null;
  }, [seeded, leftT]);

  const vAnchor = React.useMemo(() => {
    if (prev && next && next.t !== prev.t) {
      const r = (leftT - prev.t) / (next.t - prev.t);
      return prev.v + (next.v - prev.v) * r;
    }
    if (prev) return prev.v;
    if (next) return next.v;
    return initial;
  }, [prev, next, leftT, initial]);

  const visible = React.useMemo(() => {
    const inner = seeded.filter((p) => p.t > leftT && p.t <= rightT);
    return [{ t: leftT, v: vAnchor }, ...inner, { t: viewNow, v: viewVal }];
  }, [seeded, leftT, rightT, vAnchor, viewNow, viewVal]);

  const scaled = React.useMemo(() => visible.map((p) => [x(p.t), y(p.v)] as [number, number]), [visible, x, y]);
  const lineD = React.useMemo(() => buildPath(scaled, smoothing, m.top, m.top + ih), [scaled, smoothing, m.top, ih]);

  const baseY = y(min);
  const areaD = React.useMemo(() => {
    if (!scaled.length) return "";
    const first = scaled[0];
    const last = scaled[scaled.length - 1];
    return `${lineD} L ${last[0]} ${baseY} L ${first[0]} ${baseY} Z`;
  }, [lineD, scaled, baseY]);

  const yTicks = [min, min + 25, min + 50, min + 75, max].filter((v, i, a) => v >= min && v <= max && a.indexOf(v) === i);
  const xTicks = React.useMemo(() => {
    if (xMode === "normalized") {
      return [0, 25, 50, 75, 100];
    }
    if (isAbsolute) {
      const total = Math.max(0, xMax);
      const step = total <= 180 ? 30 : 60;
      const arr: number[] = [];
      for (let t = 0; t <= total; t += step) arr.push(t);
      if (arr[arr.length - 1] !== total) arr.push(total);
      return arr;
    }
    const step = windowSec <= 180 ? 30 : 60;
    const arr: number[] = [];
    const firstTick = Math.ceil(leftT / step) * step;
    for (let t = firstTick; t <= leftT + windowSec; t += step) arr.push(t);
    return arr;
  }, [leftT, windowSec, xMode, isAbsolute, xMax]);

  const last: [number, number] = React.useMemo(() => {
    if (isMulti) {
      const seriesComputed = (series || []).map((s, i) => {
        const sorted = [...(s.points || [])].sort((a, b) => a.t - b.t);
        const seeded = sorted.length === 0 || sorted[0].t > 0 ? [{ t: 0, v: initial }, ...sorted] : sorted;
        let prev: ScorePoint | null = null;
        for (let k = seeded.length - 1; k >= 0; k--) {
          if (seeded[k].t <= viewNow) { prev = seeded[k]; break; }
        }
        let next: ScorePoint | null = null;
        for (let k = 0; k < seeded.length; k++) {
          if (seeded[k].t >= viewNow) { next = seeded[k]; break; }
        }
        const vAnchor = (() => {
          if (prev && next && next.t !== prev.t) {
            const r = (viewNow - prev.t) / (next.t - prev.t);
            return prev.v + (next.v - prev.v) * r;
          }
          if (prev) return prev.v;
          if (next) return next.v;
          return initial;
        })();
        const inner = seeded.filter((p) => p.t > viewNow - windowSec / 2 && p.t <= viewNow);
        const visiblePts = [{ t: viewNow - windowSec / 2, v: vAnchor }, ...inner];
        const scaled = visiblePts.map((p) => [x(p.t), y(p.v)] as [number, number]);
        return (scaled[scaled.length - 1] || [x(0), y(initial)]) as [number, number];
      });
      return seriesComputed[seriesComputed.length - 1] as [number, number];
    } else {
      const sorted = [...points].sort((a, b) => a.t - b.t);
      if (sorted.length === 0 || sorted[0].t > 0) return [x(0), y(initial)] as [number, number];
      const seeded = sorted;
      let prev: ScorePoint | null = null;
      for (let k = seeded.length - 1; k >= 0; k--) {
        if (seeded[k].t <= viewNow) { prev = seeded[k]; break; }
      }
      let next: ScorePoint | null = null;
      for (let k = 0; k < seeded.length; k++) {
        if (seeded[k].t >= viewNow) { next = seeded[k]; break; }
      }
      const vAnchor = (() => {
        if (prev && next && next.t !== prev.t) {
          const r = (viewNow - prev.t) / (next.t - prev.t);
          return prev.v + (next.v - prev.v) * r;
        }
        if (prev) return prev.v;
        if (next) return next.v;
        return initial;
      })();
      const inner = seeded.filter((p) => p.t > viewNow - windowSec / 2 && p.t <= viewNow);
      const visiblePts = [{ t: viewNow - windowSec / 2, v: vAnchor }, ...inner, { t: viewNow, v: viewVal }];
      const scaled = visiblePts.map((p) => [x(p.t), y(p.v)] as [number, number]);
      return (scaled[scaled.length - 1] || [x(0), y(initial)]) as [number, number];
    }
  }, [isMulti, series, points, initial, viewNow, viewVal, x, y, windowSec]);

  // Compute cursor x position (either at 'nowSec' or default at the right edge)
  const xCursor = cursorAtNow ? x(nowSec) : ((xMode === "absolute" || xMode === "normalized") ? (m.left + iw) : (m.left + iw / 2));
  const clipW = Math.max(0, xCursor - m.left);

  // Multi-series ticks (separate names to avoid conflicts)
  const yTicksM = [min, min + 25, min + 50, min + 75, max].filter((v, i, a) => v >= min && v <= max && a.indexOf(v) === i);
  const xTicksM = (() => {
    if (isAbsolute) {
      const total = Math.max(0, xMax);
      const step = total <= 180 ? 30 : 60;
      const arr: number[] = [];
      for (let t = 0; t <= total; t += step) arr.push(t);
      if (arr[arr.length - 1] !== total) arr.push(total);
      return arr;
    }
    const step = windowSec <= 180 ? 30 : 60;
    const arr: number[] = [];
    const firstTick = Math.ceil(leftT / step) * step;
    for (let t = firstTick; t <= leftT + windowSec; t += step) arr.push(t);
    return arr;
  })();

  const seriesComputedM = (series || []).map((s, i) => {
      const sorted = [...(s.points || [])].sort((a, b) => a.t - b.t);
      const seeded = sorted.length === 0 || sorted[0].t > 0 ? [{ t: 0, v: initial }, ...sorted] : sorted;
      let prev: ScorePoint | null = null;
      for (let k = seeded.length - 1; k >= 0; k--) {
        if (seeded[k].t <= leftT) { prev = seeded[k]; break; }
      }
      let next: ScorePoint | null = null;
      for (let k = 0; k < seeded.length; k++) {
        if (seeded[k].t >= leftT) { next = seeded[k]; break; }
      }
      const vAnchorLeft = (() => {
        if (prev && next && next.t !== prev.t) {
          const r = (leftT - prev.t) / (next.t - prev.t);
          return prev.v + (next.v - prev.v) * r;
        }
        if (prev) return prev.v;
        if (next) return next.v;
        return initial;
      })();
      // Compute value at cursor time (either 'nowSec' or 'rightT' depending on cursorAtNow)
      const tCursor = cursorAtNow ? nowSec : rightT;
      let prevC: ScorePoint | null = null;
      for (let k = seeded.length - 1; k >= 0; k--) {
        if (seeded[k].t <= tCursor) { prevC = seeded[k]; break; }
      }
      let nextC: ScorePoint | null = null;
      for (let k = 0; k < seeded.length; k++) {
        if (seeded[k].t >= tCursor) { nextC = seeded[k]; break; }
      }
      const vAnchorCursor = (() => {
        if (prevC && nextC && nextC.t !== prevC.t) {
          const r = (tCursor - prevC.t) / (nextC.t - prevC.t);
          return prevC.v + (nextC.v - prevC.v) * r;
        }
        if (prevC) return prevC.v;
        if (nextC) return nextC.v;
        return initial;
      })();
      // Compute value at right edge to extend the line to the cursor/right boundary
      let prevR: ScorePoint | null = null;
      for (let k = seeded.length - 1; k >= 0; k--) {
        if (seeded[k].t <= rightT) { prevR = seeded[k]; break; }
      }
      let nextR: ScorePoint | null = null;
      for (let k = 0; k < seeded.length; k++) {
        if (seeded[k].t >= rightT) { nextR = seeded[k]; break; }
      }
      const vAnchorRight = (() => {
        if (prevR && nextR && nextR.t !== prevR.t) {
          const r = (rightT - prevR.t) / (nextR.t - prevR.t);
          return prevR.v + (nextR.v - prevR.v) * r;
        }
        if (prevR) return prevR.v;
        if (nextR) return nextR.v;
        return initial;
      })();
      const inner = seeded.filter((p) => p.t > leftT && p.t <= rightT);
      const visiblePts = [{ t: leftT, v: vAnchorLeft }, ...inner, { t: rightT, v: vAnchorRight }];
      const scaled = visiblePts.map((p) => [x(p.t), y(p.v)] as [number, number]);
      const lineD = buildPath(scaled, smoothing, m.top, m.top + ih);
      const baseY = y(min);
      const areaD = scaled.length
        ? `${lineD} L ${scaled[scaled.length - 1][0]} ${baseY} L ${scaled[0][0]} ${baseY} Z`
        : "";
      const yNow = y(vAnchorCursor);
      return { i, color: s.color, label: s.label, scaled, lineD, areaD, yNow };
  });

  return (
    isMulti ? (
      <div ref={ref} className={styles.root}>
        <div className={styles.head}>
          <div>{title}</div>
          {!hideHeadTime && <div>{fmtTime(nowSec || 0)}</div>}
        </div>
        <svg className={styles.chart} viewBox={`0 0 ${w || 600} ${h}`} preserveAspectRatio="none">
          <defs>
            {(series || []).map((s, i) => (
              <linearGradient id={`stl-grad-${uid}-${i}`} key={i} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity="0.18" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0.02" />
              </linearGradient>
            ))}
            <clipPath id={`stl-clip-${uid}`}>
              <rect className={styles.clipRect} x={m.left} y={m.top} width={clipW} height={ih} rx="2" ry="2" />
            </clipPath>
          </defs>

          {yTicksM.map((v, i) => (
            <g key={`gy-${i}`}>
              {!hideYGrid && (<line className={styles.grid} x1={m.left} y1={y(v)} x2={w - m.right} y2={y(v)} />)}
              <text className={styles.axis} x={m.left - 8} y={y(v) + 4} textAnchor="end">{v}</text>
            </g>
          ))}
          {xTicksM.map((t, i) => (
            <g key={`gx-${i}`}>
              <line className={styles.grid} x1={x(t)} y1={m.top} x2={x(t)} y2={h - m.bottom} />
              <text className={styles.axis} x={x(t)} y={h - 6} textAnchor="middle">{fmtTime(t)}</text>
            </g>
          ))}

          <g clipPath={`url(#stl-clip-${uid})`}>
            {seriesComputedM.map((s, idx) => (
              visibleArr[idx] ? (
                <g key={idx}>
                  <path className={styles.area} d={s.areaD} fill={`url(#stl-grad-${uid}-${idx})`} />
                  <path className={styles.path} d={s.lineD} style={{ stroke: s.color }} />
                  <circle className={styles.dot} cx={xCursor} cy={s.yNow} r={5.5} style={{ stroke: s.color }} />
                </g>
              ) : null
            ))}
          </g>

          {!hideCursorLine && (
            <line className={styles.cursorLine} x1={xCursor} y1={m.top} x2={xCursor} y2={h - m.bottom} />
          )}
        </svg>
        {!hideLegend && (
          <div className={styles.legend}>
            <div className={styles.legendList}>
              {(series || []).map((s, i) => (
                <button
                  key={i}
                  type="button"
                  className={visibleArr[i] ? styles.legendBtn : styles.legendBtnOff}
                  onClick={() => setVisibleArr((arr) => arr.map((v, k) => (k === i ? !v : v)))}
                >
                  <span className={styles.legendSwatch} style={{ background: s.color, boxShadow: `0 0 0 2px ${s.color}33` }} />
                  <span className={styles.legendLabel}>{s.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    ) : (
      <div ref={ref} className={styles.root}>
        <div className={styles.head}>
          <div>{title}</div>
          <div>{fmtTime(nowSec || 0)}</div>
        </div>
        <svg className={styles.chart} viewBox={`0 0 ${w || 600} ${h}`} preserveAspectRatio="none">
          <defs>
            <linearGradient id="stl-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.02" />
            </linearGradient>
            <clipPath id="stl-clip">
              <rect className={styles.clipRect} x={m.left} y={m.top} width={clipW} height={ih} rx="2" ry="2" />
            </clipPath>
          </defs>

          {yTicks.map((v, i) => (
            <g key={`gy-${i}`}>
              {!hideYGrid && (<line className={styles.grid} x1={m.left} y1={y(v)} x2={w - m.right} y2={y(v)} />)}
              <text className={styles.axis} x={m.left - 8} y={y(v) + 4} textAnchor="end">{v}</text>
            </g>
          ))}
          {xTicks.map((t, i) => (
            <g key={`gx-${i}`}>
              <line className={styles.grid} x1={x(t)} y1={m.top} x2={x(t)} y2={h - m.bottom} />
              {!hideXTickLabels && (
                <text className={styles.axis} x={x(t)} y={h - 6} textAnchor="middle">{xMode === "normalized" ? `${t}` : fmtTime(t)}</text>
              )}
            </g>
          ))}

          <g clipPath="url(#stl-clip)">
            <path className={styles.area} d={areaD} />
            <path className={styles.path} d={lineD} />
          </g>

          {!hideCursorLine && (
            <line className={styles.cursorLine} x1={xCursor} y1={m.top} x2={xCursor} y2={h - m.bottom} />
          )}
          <circle className={styles.cursorCap} cx={xCursor} cy={y(viewVal)} r={6} />

          {(() => { const [lastX, lastY] = last; return (<circle className={styles.dot} cx={lastX} cy={lastY} r={5.5} />); })()}
        </svg>

        <div className={styles.legend}>
          <span className={styles.swatchLine} /> Line
          <span className={styles.swatchFill} /> Area
        </div>
      </div>
    )
  );
}
