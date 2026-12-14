import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { getCatalogPage } from "@/lib/products";
import { parseCatalogQuery } from "@/lib/catalog/query";
import { createProduct, resetDatabase } from "../support/db";

beforeEach(resetDatabase);

describe("database catalogue pagination", () => {
    it("returns bounded disjoint pages with stable ordering and clamps missing pages", async () => {
        const products = [];
        for (let index = 0; index < 27; index++) products.push(await createProduct({ stock: 5 }));
        await db.product.updateMany({ data: { name: "Mesmo modelo" } });
        await db.product.update({ where: { id: products[0].id }, data: { active: false } });
        const query = parseCatalogQuery({}, { brandSlugs: [] });
        const first = await getCatalogPage(query, 1);
        const second = await getCatalogPage(query, 2);
        expect(first).toMatchObject({ total: 26, page: 1, pageCount: 2 });
        expect(first.products).toHaveLength(24);
        expect(second.products).toHaveLength(2);
        expect(new Set([...first.products, ...second.products].map((product) => product.id)).size).toBe(26);
        expect((await getCatalogPage(query, 999)).products.map((product) => product.id)).toEqual(second.products.map((product) => product.id));
    });

    it("applies all three dimensions in the query before counting and paginating", async () => {
        const one = await createProduct({ stock: 5 });
        const two = await createProduct({ stock: 5 });
        await db.product.update({ where: { id: one.id }, data: { widthMm: 595, heightMm: 1055, depthMm: 565 } });
        await db.product.update({ where: { id: two.id }, data: { widthMm: 596, heightMm: 1055, depthMm: 565 } });
        const query = parseCatalogQuery({ largura_max: "59.5", altura_max: "105.5", profundidade_max: "56.5" }, { brandSlugs: [] });
        const result = await getCatalogPage(query, 1);
        expect(result.total).toBe(1);
        expect(result.products[0].id).toBe(one.id);
        expect((await getCatalogPage({ ...query, maxDepth: 56.4 }, 1)).products).toEqual([]);
    });
});
