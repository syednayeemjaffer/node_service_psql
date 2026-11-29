import { desc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { products } from "../db/schema.ts";

function isValidId(id) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

function isValidPrice(price) {
  return (
    (typeof price === "string" || typeof price === "number") &&
    /^\d{1,10}(\.\d{1,2})?$/.test(String(price)) &&
    Number(price) > 0
  );
}

function isValidStock(stock) {
  return Number.isInteger(stock) && stock >= 0;
}

export async function getProducts(req, res, next) {
  try {
    const result = await db
      .select()
      .from(products)
      .orderBy(desc(products.createdAt));

    return res.status(200).json({
      success: true,
      products: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getProduct(req, res, next) {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    const [product] = await db
      .select()
      .from(products)
      .where(eq(products.id, id))
      .limit(1);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    return res.status(200).json({
      success: true,
      product,
    });
  } catch (error) {
    return next(error);
  }
}

export async function createProduct(req, res, next) {
  try {
    const { name, description = "", price, stock = 0 } = req.body ?? {};

    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length > 150 ||
      typeof description !== "string" ||
      description.length > 2000 ||
      !isValidPrice(price) ||
      !isValidStock(stock)
    ) {
      return res.status(400).json({
        success: false,
        message: "Provide a valid name, description, positive price, and stock",
      });
    }

    const [product] = await db
      .insert(products)
      .values({
        name: name.trim(),
        description: description.trim(),
        price: String(price),
        stock,
      })
      .returning();

    return res.status(201).json({
      success: true,
      product,
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateProduct(req, res, next) {
  try {
    const { id } = req.params;
    const body = req.body ?? {};
    const updates = {};

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    if (body.name !== undefined) {
      if (
        typeof body.name !== "string" ||
        !body.name.trim() ||
        body.name.trim().length > 150
      ) {
        return res.status(400).json({
          success: false,
          message: "Name must be 1 to 150 characters",
        });
      }
      updates.name = body.name.trim();
    }

    if (body.description !== undefined) {
      if (
        typeof body.description !== "string" ||
        body.description.length > 2000
      ) {
        return res.status(400).json({
          success: false,
          message: "Description must be 2000 characters or fewer",
        });
      }
      updates.description = body.description.trim();
    }

    if (body.price !== undefined) {
      if (!isValidPrice(body.price)) {
        return res.status(400).json({
          success: false,
          message: "Price must be positive with up to two decimal places",
        });
      }
      updates.price = String(body.price);
    }

    if (body.stock !== undefined) {
      if (!isValidStock(body.stock)) {
        return res.status(400).json({
          success: false,
          message: "Stock must be a non-negative integer",
        });
      }
      updates.stock = body.stock;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one valid product field to update",
      });
    }

    const [product] = await db
      .update(products)
      .set(updates)
      .where(eq(products.id, id))
      .returning();

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    return res.status(200).json({
      success: true,
      product,
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteProduct(req, res, next) {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    const [deletedProduct] = await db
      .delete(products)
      .where(eq(products.id, id))
      .returning({ id: products.id });

    if (!deletedProduct) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Product deleted",
    });
  } catch (error) {
    return next(error);
  }
}