import admin from "firebase-admin";
import ExcelJS from "exceljs";
import type { Cell } from "exceljs";
import type {GetSignedUrlConfig} from "@google-cloud/storage";
import {LeaderboardModel} from "../models/leaderboard.model.js";
import {ResultsModel} from "../models/results.model.js";
import {PerformanceModel} from "../models/performances.js";
import {BlockModel} from "../models/blocks.model.js";
import {CategoryModel} from "../models/categories.js";
import {EventModel} from "../models/events.js";
import {UserModel} from "../models/users.js";
import {getFirebaseClientConfig} from "../config/firebase.js";
import {normalizeWeight} from "../utils/firestore.js";
import type {PerformanceResultDoc} from "../types/results.js";

export class ExportService {
  private leaderboardModel = new LeaderboardModel();
  private resultsModel = new ResultsModel();
  private perfModel = new PerformanceModel();
  private blockModel = new BlockModel();
  private categoryModel = new CategoryModel();
  private eventModel = new EventModel();
  private userModel = new UserModel();

  private resolveBucketName(): string {
    const clientCfg = getFirebaseClientConfig();
    const proj = process.env.GCLOUD_PROJECT || process.env.FB_PROJECT_ID || clientCfg.projectId;
    return process.env.FB_STORAGE_BUCKET || clientCfg.storageBucket || `${proj}.appspot.com`;
  }

  async exportEventExcel(eventId: string): Promise<{url: string; path: string; expiresIn: number}> {
    // Load data required to build the Event Summary sheet
    const [leaderboardRaw, results, perfs, blocksRaw, categoriesRaw, ev] = await Promise.all([
      this.leaderboardModel.listAll(eventId),
      this.resultsModel.list(eventId),
      this.perfModel.list(eventId),
      this.blockModel.list(eventId),
      this.categoryModel.list(eventId),
      this.eventModel.get(eventId),
    ]);

    const blocks = [...blocksRaw].sort((a, b) => (Number((a as any).order ?? 0) - Number((b as any).order ?? 0)));
    const blockKeyById = new Map<string, string>(blocks.map((b) => [b.id!, (b as any).key || ""]));
    const musicBlock = blocks.find((b) => ((b as any).key || "") === "music");
    const visualBlock = blocks.find((b) => ((b as any).key || "") === "visual");

    // Event settings
    const settingsRaw = (ev as unknown as {settings?: {blocksEnabled?: boolean; tieBreakBlockId?: string | null}})?.settings;
    const blocksEnabled = settingsRaw?.blocksEnabled !== false; // default true

    // Enrich categories meta with judge names and prepare ordered list
    const judgeIds = Array.from(new Set(categoriesRaw.map((c) => (c as any).judgeId).filter((x): x is string => typeof x === "string")));
    const judgeNameMap = new Map<string, string>();
    await Promise.all(judgeIds.map(async (uid) => {
      try {
        const u = await this.userModel.getUserByUid(uid);
        if (u?.name) judgeNameMap.set(uid, u.name);
      } catch {
        /* ignore */
      }
    }));

    const categories = [...categoriesRaw]
      .sort((a, b) => Number((a as any).order ?? 0) - Number((b as any).order ?? 0))
      .map((c, idx) => ({
        categoryId: c.id!,
        categoryName: (c as any).name as string,
        weight: normalizeWeight((c as any).weight),
        weightDisplay: `${Math.round(normalizeWeight((c as any).weight) * 100)}%`,
        color: ((c as any).color as string) || "#000000",
        judgeDisplayName: ((c as any).judgeId ? (judgeNameMap.get((c as any).judgeId) ?? "") : ""),
        blockKey: (((c as any).blockId ? (blockKeyById.get((c as any).blockId) || "") : "") as "music" | "visual" | ""),
        orderIndex: idx,
      }));

    const musicCats = categories.filter((c) => c.blockKey === "music");
    const visualCats = categories.filter((c) => c.blockKey === "visual");

    // Prepare maps for lookups
    const perfMap = new Map(perfs.map((p) => [p.id!, p]));
    const leaderboard = [...leaderboardRaw];
    const resultsMap = new Map<string, PerformanceResultDoc>(results.map((r) => [r.performanceId, r]));

    // Build workbook and the single "Event Summary" sheet
    const wb = new ExcelJS.Workbook();
    wb.creator = "VPA";
    wb.created = new Date();
    const ws = wb.addWorksheet("Event Summary");

    // Compute columns layout
    type ColSpec = { kind: "performer" | "cat" | "blk" | "final"; header: string; width: number; color?: string; catId?: string; block?: "music" | "visual"; isPlace?: boolean };
    const cols: ColSpec[] = [];
    cols.push({kind: "performer", header: "Performer", width: 28});
    const pushCatCols = (list: typeof musicCats, block: "music" | "visual") => {
      for (const c of list) cols.push({kind: "cat", header: `${c.categoryName}\n${c.weightDisplay}\n${c.judgeDisplayName}`.trim(), width: 12, color: c.color, catId: c.categoryId, block});
      if (blocksEnabled) {
        cols.push({kind: "blk", header: `${block === "music" ? "Music" : "Visual"} Total`, width: 10, block});
        cols.push({kind: "blk", header: `${block === "music" ? "Music" : "Visual"} Place`, width: 10, block, isPlace: true});
      }
    };
    if (blocksEnabled) pushCatCols(musicCats, "music"); else { // when blocks disabled, include all categories without group totals
      for (const c of categories) cols.push({kind: "cat", header: `${c.categoryName}\n${c.weightDisplay}\n${c.judgeDisplayName}`.trim(), width: 12, color: c.color, catId: c.categoryId});
    }
    if (blocksEnabled) pushCatCols(visualCats, "visual");
    // Final right black block
    cols.push({kind: "final", header: "Total", width: 10});
    cols.push({kind: "final", header: "Placement", width: 10, isPlace: true});
    cols.push({kind: "final", header: "Overall Event Placement", width: 12, isPlace: true});

    // Set worksheet columns width
    ws.columns = cols.map((c) => ({header: c.header, key: c.header, width: c.width})) as any;

    const lastCol = cols.length;

    // Top title/date row
    ws.mergeCells(1, 1, 1, Math.max(1, lastCol - 1));
    const cellTitle = ws.getCell(1, 1);
    const title = (ev as unknown as {title?: string})?.title ?? "";
    const dateISO = String((ev as unknown as {date?: unknown})?.date ?? "");
    const dateDisplay = (dateISO ? new Date(dateISO) : new Date()).toLocaleDateString();
    cellTitle.value = title;
    cellTitle.font = {bold: true, size: 14};
    cellTitle.alignment = {horizontal: "left"};
    const cellDate = ws.getCell(1, lastCol);
    cellDate.value = dateDisplay;
    cellDate.font = {bold: true, size: 14};
    cellDate.alignment = {horizontal: "right"};

    // Blank spacer row
    ws.addRow([]);

    // Build header rows (group + category/labels row)
    const groupRowIdx = 3; // after title and spacer
    const headerRowIdx = 4;
    const groupRow = ws.getRow(groupRowIdx);
    const headerRow = ws.getRow(headerRowIdx);

    // Initialize header cells styles and texts
    let colIdx = 1;
    // Performer
    groupRow.getCell(colIdx).value = "";
    headerRow.getCell(colIdx).value = "Performer";
    headerRow.getCell(colIdx).font = {bold: true};
    headerRow.getCell(colIdx).alignment = {horizontal: "left", wrapText: true, vertical: "middle"};
    colIdx += 1;

    // Determine ranges for Music/Visual groups (if enabled)
    const musicStart = blocksEnabled ? colIdx : -1;
    if (blocksEnabled) {
      // Music category headers + totals
      for (const c of musicCats) {
        const cell = headerRow.getCell(colIdx);
        cell.value = `${c.categoryName}\n${c.weightDisplay}\n${c.judgeDisplayName}`.trim();
        cell.font = {bold: true, color: {argb: "FFFFFFFF"}};
        cell.alignment = {horizontal: "center", vertical: "middle", wrapText: true};
        cell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: (c.color || "#000000").replace("#", "FF")}} as any;
        colIdx += 1;
      }
      // Music Total/Place
      const mt = headerRow.getCell(colIdx); mt.value = "Music Total"; mt.font = {bold: true, color: {argb: "FFFFFFFF"}}; mt.alignment = {horizontal: "center", vertical: "middle"}; mt.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF000000"}} as any; colIdx += 1;
      const mp = headerRow.getCell(colIdx); mp.value = "Music Place"; mp.font = {bold: true, color: {argb: "FFFFFFFF"}}; mp.alignment = {horizontal: "center", vertical: "middle"}; mp.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF000000"}} as any; colIdx += 1;
    }
    const musicEnd = blocksEnabled ? (colIdx - 1) : -1;

    const visualStart = blocksEnabled ? colIdx : -1;
    if (blocksEnabled) {
      for (const c of visualCats) {
        const cell = headerRow.getCell(colIdx);
        cell.value = `${c.categoryName}\n${c.weightDisplay}\n${c.judgeDisplayName}`.trim();
        cell.font = {bold: true, color: {argb: "FFFFFFFF"}};
        cell.alignment = {horizontal: "center", vertical: "middle", wrapText: true};
        cell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: (c.color || "#000000").replace("#", "FF")}} as any;
        colIdx += 1;
      }
      // Visual Total/Place
      const vt = headerRow.getCell(colIdx); vt.value = "Visual Total"; vt.font = {bold: true, color: {argb: "FFFFFFFF"}}; vt.alignment = {horizontal: "center", vertical: "middle"}; vt.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF000000"}} as any; colIdx += 1;
      const vp = headerRow.getCell(colIdx); vp.value = "Visual Place"; vp.font = {bold: true, color: {argb: "FFFFFFFF"}}; vp.alignment = {horizontal: "center", vertical: "middle"}; vp.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF000000"}} as any; colIdx += 1;
    } else {
      // Blocks disabled: output all category headers with colors
      for (const c of categories) {
        const cell = headerRow.getCell(colIdx);
        cell.value = `${c.categoryName}\n${c.weightDisplay}\n${c.judgeDisplayName}`.trim();
        cell.font = {bold: true, color: {argb: "FFFFFFFF"}};
        cell.alignment = {horizontal: "center", vertical: "middle", wrapText: true};
        cell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: (c.color || "#000000").replace("#", "FF")}} as any;
        colIdx += 1;
      }
    }
    const visualEnd = blocksEnabled ? (colIdx - 1) : -1;

    // Final three black columns
    const totalCell = headerRow.getCell(colIdx); totalCell.value = "Total"; totalCell.font = {bold: true, color: {argb: "FFFFFFFF"}}; totalCell.alignment = {horizontal: "center", vertical: "middle"}; totalCell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF000000"}} as any; colIdx += 1;
    const plcCell = headerRow.getCell(colIdx); plcCell.value = "Placement"; plcCell.font = {bold: true, color: {argb: "FFFFFFFF"}}; plcCell.alignment = {horizontal: "center", vertical: "middle"}; plcCell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF000000"}} as any; colIdx += 1;
    const ovCell = headerRow.getCell(colIdx); ovCell.value = "Overall Event Placement"; ovCell.font = {bold: true, color: {argb: "FFFFFFFF"}}; ovCell.alignment = {horizontal: "center", vertical: "middle"}; ovCell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF000000"}} as any; colIdx += 1;

    // Group row merges for Music/Visual
    if (blocksEnabled && musicStart <= musicEnd) {
      ws.mergeCells(groupRowIdx, musicStart, groupRowIdx, musicEnd);
      const mc = ws.getCell(groupRowIdx, musicStart); mc.value = "Music"; mc.font = {bold: true}; mc.alignment = {horizontal: "center"};
    }
    if (blocksEnabled && visualStart <= visualEnd) {
      ws.mergeCells(groupRowIdx, visualStart, groupRowIdx, visualEnd);
      const vc = ws.getCell(groupRowIdx, visualStart); vc.value = "Visual"; vc.font = {bold: true}; vc.alignment = {horizontal: "center"};
    }

    // Freeze panes under header and first column
    ws.views = [{state: "frozen", xSplit: 1, ySplit: headerRowIdx}];

    // Build sections by classification
    const classKeys = Array.from(new Set(perfs.map((p) => (p as any).classification || null).filter((v): v is string => !!v))).sort();
    const sections = classKeys.map((k) => ({key: k, title: `Classification ${k}`}));
    const perfById = new Map(perfs.map((p) => [p.id!, p]));

    let curRow = headerRowIdx + 1;

    const setThinBorder = (cell: Cell) => {
      cell.border = {top: {style: "thin"}, left: {style: "thin"}, bottom: {style: "thin"}, right: {style: "thin"}};
    };

    for (const sec of sections) {
      // Section header (merged across all columns)
      ws.mergeCells(curRow, 1, curRow, lastCol);
      const secCell = ws.getCell(curRow, 1);
      secCell.value = sec.title;
      secCell.font = {bold: true, size: 12};
      secCell.alignment = {horizontal: "left"};
      // stronger borders top/bottom
      secCell.border = {top: {style: "medium"}, bottom: {style: "medium"}} as any;
      curRow += 1;

      // Rows in this section sorted by placeInClass, fallback to placeOverall
      const items = leaderboard.filter((e) => (perfById.get(e.performanceId) as any)?.classification === sec.key)
        .sort((a, b) => {
          const pa = typeof (a as any).placeInClass === "number" ? (a as any).placeInClass : a.placeOverall;
          const pb = typeof (b as any).placeInClass === "number" ? (b as any).placeInClass : b.placeOverall;
          return pa - pb;
        });

      for (const e of items) {
        const row = ws.getRow(curRow);
        let c = 1;
        const perf = perfMap.get(e.performanceId);
        // Performer cell: name + optional location on new line
        const name = e.performanceName;
        const location = (perf as any)?.location ? `\n${(perf as any).location}` : "";
        const performerCell = row.getCell(c++);
        performerCell.value = `${name}${location}`;
        performerCell.alignment = {horizontal: "left", vertical: "middle", wrapText: true};
        setThinBorder(performerCell);

        // Prepare scoresByCategory from results doc (average per category)
        let scoresByCategory: Record<string, number> = {};
        try {
          const r = resultsMap.get(e.performanceId);
          if (r?.categories && r.categories.length > 0) {
            const map = new Map<string, {sum: number; count: number}>();
            for (const it of r.categories) {
              const cur = map.get(it.categoryId) || {sum: 0, count: 0};
              map.set(it.categoryId, {sum: cur.sum + (it.score || 0), count: cur.count + 1});
            }
            scoresByCategory = Object.fromEntries(Array.from(map.entries()).map(([k, v]) => [k, Math.round((v.sum / v.count) * 100) / 100]));
          }
        } catch {
          scoresByCategory = {};
        }

        const writeNum = (cell: Cell, val: number | string | undefined, isPlace = false) => {
          if (typeof val === "number") {
            cell.value = val;
            cell.numFmt = isPlace ? "0" : "0.00";
          } else if (val === "" || typeof val === "undefined") {
            cell.value = "";
          } else {
            cell.value = val as any;
          }
          cell.alignment = {horizontal: "center", vertical: "middle"};
          setThinBorder(cell);
        };

        if (blocksEnabled) {
          // Music category scores
          for (const cMeta of musicCats) {
            const cell = row.getCell(c++);
            writeNum(cell, scoresByCategory[cMeta.categoryId]);
          }
          // Music totals
          const musicTotal = (e as any).blocks?.[musicBlock?.id || ""];
          const musicPlace = (e as any).blockPlaces?.[musicBlock?.id || ""];
          writeNum(row.getCell(c++), typeof musicTotal === "number" ? musicTotal : undefined);
          writeNum(row.getCell(c++), typeof musicPlace === "number" ? musicPlace : undefined, true);

          // Visual category scores
          for (const cMeta of visualCats) {
            const cell = row.getCell(c++);
            writeNum(cell, scoresByCategory[cMeta.categoryId]);
          }
          // Visual totals
          const visualTotal = (e as any).blocks?.[visualBlock?.id || ""];
          const visualPlace = (e as any).blockPlaces?.[visualBlock?.id || ""];
          writeNum(row.getCell(c++), typeof visualTotal === "number" ? visualTotal : undefined);
          writeNum(row.getCell(c++), typeof visualPlace === "number" ? visualPlace : undefined, true);
        } else {
          // When blocks disabled, output all categories in one pass
          for (const cMeta of categories) {
            const cell = row.getCell(c++);
            writeNum(cell, scoresByCategory[cMeta.categoryId]);
          }
        }

        // Final block: Total, Placement, Overall Event Placement
        writeNum(row.getCell(c++), e.total);
        writeNum(row.getCell(c++), typeof (e as any).placeInClass === "number" ? (e as any).placeInClass : undefined, true);
        writeNum(row.getCell(c++), e.placeOverall, true);

        curRow += 1;
      }

      // Spacer after section
      ws.addRow([]);
      curRow += 1;
    }

    // Apply borders to header rows
    for (let r = groupRowIdx; r <= headerRowIdx; r += 1) {
      const row = ws.getRow(r);
      for (let c = 1; c <= lastCol; c += 1) setThinBorder(row.getCell(c));
    }

    // Footer: Updated timestamp
    const updatedAtISO = new Date().toISOString();
    const footerRow = ws.addRow([`Updated: ${updatedAtISO}`]);
    footerRow.getCell(1).font = {size: 8, italic: true};

    // Freeze panes already set; workbook ready

    // Write to buffer and upload
    const buffer = (await wb.xlsx.writeBuffer()) as unknown as Buffer;
    const bucketName = this.resolveBucketName();
    const bucket = admin.storage().bucket(bucketName);
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    const path = `events/${eventId}/exports/event-summary-${ts}.xlsx`;
    const file = bucket.file(path);
    await file.save(buffer, {
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      resumable: false,
      metadata: {cacheControl: "private, max-age=0, no-transform"},
    });

    const expiresIn = 15 * 60; // 15 minutes
    const [url] = await file.getSignedUrl({
      action: "read",
      expires: Date.now() + expiresIn * 1000,
      version: "v4",
    } as GetSignedUrlConfig);

    return {url, path, expiresIn};
  }
}
