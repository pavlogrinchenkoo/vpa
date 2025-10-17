import { blocksCol, blockDoc, serverTimestamp } from "../utils/firestore.js";
import type { Block } from "../types/event.js";
import { AppError } from "../utils/errors.js";

export class BlockModel {
  async list(eventId: string): Promise<Array<{ id: string } & Block>> {
    try {
      // Order only by 'order' to avoid requiring a composite index (order + createdAt)
      // Frontend may further stabilize the display if needed.
      const snap = await blocksCol(eventId).orderBy("order", "asc").get();
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Block) }));
    } catch (error) {
      throw new AppError(`Failed to list blocks: ${error}`, 500, "LIST_BLOCKS_ERROR");
    }
  }

  async get(eventId: string, blockId: string): Promise<({ id: string } & Block) | null> {
    try {
      const ref = blockDoc(eventId, blockId);
      const snap = await ref.get();
      if (!snap.exists) return null;
      return { id: ref.id, ...(snap.data() as Block) };
    } catch (error) {
      throw new AppError(`Failed to get block: ${error}`, 500, "GET_BLOCK_ERROR");
    }
  }

  private async assertKeyUnique(eventId: string, key: string, excludeId?: string): Promise<void> {
    const q = await blocksCol(eventId).where("key", "==", key).limit(1).get();
    const doc = q.docs[0];
    if (doc && (!excludeId || doc.id !== excludeId)) {
      throw new AppError(`Block key '${key}' already exists`, 400, "BLOCK_KEY_NOT_UNIQUE");
    }
  }

  private async nextOrder(eventId: string): Promise<number> {
    const q = await blocksCol(eventId).orderBy("order", "desc").limit(1).get();
    const last = q.docs[0]?.data() as Block | undefined;
    return typeof last?.order === "number" ? last.order + 1 : 1;
  }

  async create(eventId: string, data: Omit<Block, "id" | "createdAt" | "updatedAt">): Promise<{ id: string } & Block> {
    try {
      if (!data || typeof data.name !== "string" || typeof data.key !== "string") {
        throw new AppError("Invalid block payload", 400, "INVALID_BLOCK_PAYLOAD");
      }
      const key = data.key.trim();
      if (!key) throw new AppError("Block key is required", 400, "BLOCK_KEY_REQUIRED");
      await this.assertKeyUnique(eventId, key);

      const order = typeof data.order === "number" && data.order >= 0 ? data.order : await this.nextOrder(eventId);

      const ref = await blocksCol(eventId).add({
        name: data.name,
        key,
        order,
        color: data.color ?? null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const snap = await ref.get();
      return { id: ref.id, ...(snap.data() as Block) };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(`Failed to create block: ${error}`, 500, "CREATE_BLOCK_ERROR");
    }
  }

  async update(eventId: string, blockId: string, data: Partial<Omit<Block, "id" | "createdAt" | "updatedAt">>): Promise<({ id: string } & Block) | null> {
    try {
      const ref = blockDoc(eventId, blockId);
      const snap = await ref.get();
      if (!snap.exists) return null;

      const patch: Record<string, unknown> = {};
      if (typeof data.name === "string") patch.name = data.name;
      if (typeof data.key === "string") {
        const key = data.key.trim();
        if (!key) throw new AppError("Block key is required", 400, "BLOCK_KEY_REQUIRED");
        await this.assertKeyUnique(eventId, key, blockId);
        patch.key = key;
      }
      if (typeof data.order === "number") patch.order = data.order;
      if (typeof data.color === "string" || data.color === null) patch.color = data.color ?? null;

      patch.updatedAt = serverTimestamp();

      await ref.update(patch);
      const updated = await ref.get();
      return { id: ref.id, ...(updated.data() as Block) };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(`Failed to update block: ${error}`, 500, "UPDATE_BLOCK_ERROR");
    }
  }

  async delete(eventId: string, blockId: string): Promise<boolean> {
    try {
      const ref = blockDoc(eventId, blockId);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.delete();
      return true;
    } catch (error) {
      throw new AppError(`Failed to delete block: ${error}`, 500, "DELETE_BLOCK_ERROR");
    }
  }
}
