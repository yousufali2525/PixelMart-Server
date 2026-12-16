import { Request, Response } from "express";
import {
  listCategoriesService,
  getCategoryByIdService,
  createCategoryService,
  updateCategoryService,
  deleteCategoryService,
} from "./service";

export const listCategories = async (req: Request, res: Response): Promise<void> => {
  const categories = await listCategoriesService();
  res.status(200).json({ success: true, data: categories });
};

export const getCategory = async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id || "");
  const category = await getCategoryByIdService(id);
  res.status(200).json({ success: true, data: category });
};

export const createCategory = async (req: Request, res: Response): Promise<void> => {
  const { name, description, image } = req.body || {};
  const category = await createCategoryService({ name, description, image });
  res.status(201).json({ success: true, data: category, message: "Category created successfully" });
};

export const updateCategory = async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id || "");
  const { name, description, image } = req.body || {};
  const category = await updateCategoryService(id, { name, description, image });
  res.status(200).json({ success: true, data: category, message: "Category updated successfully" });
};

export const deleteCategory = async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id || "");
  const result = await deleteCategoryService(id);
  res.status(200).json({ success: true, ...result });
};
