import { toCatalogSearchParams, type CatalogQuery } from "@/lib/catalog/query";

export const CATALOG_PAGE_SIZE = 24;

export function parseCatalogPage(value: string | string[] | undefined) {
    const text = Array.isArray(value) ? value[0] : value;
    if (!text || !/^[1-9]\d{0,5}$/.test(text)) return 1;
    return Number(text);
}

export function getCatalogPageHref(query: CatalogQuery, page: number) {
    const params = toCatalogSearchParams(query);
    if (page > 1) params.set("pagina", String(page));
    const search = params.toString();
    return search ? `/caves?${search}` : "/caves";
}
