import admin from "firebase-admin";
import ExcelJS from "exceljs";
import type {GetSignedUrlConfig} from "@google-cloud/storage";
import {LeaderboardModel} from "../models/leaderboard.model.js";
import {ResultsModel} from "../models/results.model.js";
import {PerformanceModel} from "../models/performances.js";
import {BlockModel} from "../models/blocks.model.js";
import {getFirebaseClientConfig} from "../config/firebase.js";
import type {PerformanceResultDoc} from "../types/results.js";

export class ExportService {
  private leaderboardModel = new LeaderboardModel();
  private resultsModel = new ResultsModel();
  private perfModel = new PerformanceModel();
  private blockModel = new BlockModel();

  private resolveBucketName(): string {
    const clientCfg = getFirebaseClientConfig();
    const proj = process.env.GCLOUD_PROJECT || process.env.FB_PROJECT_ID || clientCfg.projectId;
    return process.env.FB_STORAGE_BUCKET || clientCfg.storageBucket || `${proj}.appspot.com`;
  }

  async exportEventExcel(eventId: string): Promise<{url: string; path: string; expiresIn: number}> {
    // Load data
    const [leaderboard, results, _perfs, blocksRaw] = await Promise.all([
      this.leaderboardModel.listAll(eventId),
      this.resultsModel.list(eventId),
      this.perfModel.list(eventId),
      this.blockModel.list(eventId),
    ]);
    const blocks = [...blocksRaw].sort((a, b) => (Number(a.order ?? 0) - Number(b.order ?? 0)));

    // Build workbook
    const wb = new ExcelJS.Workbook();
    wb.creator = "VPA";
    wb.created = new Date();

    // Sheet 1: Leaderboard (Screen #3)
    const sh1 = wb.addWorksheet("Leaderboard");
    const cols: Array<{header: string; key: string; width?: number}> = [
      {header: "Place", key: "placeOverall", width: 8},
      {header: "Performance", key: "performanceName", width: 32},
      {header: "Class", key: "classification", width: 12},
      {header: "Total", key: "total", width: 10},
    ];
    // Add dynamic block columns after Total
    for (const b of blocks) cols.push({header: b.name, key: `blk_${b.id}`, width: 10});
    sh1.columns = cols as any;
    leaderboard
      .sort((a, b) => a.placeOverall - b.placeOverall)
      .forEach((e) => {
        const row: Record<string, unknown> = {
          placeOverall: e.placeOverall,
          performanceName: e.performanceName,
          classification: e.classification ?? "",
          total: e.total,
        };
        for (const b of blocks) row[`blk_${b.id}`] = e.blocks?.[b.id] ?? "";
        sh1.addRow(row);
      });

    // Sheet 2: Performance Details (Screen #2)
    const sh2 = wb.addWorksheet("Performance Details");
    // Header row style
    const addHeader = (ws: ExcelJS.Worksheet, title: string) => {
      const row = ws.addRow([title]);
      row.font = {bold: true, size: 14};
    };

    const addSubHeader = (ws: ExcelJS.Worksheet, kv: Array<[string, string | number | null | undefined]>) => {
      for (const [k, v] of kv) ws.addRow([k, v ?? ""]);
    };

    const addTableHeader = (ws: ExcelJS.Worksheet) => {
      const row = ws.addRow(["Category", "Color", "Weight", "Judge Id", "Judge Name", "Score"]);
      row.font = {bold: true};
    };

    const resultsMap = new Map<string, PerformanceResultDoc>(results.map((r) => [r.performanceId, r]));
    for (const l of leaderboard) {
      addHeader(sh2, `${l.performanceName}`);
      const res = resultsMap.get(l.performanceId);
      const kv: Array<[string, string | number | null | undefined]> = [
        ["Classification", l.classification ?? ""],
        ["Total", l.total],
      ];
      for (const b of blocks) kv.push([b.name, res?.blocks?.[b.id] ?? null]);
      addSubHeader(sh2, kv);
      sh2.addRow([""]); // spacer
      addTableHeader(sh2);
      (res?.categories ?? []).forEach((c) => {
        sh2.addRow([
          c.categoryName,
          c.color,
          c.weight,
          c.judgeId,
          c.judgeName ?? "",
          c.score,
        ]);
      });
      sh2.addRow([""]); // spacer between performances
    }

    // Sheet 3: Blocks meta
    if (blocks.length > 0) {
      const sh3 = wb.addWorksheet("Blocks");
      sh3.columns = [
        {header: "ID", key: "id", width: 28},
        {header: "Name", key: "name", width: 18},
        {header: "Key", key: "key", width: 16},
        {header: "Order", key: "order", width: 8},
        {header: "Color", key: "color", width: 12},
      ] as any;
      for (const b of blocks) sh3.addRow({id: b.id, name: b.name, key: b.key, order: b.order, color: b.color ?? "" });
    }

    // Write to buffer and upload
    // ExcelJS returns a browser-compatible buffer type; cast through unknown for Node Buffer
    const buffer = (await wb.xlsx.writeBuffer()) as unknown as Buffer;
    const bucketName = this.resolveBucketName();
    const bucket = admin.storage().bucket(bucketName);
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    const path = `events/${eventId}/exports/leaderboard-${ts}.xlsx`;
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
