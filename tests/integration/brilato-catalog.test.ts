import catalogue from "../../prisma/seed-data/brilato.json";
import { execFileSync } from "node:child_process";
import { beforeEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { placeOrder } from "@/lib/orders/service";
import { checkoutInput, createProduct, resetDatabase } from "../support/db";

function importCatalogue() {
    execFileSync(process.execPath, ["--import", "tsx", "prisma/seed.ts"], {
        cwd: process.cwd(), env: process.env, timeout: 15_000, stdio: "pipe",
    });
}

beforeEach(resetDatabase);

describe("Brilato catalogue import", () => {
    it("retires known demos while retaining order history and preserves merchant edits on re-import", async () => {
        const sample = await createProduct({ stock: 5 });
        const demo = await db.product.update({
            where: { id: sample.id }, data: { id: "cellar-001", sku: "CELLAR-CLASSIC-24" },
        });
        const order = await placeOrder(checkoutInput(), [{ productId: demo.id, quantity: 1 }]);

        importCatalogue();
        expect(await db.product.findUniqueOrThrow({ where: { id: demo.id } })).toMatchObject({ active: false, stockQuantity: 4 });
        expect(await db.orderItem.count({ where: { order: { reference: order.reference }, productId: demo.id } })).toBe(1);
        const tripleZone = await db.product.findUniqueOrThrow({ where: { sku: "AVI178PLATINUM" }, include: { temperatureZones: true } });
        expect(tripleZone).toMatchObject({ zones: 3, weightGrams: null });
        expect(tripleZone.temperatureZones).toHaveLength(3);
        expect(await db.product.findUniqueOrThrow({ where: { sku: "AVI45PLATINUM" } })).toMatchObject({ zones: 1, capacity: 21 });
        const real = await db.product.findUniqueOrThrow({ where: { sku: "AVI105G2" } });
        expect(real).toMatchObject({ stockStatus: "PREORDER", stockQuantity: 0, capacity: 62, widthMm: 589 });

        await db.product.update({ where: { id: real.id }, data: { priceCents: 240000, description: "Texto revisto", active: false } });
        await db.productImage.create({ data: { productId: real.id, url: "/images/custom.png", position: 1 } });
        importCatalogue();

        expect(await db.product.count({ where: { brand: { slug: "avintage" } } })).toBe(catalogue.length);
        expect(await db.product.findUniqueOrThrow({ where: { id: real.id } })).toMatchObject({ priceCents: 240000, description: "Texto revisto", active: false });
        expect(await db.productImage.count({ where: { productId: real.id } })).toBe(1);
    });
});
