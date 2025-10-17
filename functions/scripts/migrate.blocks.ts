#!/usr/bin/env tsx
/*
  Migrate events to Blocks model.
  - Create default blocks (Music/Visual) if none exist
  - For each category, set category.blockId based on legacy category.blockKey or event.settings mappings; fallback to Music
  - Set event.settings.tieBreakBlockId to Music by default if not set

  Usage:
    tsx scripts/migrate.blocks.ts              # process all events
    tsx scripts/migrate.blocks.ts <eventId>    # process single event
*/
import { initializeFirebaseAdmin, getFirestore } from "../src/config/firebase.js";
import { eventsCol, categoriesCol, eventDoc, blocksCol } from "../src/utils/firestore.js";
import type { Block, Category, Event } from "../src/types/event.js";

async function ensureDefaultBlocks(eventId: string): Promise<{ musicId: string; visualId: string; blocks: Array<{id: string} & Block> }> {
  const db = getFirestore();
  const snap = await blocksCol(eventId).get();
  const existing = snap.docs.map(d => ({ id: d.id, ...(d.data() as Block) }));
  const byKey = new Map(existing.map(b => [(b as any).key, b] as const));

  const results: Array<{ id: string } & Block> = [...existing];
  async function create(name: string, key: string, order: number, color?: string | null) {
    const ref = await blocksCol(eventId).add({ name, key, order, color: color ?? null, createdAt: new Date(), updatedAt: new Date() } as any);
    const doc = await ref.get();
    const b = {id: ref.id, ...(doc.data() as Block)};
    results.push(b);
    byKey.set(key, b);
    return b;
  }

  const music = byKey.get("music") || await create("Music", "music", 1, "#60a5fa");
  const visual = byKey.get("visual") || await create("Visual", "visual", 2, "#f59e0b");
  return { musicId: music.id!, visualId: visual.id!, blocks: results };
}

async function migrateEvent(eventId: string): Promise<void> {
  console.info(`[MigrateBlocks] Event start`, { eventId });

  const evRef = eventDoc(eventId);
  const evSnap = await evRef.get();
  if (!evSnap.exists) { console.warn(`[MigrateBlocks] Event not found`, { eventId }); return; }
  const ev = evSnap.data() as Event;

  const { musicId, visualId, blocks } = await ensureDefaultBlocks(eventId);
  const blockKeyToId = new Map<string, string>([
    ["music", musicId],
    ["visual", visualId],
  ]);

  // Legacy settings mapping support
  const settingsRaw = (ev as unknown as { settings?: any })?.settings || {};
  const blockMap: Record<string, string> | undefined = (settingsRaw?.blockMap && typeof settingsRaw.blockMap === "object") ? settingsRaw.blockMap : undefined;
  const legacyBlocks = settingsRaw?.blocks;
  const legacyMap: Record<string, string> = {};
  if (!blockMap && legacyBlocks) {
    if (Array.isArray(legacyBlocks.music)) for (const id of legacyBlocks.music) legacyMap[id] = "music";
    if (Array.isArray(legacyBlocks.visual)) for (const id of legacyBlocks.visual) legacyMap[id] = "visual";
  }

  // Categories migration
  const catSnap = await categoriesCol(eventId).get();
  for (const d of catSnap.docs) {
    const c = d.data() as Category | (Category & { blockKey?: "music" | "visual" | null });
    const hasBlockId = !!(c as any).blockId;
    if (hasBlockId) continue;

    // Prefer category.blockKey
    let targetKey: string | null | undefined = (c as any)?.blockKey ?? null;
    // Fallback to settings mapping by categoryId
    if (!targetKey) {
      const mapped = (blockMap && (blockMap as any)[d.id]) || legacyMap[d.id];
      if (mapped === "music" || mapped === "visual") targetKey = mapped;
    }
    const assignId = blockKeyToId.get(targetKey || "") || musicId;

    await d.ref.update({ blockId: assignId, updatedAt: new Date() });
    console.info(`[MigrateBlocks] Category updated`, { eventId, categoryId: d.id, blockId: assignId, via: targetKey ? "key" : (blockMap || legacyMap ? "settings" : "default") });
  }

  // Tie-break default to Music if not set
  const nextSettings = { ...(settingsRaw || {}) };
  if (!nextSettings.tieBreakBlockId) nextSettings.tieBreakBlockId = musicId;
  nextSettings.blocksEnabled = true;
  await evRef.update({ settings: nextSettings, updatedAt: new Date() });
  console.info(`[MigrateBlocks] Event settings updated`, { eventId, tieBreakBlockId: nextSettings.tieBreakBlockId });

  console.info(`[MigrateBlocks] Event done`, { eventId, blocks: blocks.length, categories: catSnap.size });
}

async function main() {
  initializeFirebaseAdmin();
  // touch
  getFirestore();

  const argEventId = process.argv[2];
  if (argEventId) { await migrateEvent(argEventId); return; }

  const snap = await eventsCol().get();
  const ids = snap.docs.map(d => d.id);
  for (const id of ids) await migrateEvent(id);
  console.info(`[MigrateBlocks] All done`, { count: ids.length });
}

main().catch((err) => {
  console.error(`[MigrateBlocks] Error`, err);
  process.exitCode = 1;
});
