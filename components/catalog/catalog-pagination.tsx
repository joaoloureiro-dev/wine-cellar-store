import Link from "next/link";
import { getCatalogPageHref, CATALOG_PAGE_SIZE } from "@/lib/catalog/pagination";
import type { CatalogQuery } from "@/lib/catalog/query";

export function CatalogPagination({ query, page, pageCount, total }: {
    query: CatalogQuery; page: number; pageCount: number; total: number;
}) {
    if (!total) return null;
    const button = "inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-5 text-sm font-semibold text-wine hover:border-wine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine";
    return (
        <nav aria-label="Páginas do catálogo" className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
            <p className="text-sm text-muted">
                {(page - 1) * CATALOG_PAGE_SIZE + 1}–{Math.min(page * CATALOG_PAGE_SIZE, total)} de {total} modelos · Página {page} de {pageCount}
            </p>
            <div className="flex gap-2">
                {page > 1 && <Link href={getCatalogPageHref(query, page - 1)} rel="prev" className={button}>Anterior</Link>}
                {page < pageCount && <Link href={getCatalogPageHref(query, page + 1)} rel="next" className={button}>Seguinte</Link>}
            </div>
        </nav>
    );
}
