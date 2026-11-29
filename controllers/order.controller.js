import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { orders, products } from "../db/schema.ts";

function createOrderError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function toCents(price) {
  const [whole, fraction = ""] = String(price).split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function fromCents(cents) {
  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}

export async function placeOrder(req, res, next) {
  try {
    const { productId, quantity } = req.body ?? {};

    if (
      typeof productId !== "string" ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 1000
    ) {
      return res.status(400).json({
        success: false,
        message: "Provide a product ID and a quantity from 1 to 1000",
      });
    }

    const order = await db.transaction(async (tx) => {
      // Decrement stock only if the product has enough available.
      const [product] = await tx
        .update(products)
        .set({
          stock: sql`${products.stock} - ${quantity}`,
        })
        .where(
          and(
            eq(products.id, productId),
            gte(products.stock, quantity),
          ),
        )
        .returning({
          id: products.id,
          price: products.price,
        });

      if (!product) {
        const [existingProduct] = await tx
          .select({ id: products.id })
          .from(products)
          .where(eq(products.id, productId))
          .limit(1);

        if (!existingProduct) {
          throw createOrderError(404, "Product not found");
        }

        throw createOrderError(409, "Not enough product stock");
      }

      const unitPriceCents = toCents(product.price);
      const totalPrice = fromCents(unitPriceCents * BigInt(quantity));

      const [newOrder] = await tx
        .insert(orders)
        .values({
          userId: req.user.id,
          productId: product.id,
          quantity,
          unitPrice: product.price,
          totalPrice,
        })
        .returning();

      return newOrder;
    });

    return res.status(201).json({
      success: true,
      order,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getMyOrders(req, res, next) {
  try {
    const userOrders = await db
      .select()
      .from(orders)
      .where(eq(orders.userId, req.user.id))
      .orderBy(desc(orders.createdAt));

    return res.status(200).json({
      success: true,
      orders: userOrders,
    });
  } catch (error) {
    return next(error);
  }
}

export async function cancelOrder(req, res, next) {
  try {
    const { id } = req.params;

    const cancelledOrder = await db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.id, id),
            eq(orders.userId, req.user.id),
          ),
        )
        .limit(1);

      if (!order) {
        throw createOrderError(404, "Order not found");
      }

      if (order.status !== "placed") {
        throw createOrderError(409, "Only placed orders can be cancelled");
      }

      const [updatedOrder] = await tx
        .update(orders)
        .set({
          status: "cancelled",
          cancelledAt: new Date(),
        })
        .where(
          and(
            eq(orders.id, id),
            eq(orders.userId, req.user.id),
            eq(orders.status, "placed"),
          ),
        )
        .returning();

      if (!updatedOrder) {
        throw createOrderError(409, "Order can no longer be cancelled");
      }

      await tx
        .update(products)
        .set({
          stock: sql`${products.stock} + ${order.quantity}`,
        })
        .where(eq(products.id, order.productId));

      return updatedOrder;
    });

    return res.status(200).json({
      success: true,
      order: cancelledOrder,
    });
  } catch (error) {
    return next(error);
  }
}