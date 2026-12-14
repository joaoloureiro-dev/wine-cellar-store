import { redirect } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";

import { CatalogPagination } from "@/components/catalog/catalog-pagination";
import { getCatalogPageHref, parseCatalogPage } from "@/lib/catalog/pagination";
import { ActiveFilters } from "@/components/catalog/active-filters";
import { CatalogFilters } from "@/components/catalog/catalog-filters";
import { PageIntro } from "@/components/catalog/page-intro";
import { ProductGrid } from "@/components/catalog/product-grid";
import { SortSelect } from "@/components/catalog/sort-select";
import { Container } from "@/components/layout/container";
import { JsonLd } from "@/components/seo/json-ld";
import { getBrands } from "@/lib/brands";
import { getCategories } from "@/lib/categories";
import {
    clearCatalogFilters,
    countActiveFilters,
    getCatalogHref,
    parseCatalogQuery,
    toCatalogSearchParams,
} from "@/lib/catalog/query";
import { getProductCountLabel } from "@/lib/product-display";
import { getAvailableEnergyClasses, getCatalogPage } from "@/lib/products";
import { pageMetadata } from "@/lib/seo/metadata";
import { breadcrumbNode, jsonLdGraph } from "@/lib/seo/structured-data";

const title = "Caves de Vinho";
const breadcrumbs = [
        { label: "Início", href: "/" },
        { label: title },
];
const description =
    "Catálogo de caves de vinho de livre instalação, encastre e sob bancada, com uma, duas ou três zonas de temperatura.";

async function getQuery(searchParams: PageProps<"/caves">["searchParams"]) {
    const [params, brands, categories] = await Promise.all([searchParams, getBrands(), getCategories("WINE_CELLAR")]);

    return parseCatalogQuery(params, {
        brandSlugs: brands.map((brand) => brand.slug),
        categorySlugs: categories.map((category) => category.slug),
    });
}

export async function generateMetadata(
    props: PageProps<"/caves">,
): Promise<Metadata> {
    const query = await getQuery(props.searchParams);
    const isRefined = toCatalogSearchParams(query).size > 0 || parseCatalogPage((await props.searchParams).pagina) > 1;

    return {
        ...pageMetadata({ title, description, path: "/caves" }),
        // Filtered/sorted variants are useful for users but would create
        // near-duplicate pages for search engines.
        robots: isRefined ? { index: false, follow: true } : undefined,
    };
}

/**
 * Rendered in full on each request, without a streamed Suspense boundary:
 * streamed content is revealed by a script, and the catalogue (filters,
 * sorting, results) must work without JavaScript. The data itself comes
 * from the catalogue cache, so this costs little.
 */
export const instant = false;

export default function CatalogPage(props: PageProps<"/caves">) {
    return (
        <main>
            <JsonLd data={jsonLdGraph(breadcrumbNode(breadcrumbs, "/caves"))} />
            <PageIntro
                breadcrumbs={breadcrumbs}
                eyebrow="Catálogo"
                title={title}
                description="Compare capacidades, zonas de temperatura e tipos de instalação para encontrar a cave certa para a sua coleção."
            />

            <CatalogResults searchParams={props.searchParams} />
        </main>
    );
}

async function CatalogResults({ searchParams }: Pick<PageProps<"/caves">, "searchParams">) {
    const [query, brands, categories, energyClasses] = await Promise.all([
        getQuery(searchParams),
        getBrands(),
        getCategories("WINE_CELLAR"),
        getAvailableEnergyClasses(),
    ]);

    const requestedPage = parseCatalogPage((await searchParams).pagina);
    const { products, total, page, pageCount } = await getCatalogPage(query, requestedPage);
    if (requestedPage !== page) redirect(getCatalogPageHref(query, page));
    const queryKey = toCatalogSearchParams(query).toString();
    const activeFilterCount = countActiveFilters(query);

    return (
        <Container className="py-6 sm:py-10 lg:py-14">
            <div className="lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-8 xl:grid-cols-[18rem_minmax(0,1fr)] xl:gap-12">
                <aside
                    aria-label="Filtros do catálogo"
                    className="lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:self-start lg:overflow-y-auto lg:rounded-3xl lg:border lg:border-charcoal/8 lg:bg-surface lg:px-6 lg:pb-6 lg:shadow-card"
                >
                    <CatalogFilters
                        key={queryKey}
                        query={query}
                        brands={brands.map(({ slug, name }) => ({ slug, name }))}
                        categories={categories.map(({ slug, name }) => ({ slug, name }))}
                        energyClasses={energyClasses}
                        activeFilterCount={activeFilterCount}
                    />
                </aside>

                <div className="mt-5 lg:mt-0">
                    <div className="flex items-center justify-between gap-4 border-b border-border pb-4 lg:pt-1">
                        <p
                            aria-live="polite"
                            className="font-display text-xl font-medium text-charcoal sm:text-2xl"
                        >
                            {getProductCountLabel(total)}
                        </p>

                        <SortSelect key={queryKey} query={query} />
                    </div>

                    <Link href="/caves/comparar" className="mt-4 inline-block font-semibold text-wine underline">
                        Comparar modelos
                    </Link>

                    {activeFilterCount > 0 && (
                        <div className="mt-4">
                            <ActiveFilters
                                query={query}
                                brandNames={
                                    new Map(brands.map((brand) => [brand.slug, brand.name]))
                                }
                                categoryNames={new Map(categories.map((category) => [category.slug, category.name]))}
                            />
                        </div>
                    )}

                    <div className="mt-6 lg:mt-8">
                        <ProductGrid
                            products={products}
                            layout="sidebar"
                            emptyState={{
                                title: "Nenhuma cave corresponde aos filtros",
                                description:
                                    "Experimente remover alguns filtros ou alargar o intervalo de preço para ver mais modelos.",
                                action: {
                                    label: "Limpar filtros",
                                    href: getCatalogHref(clearCatalogFilters(query)),
                                },
                            }}
                        />
                    </div>
                    <CatalogPagination query={query} page={page} pageCount={pageCount} total={total} />
                </div>
            </div>
        </Container>
    );
}
