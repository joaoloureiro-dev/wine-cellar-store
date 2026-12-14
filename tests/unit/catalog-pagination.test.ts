import { describe, expect, it } from "vitest";
import { getCatalogPageHref, parseCatalogPage } from "@/lib/catalog/pagination";
import { clearCatalogFilters, countActiveFilters, parseCatalogQuery, toCatalogSearchParams } from "@/lib/catalog/query";

describe("catalogue pagination and dimensions", () => {
    it("bounds page input and preserves filters in page links", () => {
        expect(parseCatalogPage("2")).toBe(2);
        for (const value of ["0", "-1", "1.5", "Infinity", "1000000", "<script>"]) {
            expect(parseCatalogPage(value)).toBe(1);
        }
        const query = parseCatalogQuery({ marca: "avintage", ordenar: "preco-desc", altura_max: "105.5" }, { brandSlugs: ["avintage"] });
        const params = new URL(getCatalogPageHref(query, 2), "https://shop.test").searchParams;
        expect(params.get("pagina")).toBe("2");
        expect(params.get("marca")).toBe("avintage");
        expect(params.get("ordenar")).toBe("preco-desc");
        expect(params.get("altura_max")).toBe("105.5");
        expect(getCatalogPageHref(query, 1)).not.toContain("pagina=");
    });

    it("validates decimal dimensions, round-trips and clears them with the other filters", () => {
        const query = parseCatalogQuery({ largura_max: "59.5", altura_max: "105.5", profundidade_max: "56.5" }, { brandSlugs: [] });
        expect(query).toMatchObject({ maxWidth: 59.5, maxHeight: 105.5, maxDepth: 56.5 });
        expect(countActiveFilters(query)).toBe(3);
        expect(parseCatalogQuery(Object.fromEntries(toCatalogSearchParams(query)), { brandSlugs: [] })).toEqual(query);
        expect(countActiveFilters(clearCatalogFilters(query))).toBe(0);
        expect(parseCatalogQuery({ altura_max: "-10", profundidade_max: "NaN" }, { brandSlugs: [] })).toMatchObject({ maxHeight: undefined, maxDepth: undefined });
    });
});
