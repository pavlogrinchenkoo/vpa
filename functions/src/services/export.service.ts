import admin from "firebase-admin";
import ExcelJS from "exceljs";
import type {Cell} from "exceljs";
import type {GetSignedUrlConfig} from "@google-cloud/storage";
import {LeaderboardModel} from "../models/leaderboard.model.js";
import {ResultsModel} from "../models/results.model.js";
import {PerformanceModel} from "../models/performances.js";
import {BlockModel} from "../models/blocks.model.js";
import {CategoryModel} from "../models/categories.js";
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
  private userModel = new UserModel();

  private resolveBucketName(): string {
    const clientCfg = getFirebaseClientConfig();
    const proj = process.env.GCLOUD_PROJECT || process.env.FB_PROJECT_ID || clientCfg.projectId;
    return process.env.FB_STORAGE_BUCKET || clientCfg.storageBucket || `${proj}.appspot.com`;
  }

  async exportEventExcel(eventId: string): Promise<{url: string; path: string; expiresIn: number}> {
    const [leaderboardRaw, results, perfs, blocksRaw, categoriesRaw] = await Promise.all([
      this.leaderboardModel.listAll(eventId),
      this.resultsModel.list(eventId),
      this.perfModel.list(eventId),
      this.blockModel.list(eventId),
      this.categoryModel.list(eventId),
    ]);

    const blocks = [...blocksRaw].sort((a, b) => (Number((a as any).order ?? 0) - Number((b as any).order ?? 0)));

    const judgeIds = Array.from(new Set(categoriesRaw.map((c) => (c as any).judgeId).filter((x): x is string => typeof x === "string")));
    const judgeNameMap = new Map<string, string>();
    await Promise.all(judgeIds.map(async (uid) => {
      try {
        const u = await this.userModel.getUserByUid(uid);
        if (u?.name) judgeNameMap.set(uid, u.name);
      } catch { /* ignore */ }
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
        blockId: (c as any).blockId as string | undefined,
        orderIndex: idx,
      }));

    const blockDefs = (blocks.length > 0 ? blocks : [{id: "synthetic", name: "block"} as any]).map((b, idx) => ({
      id: (b.id as string) || "synthetic",
      name: ((b as any).name as string) || `block ${idx + 1}`,
      index: idx,
      categories: categories.filter((c) => (blocks.length > 0 ? c.blockId === b.id : true)),
    }));
    if (blocks.length === 0) blockDefs[0].categories = [...categories];

    const perfMap = new Map(perfs.map((p) => [p.id!, p]));
    const leaderboard = [...leaderboardRaw];
    const resultsMap = new Map<string, PerformanceResultDoc>(results.map((r) => [r.performanceId, r]));

    const wb = new ExcelJS.Workbook();
    wb.creator = "VPA";
    wb.created = new Date();
    const ws = wb.addWorksheet("Event Summary");
    
    type ColSpec = {
      kind:
        | "performer"
        | "area"
        | "cat"
        | "block_total"
        | "block_place"
        | "final_total"
        | "final_place"
        | "overall";
      header: string;
      width: number;
      color?: string;
      catId?: string;
      blockId?: string;
      isPlace?: boolean;
    };
    const cols: ColSpec[] = [];
    cols.push({kind: "performer", header: "", width: 28});
    cols.push({kind: "area", header: "area", width: 18}); // шире город
    for (const bd of blockDefs) {
      for (const c of bd.categories) {
        // NOTE: заголовок категории + вес, цвет = цвет категории
        cols.push({kind: "cat", header: `${c.categoryName}\n${c.weightDisplay}`, width: 14, color: c.color, catId: c.categoryId, blockId: bd.id});
      }
      cols.push({kind: "block_total", header: "TOTAL", width: 12, blockId: bd.id});
      cols.push({kind: "block_place", header: "PLACE", width: 10, blockId: bd.id, isPlace: true});
    }
    cols.push({kind: "final_total", header: "TOTAL", width: 14});
    cols.push({kind: "final_place", header: "PLACE", width: 12, isPlace: true});
    cols.push({kind: "overall", header: "OVERALL EVENT PLACEMENT", width: 26, isPlace: true});

    ws.columns = cols.map((c, i) => ({header: c.header, key: `c${i + 1}`, width: c.width})) as any;
    const lastCol = cols.length;

    const classKeys = Array.from(new Set(perfs.map((p) => (p as any).classification || null).filter((v): v is string => !!v))).sort();
    const sections = (classKeys.length > 0 ? classKeys : ["NAME"]).map((k) => ({key: k, title: `CLASSIFICATION ${k}`}));
    const perfById = new Map(perfs.map((p) => [p.id!, p]));

    let curRow = 1;
    const setThinBorder = (cell: Cell) => {
      cell.border = {top: {style: "thin"}, left: {style: "thin"}, bottom: {style: "thin"}, right: {style: "thin"}};
    };

    for (const sec of sections) {
      // ====== Шапка секции (объединённая, по ЦЕНТРУ) ======
      ws.mergeCells(curRow, 1, curRow, lastCol);
      const secCell = ws.getCell(curRow, 1);
      secCell.value = `CLASSIFICATION ${sec.key}`;
      secCell.font = {bold: true, size: 14};
      secCell.alignment = {horizontal: "center", vertical: "middle"}; // NOTE: центр
      // Без бордерів у шапці секції
      curRow += 1;

      ws.addRow([]); // разделитель
      curRow += 1;

      // ====== Строки заголовков: групповая + заголовки колонок ======
      const groupRowIdx = curRow;
      const headerRowIdx = curRow + 1;
      const groupRow = ws.getRow(groupRowIdx);
      const headerRow = ws.getRow(headerRowIdx);

      // performer пустой заголовок
      let colIdx = 1;
      groupRow.getCell(colIdx).value = "";
      headerRow.getCell(colIdx).value = "";
      headerRow.getCell(colIdx).font = {bold: true};
      headerRow.getCell(colIdx).alignment = {horizontal: "center", vertical: "middle"};
      colIdx += 1;

      // area — ЧЁРНЫЙ заголовок
      const areaH = headerRow.getCell(colIdx);
      areaH.value = "Area";
      areaH.font = {bold: true, color: {argb: "FFFFFFFF"}};
      areaH.alignment = {horizontal: "center", vertical: "middle"};
      areaH.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF000000"}} as any;
      colIdx += 1;

      // Блоки
      const blockSpans: Array<{start: number; end: number; label: string}> = [];
      for (let i = 0; i < blockDefs.length; i += 1) {
        const bd = blockDefs[i];
        const spanStart = (i === 0 ? 2 : colIdx); // первый блок захватывает колонку area, как на макете
        for (const cMeta of bd.categories) {
          const cell = headerRow.getCell(colIdx);
          cell.value = `${cMeta.categoryName}\n${cMeta.weightDisplay}`;
          cell.font = {bold: true, color: {argb: "FFFFFFFF"}};
          cell.alignment = {horizontal: "center", vertical: "middle", wrapText: true};
          // NOTE: цвет заголовка категории = цвет категории
          cell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: (cMeta.color || "#000000").replace("#", "FF")}} as any;
          colIdx += 1;
        }
        // TOTAL/PLACE в блоке — ЧЁРНЫЕ
        const tCell = headerRow.getCell(colIdx);
        tCell.value = "TOTAL";
        tCell.font = {bold: true, color: {argb: "FFFFFFFF"}};
        tCell.alignment = {horizontal: "center", vertical: "middle"};
        tCell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF000000"}} as any;
        colIdx += 1;

        const pCell = headerRow.getCell(colIdx);
        pCell.value = "PLACE";
        pCell.font = {bold: true, color: {argb: "FFFFFFFF"}};
        pCell.alignment = {horizontal: "center", vertical: "middle"};
        pCell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF000000"}} as any;
        colIdx += 1;

        blockSpans.push({start: spanStart, end: colIdx - 1, label: (bd.name || `block ${i + 1}`)});
      }

      // CLASSIFICATION (серый) + Overall (жёлтый)
      const clsStart = colIdx;
      const clsTotalCell = headerRow.getCell(colIdx);
      clsTotalCell.value = "TOTAL";
      clsTotalCell.font = {bold: true, color: {argb: "FFFFFFFF"}};
      clsTotalCell.alignment = {horizontal: "center", vertical: "middle"};
      clsTotalCell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF666666"}} as any;
      colIdx += 1;

      const clsPlaceCell = headerRow.getCell(colIdx);
      clsPlaceCell.value = "PLACE";
      clsPlaceCell.font = {bold: true, color: {argb: "FFFFFFFF"}};
      clsPlaceCell.alignment = {horizontal: "center", vertical: "middle"};
      clsPlaceCell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF666666"}} as any;
      colIdx += 1;

      const overallCell = headerRow.getCell(colIdx);
      overallCell.value = "OVERALL EVENT PLACEMENT";
      overallCell.font = {bold: true, color: {argb: "FFFF0000"}};
      overallCell.alignment = {horizontal: "center", vertical: "middle"};
      overallCell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FFFFFF00"}} as any;
      const overallCol = colIdx;
      colIdx += 1;

      // Групповые подписи блоков (ЧЁРНЫЕ) + merge
      for (const span of blockSpans) {
        ws.mergeCells(groupRowIdx, span.start, groupRowIdx, span.end);
        const gc = ws.getCell(groupRowIdx, span.start);
        gc.value = span.label;
        gc.font = {bold: true, color: {argb: "FFFFFFFF"}};
        gc.alignment = {horizontal: "center", vertical: "middle"};
        gc.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF000000"}} as any;
      }
      ws.mergeCells(groupRowIdx, clsStart, groupRowIdx, clsStart + 1);
      const clsLbl = ws.getCell(groupRowIdx, clsStart);
      clsLbl.value = "CLASSIFICATION";
      clsLbl.font = {bold: true, color: {argb: "FFFFFFFF"}};
      clsLbl.alignment = {horizontal: "center", vertical: "middle"};
      clsLbl.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF666666"}} as any;

      // overall group cell (жёлтый фон без текста)
      const grpOverall = ws.getCell(groupRowIdx, overallCol);
      grpOverall.value = "";
      grpOverall.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FFFFFF00"}} as any;

      // рамки на заголовки
      for (let r = groupRowIdx; r <= headerRowIdx; r += 1) {
        const rowH = ws.getRow(r);
        for (let c = 1; c <= lastCol; c += 1) {
          if (c === 1) continue; // без рамок у колонці A
          setThinBorder(rowH.getCell(c));
        }
      }

      // ====== Данные ======
      curRow = headerRowIdx + 1;
      const items = leaderboard
        .filter((e) => (perfById.get(e.performanceId) as any)?.classification === sec.key)
        .sort((a, b) => a.placeOverall - b.placeOverall);

      // Compute place in classification if missing: rank by total DESC (dense ranking)
      const byTotalDesc = [...items].sort((a, b) => (b.total - a.total));
      const computedPlaceMap = new Map<string, number>();
      let place = 0;
      let prevTotal: number | null = null;
      for (let i = 0; i < byTotalDesc.length; i += 1) {
        const t = byTotalDesc[i].total;
        if (prevTotal === null || t !== prevTotal) {
          place = place + 1;
          prevTotal = t;
        }
        computedPlaceMap.set(byTotalDesc[i].performanceId, place);
      }

      for (const e of items) {
        const row = ws.getRow(curRow);
        let c = 1;

        const perf = perfMap.get(e.performanceId);
        const name = e.performanceName;

        // A — название перформанса, ВЫРАВНИВАНИЕ ПО ПРАВОМУ КРАЮ
        const performerCell = row.getCell(c++);
        performerCell.value = `${name}`;
        performerCell.alignment = {horizontal: "right", vertical: "middle", wrapText: true}; // NOTE: right
        // без рамок у колонці A

        // B — город, ВЫРАВНИВАНИЕ ПО ЛЕВОМУ КРАЮ
        const areaCell = row.getCell(c++);
        const loc = (perf as any)?.location ? String((perf as any).location) : "";
        areaCell.value = loc;
        areaCell.alignment = {horizontal: "left", vertical: "middle", wrapText: true}; // NOTE: left
        setThinBorder(areaCell);

        // Средние баллы по категориям
        let scoresByCategory: Record<string, number> = {};
        try {
          const r = resultsMap.get(e.performanceId);
          if (r?.categories?.length) {
            const map = new Map<string, {sum: number; count: number}>();
            for (const it of r.categories) {
              const cur = map.get(it.categoryId) || {sum: 0, count: 0};
              map.set(it.categoryId, {sum: cur.sum + (it.score || 0), count: cur.count + 1});
            }
            scoresByCategory = Object.fromEntries(
              Array.from(map.entries()).map(([k, v]) => [k, Math.round((v.sum / v.count) * 100) / 100])
            );
          }
        } catch { scoresByCategory = {}; }

        const writeNum = (cell: Cell, val: number | string | undefined, isPlace = false, fill?: string) => {
          if (typeof val === "number") {
            cell.value = val;
            cell.numFmt = isPlace ? "0" : "0.00";
          } else if (val === "" || typeof val === "undefined") {
            cell.value = "";
          } else {
            cell.value = val as any;
          }
          cell.alignment = {horizontal: "center", vertical: "middle"}; // NOTE: всё остальное по центру
          if (fill) {
            cell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: fill}} as any;
            // Make text white on dark backgrounds for readability
            if (fill === "FF000000" || fill === "FF666666") {
              cell.font = {...(cell.font || {}), color: {argb: "FFFFFFFF"}} as any;
            }
          }
          setThinBorder(cell);
        };

        // Блоки
        for (const bd of blockDefs) {
          for (const cMeta of bd.categories) {
            writeNum(row.getCell(c++), scoresByCategory[cMeta.categoryId]);
          }
          const bTotal = (e as any).blocks?.[bd.id as string];
          const bPlace = (e as any).blockPlaces?.[bd.id as string];
          writeNum(row.getCell(c++), typeof bTotal === "number" ? bTotal : undefined, false, "FF000000"); // чорна заливка
          writeNum(row.getCell(c++), typeof bPlace === "number" ? bPlace : undefined, true, "FF000000"); // чорна заливка
        }

        // K–L: свод по классификации (по центру, СІРА заливка)
        writeNum(row.getCell(c++), e.total, false, "FF666666");
        const pic = typeof (e as any).placeInClass === "number" ? (e as any).placeInClass : computedPlaceMap.get(e.performanceId);
        writeNum(row.getCell(c++), pic, true, "FF666666");

        // M: OVERALL — ЖЁЛТАЯ ЗАЛИВКА И ДАННЫЕ
        writeNum(row.getCell(c++), e.placeOverall, true, "FFFFFF00"); // NOTE: yellow fill for data

        curRow += 1;
      }

      ws.addRow([]); // разделитель между классификациями
      curRow += 1;
    }

    const buffer = (await wb.xlsx.writeBuffer()) as unknown as Buffer;
    const bucketName = this.resolveBucketName();
    const bucket = admin.storage().bucket(bucketName);
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    const path = `events/${eventId}/exports/event-summarsy-${ts}.xlsx`;
    const file = bucket.file(path);
    await file.save(buffer, {
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      resumable: false,
      metadata: {cacheControl: "private, max-age=0, no-transform"},
    });

    const expiresIn = 15 * 60; // 15 минут
    const [url] = await file.getSignedUrl({
      action: "read",
      expires: Date.now() + expiresIn * 1000,
      version: "v4",
    } as GetSignedUrlConfig);

    return {url, path, expiresIn};
  }
}