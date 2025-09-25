import {categoriesCol, categoryDoc, serverTimestamp} from "../utils/firestore.js";
import type {Category} from "../types/event.js";
import {AppError} from "../utils/errors.js";

export class CategoryModel {
  async list(eventId: string): Promise<Array<{id: string} & Category>> {
    try {
      const snap = await categoriesCol(eventId).orderBy("createdAt", "desc").get();
      return snap.docs.map((d) => ({id: d.id, ...(d.data() as Category)}));
    } catch (error) {
      throw new AppError(`Failed to list categories: ${error}`, 500, "LIST_CATEGORIES_ERROR");
    }
  }

  async create(eventId: string, data: Omit<Category, "id" | "createdAt" | "updatedAt">): Promise<{id: string} & Category> {
    try {
      const ref = await categoriesCol(eventId).add({
        ...data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const snap = await ref.get();
      return {id: ref.id, ...(snap.data() as Category)};
    } catch (error) {
      throw new AppError(`Failed to create category: ${error}`, 500, "CREATE_CATEGORY_ERROR");
    }
  }

  async update(eventId: string, categoryId: string, data: Partial<Omit<Category, "id" | "createdAt" | "updatedAt">>): Promise<({id: string} & Category) | null> {
    try {
      const ref = categoryDoc(eventId, categoryId);
      const snap = await ref.get();
      if (!snap.exists) return null;
      await ref.update({...data, updatedAt: serverTimestamp()});
      const updated = await ref.get();
      return {id: ref.id, ...(updated.data() as Category)};
    } catch (error) {
      throw new AppError(`Failed to update category: ${error}`, 500, "UPDATE_CATEGORY_ERROR");
    }
  }

  async delete(eventId: string, categoryId: string): Promise<boolean> {
    try {
      const ref = categoryDoc(eventId, categoryId);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.delete();
      return true;
    } catch (error) {
      throw new AppError(`Failed to delete category: ${error}`, 500, "DELETE_CATEGORY_ERROR");
    }
  }
}
