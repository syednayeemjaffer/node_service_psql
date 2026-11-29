import {
    integer,
    numeric,
    pgTable,
    text,
    timestamp,
    uuid,
    varchar,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
    id: uuid().defaultRandom().primaryKey(),
    name: varchar({ length: 100 }).notNull(),
    address: varchar({ length: 250 }).notNull().default(""),
    email: varchar({ length: 254 }).notNull().unique(),
    password: text(),
    googleId: varchar("google_id", { length: 255 }).unique(),
    role: varchar({ length: 20 }).notNull().default("user"),
    createdAt: timestamp("created_at", {
        withTimezone: true,
        mode: "date",
    })
        .notNull()
        .defaultNow(),
    updatedAt: timestamp("updated_at", {
        withTimezone: true,
        mode: "date",
    })
        .notNull()
        .defaultNow()
        .$onUpdate(() => new Date()),
});

export const products = pgTable("products", {
    id: uuid().defaultRandom().primaryKey(),
    name: varchar({ length: 150 }).notNull(),
    description: varchar({ length: 2000 }).notNull().default(""),
    // PostgreSQL numeric stores prices exactly; Drizzle returns this value as a string.
    price: numeric({ precision: 12, scale: 2 }).notNull(),
    stock: integer().notNull().default(0),
    createdAt: timestamp("created_at", {
        withTimezone: true,
        mode: "date",
    })
        .notNull()
        .defaultNow(),
    updatedAt: timestamp("updated_at", {
        withTimezone: true,
        mode: "date",
    })
        .notNull()
        .defaultNow()
        .$onUpdate(() => new Date()),
});

export const orders = pgTable("orders", {
    id: uuid().defaultRandom().primaryKey(),
    userId: uuid("user_id")
        .notNull()
        .references(() => users.id),
    productId: uuid("product_id")
        .notNull()
        .references(() => products.id),
    quantity: integer().notNull(),
    unitPrice: numeric("unit_price", {
        precision: 12,
        scale: 2,
    }).notNull(),
    totalPrice: numeric("total_price", {
        precision: 12,
        scale: 2,
    }).notNull(),
    status: varchar({ length: 20 }).notNull().default("placed"),
    cancelledAt: timestamp("cancelled_at", {
        withTimezone: true,
        mode: "date",
    }),
    createdAt: timestamp("created_at", {
        withTimezone: true,
        mode: "date",
    })
        .notNull()
        .defaultNow(),
    updatedAt: timestamp("updated_at", {
        withTimezone: true,
        mode: "date",
    })
        .notNull()
        .defaultNow()
        .$onUpdate(() => new Date()),
});
