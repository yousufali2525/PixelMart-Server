import { ObjectId, Document, Filter } from "mongodb";
import { getDB } from "../../config/db";

export interface CategoryDocument extends Document {
  _id: ObjectId | string;
  name: string;
  slug: string;
  description?: string;
  image?: string;
  createdAt: Date;
  updatedAt: Date;
}

const categoriesCollection = () => getDB().collection<CategoryDocument>("categories");

const createServiceError = (message: string, statusCode: number) => {
  return Object.assign(new Error(message), { statusCode });
};

const generateSlug = (name: string): string => {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
};

export const listCategoriesService = async () => {
  const collection = categoriesCollection();
  const categories = await collection.find({}).sort({ name: 1 }).toArray();
  return categories.map((cat) => ({
    ...cat,
    id: cat._id.toString(),
  }));
};

export const getCategoryByIdService = async (id: string) => {
  const collection = categoriesCollection();
  let query: Filter<CategoryDocument> = {};
  if (ObjectId.isValid(id)) {
    query = { _id: new ObjectId(id) } as Filter<CategoryDocument>;
  } else {
    query = { slug: id } as Filter<CategoryDocument>;
  }

  const category = await collection.findOne(query);
  if (!category) {
    throw createServiceError("Category not found", 404);
  }
  return {
    ...category,
    id: category._id.toString(),
  };
};

export const createCategoryService = async (input: {
  name: string;
  description?: string;
  image?: string;
}) => {
  if (!input.name || !input.name.trim()) {
    throw createServiceError("Category name is required", 400);
  }

  const collection = categoriesCollection();
  const slug = generateSlug(input.name);
  if (!slug) {
    throw createServiceError("Category name is invalid", 400);
  }

  const existing = await collection.findOne({ slug } as Filter<CategoryDocument>);
  if (existing) {
    throw createServiceError("Category with this name or slug already exists", 400);
  }

  const now = new Date();
  const newCategory = {
    name: input.name.trim(),
    slug,
    description: input.description?.trim() || "",
    image: input.image?.trim() || "",
    createdAt: now,
    updatedAt: now,
  };

  const result = await collection.insertOne(newCategory as any);
  const created = await collection.findOne({ _id: result.insertedId });

  return {
    ...created,
    id: result.insertedId.toString(),
  };
};

export const updateCategoryService = async (
  id: string,
  input: { name?: string; description?: string; image?: string }
) => {
  if (!ObjectId.isValid(id)) {
    throw createServiceError("Invalid category ID", 400);
  }

  const collection = categoriesCollection();
  const categoryId = new ObjectId(id);

  const existing = await collection.findOne({ _id: categoryId } as Filter<CategoryDocument>);
  if (!existing) {
    throw createServiceError("Category not found", 404);
  }

  const updateFields: Record<string, unknown> = {
    updatedAt: new Date(),
  };

  if (input.name !== undefined) {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw createServiceError("Category name cannot be empty", 400);
    }
    const nextSlug = generateSlug(trimmedName);
    if (!nextSlug) {
      throw createServiceError("Category name is invalid", 400);
    }
    updateFields.name = trimmedName;
    updateFields.slug = nextSlug;
    const slugConflict = await collection.findOne({
      slug: nextSlug,
      _id: { $ne: categoryId },
    } as Filter<CategoryDocument>);
    if (slugConflict) {
      throw createServiceError("Category with this name already exists", 400);
    }
  }

  if (input.description !== undefined) {
    updateFields.description = input.description.trim();
  }

  if (input.image !== undefined) {
    updateFields.image = input.image.trim();
  }

  await collection.updateOne({ _id: categoryId }, { $set: updateFields });

  const updated = await collection.findOne({ _id: categoryId });
  return {
    ...updated,
    id: updated?._id.toString(),
  };
};

export const deleteCategoryService = async (id: string) => {
  if (!ObjectId.isValid(id)) {
    throw createServiceError("Invalid category ID", 400);
  }

  const collection = categoriesCollection();
  const categoryId = new ObjectId(id);

  const existing = await collection.findOne({ _id: categoryId } as Filter<CategoryDocument>);
  if (!existing) {
    throw createServiceError("Category not found", 404);
  }

  const productsCollection = getDB().collection("products");
  const productCount = await productsCollection.countDocuments({
    $or: [{ categoryId: id }, { categoryId: categoryId }],
  });

  if (productCount > 0) {
    throw createServiceError("Cannot delete category with associated products", 400);
  }

  await collection.deleteOne({ _id: categoryId });
  return { message: "Category deleted successfully" };
};
