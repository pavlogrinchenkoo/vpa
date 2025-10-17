import type { Request, Response } from "express";
import { z } from "zod";
import { withErrorHandling, createValidationOptions } from "../utils/controller-wrapper.js";
import { AppError } from "../utils/errors.js";
import { assertHost } from "../utils/assert.js";
import { BlockModel } from "../models/blocks.model.js";

const createSchema = z.object({
  name: z.string().min(1).max(100),
  key: z.string().regex(/^[a-z0-9_-]+$/i, "Invalid key format"),
  order: z.number().int().nonnegative().optional(),
  color: z.string().max(50).optional().nullable(),
});

const updateSchema = z.object({
  blockId: z.string().min(1),
  name: z.string().min(1).max(100).optional(),
  key: z.string().regex(/^[a-z0-9_-]+$/i, "Invalid key format").optional(),
  order: z.number().int().nonnegative().optional(),
  color: z.string().max(50).optional().nullable(),
});

const deleteSchema = z.object({
  blockId: z.string().min(1),
});

export class BlocksController {
  private model = new BlockModel();

  list = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const { eventId } = req.params as { eventId: string };
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);
      const items = await this.model.list(eventId);
      res.status(200).json(items);
    },
    createValidationOptions(undefined, "BlocksController.list", "Failed to list blocks", "LIST_BLOCKS_ERROR")
  );

  create = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const { eventId } = req.params as { eventId: string };
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const payload = req.body as z.infer<typeof createSchema>;
      const created = await this.model.create(eventId, {
        name: payload.name,
        key: payload.key,
        order: typeof payload.order === "number" ? payload.order : undefined as unknown as number,
        color: payload.color ?? undefined,
      });
      res.status(201).json(created);
    },
    createValidationOptions(createSchema, "BlocksController.create", "Failed to create block", "CREATE_BLOCK_ERROR")
  );

  update = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const { eventId } = req.params as { eventId: string };
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const { blockId, ...rest } = req.body as z.infer<typeof updateSchema>;
      const updated = await this.model.update(eventId, blockId, rest);
      if (!updated) throw new AppError("Block not found", 404, "BLOCK_NOT_FOUND");
      res.status(200).json(updated);
    },
    createValidationOptions(updateSchema, "BlocksController.update", "Failed to update block", "UPDATE_BLOCK_ERROR")
  );

  delete = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const { eventId } = req.params as { eventId: string };
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const { blockId } = req.body as z.infer<typeof deleteSchema>;
      const ok = await this.model.delete(eventId, blockId);
      if (!ok) throw new AppError("Block not found", 404, "BLOCK_NOT_FOUND");
      res.status(200).json({ success: true });
    },
    createValidationOptions(deleteSchema, "BlocksController.delete", "Failed to delete block", "DELETE_BLOCK_ERROR")
  );
}

export const blocksController = new BlocksController();
