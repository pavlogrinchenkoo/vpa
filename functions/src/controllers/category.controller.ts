import type {Request, Response} from "express";
import {z} from "zod";
import {withErrorHandling, createValidationOptions} from "../utils/controller-wrapper.js";
import {AppError} from "../utils/errors.js";
import {assertHost} from "../utils/assert.js";
import {normalizeWeight} from "../utils/firestore.js";
import {CategoryModel} from "../models/categories.js";
import type {Category} from "../types/event.js";
import {getAuth} from "../config/firebase.js";
import {BlockModel} from "../models/blocks.model.js";

const upsertSchema = z.object({
  categoryId: z.string().min(1).optional(),
  name: z.string().min(1).max(100),
  color: z.string().min(1).max(50),
  weight: z.number(), // will be normalized 0..1 or 0..100
  blockId: z.string().min(1),
  judgeEmail: z.string().email().optional().nullable(),
});

const deleteSchema = z.object({
  categoryId: z.string().min(1),
});

export class CategoryController {
  private model = new CategoryModel();

  upsert = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const {categoryId, name, color, weight, judgeEmail, blockId} = req.body as z.infer<typeof upsertSchema>;
      const normalizedWeight = normalizeWeight(weight);

      // Validate block exists
      const bm = new BlockModel();
      const block = await bm.get(eventId, blockId);
      if (!block) throw new AppError("Block not found", 404, "BLOCK_NOT_FOUND");

      let judgeId: string | null = null;
      if (judgeEmail) {
        try {
          const user = await getAuth().getUserByEmail(judgeEmail);
          judgeId = user.uid;
        } catch {
          throw new AppError("Judge email not found", 404, "JUDGE_NOT_FOUND");
        }
      }

      const payload: Omit<Category, "id" | "createdAt" | "updatedAt"> = {
        name,
        color,
        weight: normalizedWeight,
        judgeId,
        blockId,
      };

      // Determine email to echo back in response for UI convenience
      // Prefer the provided judgeEmail; otherwise, try resolving from judgeId (if set)
      let judgeEmailOut: string | null = null;
      if (typeof judgeEmail === "string") {
        judgeEmailOut = judgeEmail;
      } else if (judgeId) {
        try {
          const u = await getAuth().getUser(judgeId);
          judgeEmailOut = u.email ?? null;
        } catch {
          // ignore
        }
      }

      if (categoryId) {
        const updated = await this.model.update(eventId, categoryId, payload);
        if (!updated) throw new AppError("Category not found", 404, "CATEGORY_NOT_FOUND");
        res.status(200).json({...updated, judgeEmail: judgeEmailOut});
      } else {
        const created = await this.model.create(eventId, payload);
        // Echo judgeEmail in response for convenience (used by UI)
        res.status(201).json({...created, judgeEmail: judgeEmailOut});
      }
    },
    createValidationOptions(
      upsertSchema,
      "CategoryController.upsert",
      "Failed to upsert category",
      "UPSERT_CATEGORY_ERROR"
    )
  );

  delete = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      const {categoryId} = req.body as z.infer<typeof deleteSchema>;
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const ok = await this.model.delete(eventId, categoryId);
      if (!ok) throw new AppError("Category not found", 404, "CATEGORY_NOT_FOUND");
      res.status(200).json({success: true});
    },
    createValidationOptions(
      deleteSchema,
      "CategoryController.delete",
      "Failed to delete category",
      "DELETE_CATEGORY_ERROR"
    )
  );

  list = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);
      const items = await this.model.list(eventId);
      res.status(200).json(items);
    },
    createValidationOptions(
      undefined,
      "CategoryController.list",
      "Failed to list categories",
      "LIST_CATEGORIES_ERROR"
    )
  );
}

export const categoryController = new CategoryController();
