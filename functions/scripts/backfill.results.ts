#!/usr/bin/env tsx
/*
  Backfill materialized results and leaderboard for existing events.
  Usage:
    tsx scripts/backfill.results.ts                # process all events
    tsx scripts/backfill.results.ts <eventId>      # process single event
*/
import {initializeFirebaseAdmin, getFirestore} from "../src/config/firebase.js";
import {eventsCol} from "../src/utils/firestore.js";
import {PerformanceModel} from "../src/models/performances.js";
import {ResultsService} from "../src/services/results.service.js";

async function processEvent(eventId: string): Promise<void> {
  const perfModel = new PerformanceModel();
  const svc = new ResultsService();
  const t0 = Date.now();
  console.info(`[Backfill] Start event`, {eventId});
  const perfs = await perfModel.list(eventId);
  for (const p of perfs) {
    await svc.computePerformanceResults(eventId, p.id!);
  }
  const n = await svc.computeEventLeaderboard(eventId);
  const dt = Date.now() - t0;
  console.info(`[Backfill] Done event`, {eventId, performances: perfs.length, leaderboard: n, ms: dt});
}

async function main(): Promise<void> {
  initializeFirebaseAdmin();
  // Touch Firestore to ensure client initialized
  getFirestore();

  const argEventId = process.argv[2];
  if (argEventId) {
    await processEvent(argEventId);
    return;
  }

  const snap = await eventsCol().get();
  const ids = snap.docs.map((d) => d.id);
  console.info(`[Backfill] Found events`, {count: ids.length});
  for (const id of ids) {
    await processEvent(id);
  }
  console.info(`[Backfill] All done`);
}

main().catch((err) => {
  console.error(`[Backfill] Error`, err);
  process.exitCode = 1;
});
