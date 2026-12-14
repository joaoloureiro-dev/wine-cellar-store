/** Import verified Brilato products. Existing merchant edits are preserved. */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import catalogue from "./seed-data/brilato.json";

const demos = [
    { id: "cellar-001", sku: "CELLAR-CLASSIC-24" },
    { id: "cellar-002", sku: "CELLAR-DUAL-45" },
    { id: "cellar-003", sku: "CELLAR-COLLECTION-109" },
    { id: "climate-001", sku: "CLIMA-ROOM-25" },
    { id: "rack-001", sku: "RACK-MOD-36" },
    { id: "accessory-001", sku: "ACC-SHELF-BEECH" },
];

async function main() {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
    const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

    try {
        const result = await db.$transaction(async (tx) => {
            // Serialize catalogue imports across processes and deployments.
            await tx.$executeRaw`DO $$ BEGIN PERFORM pg_advisory_xact_lock(73560219); END $$`;
            const brand = await tx.brand.upsert({
                where: { slug: "avintage" },
                create: { slug: "avintage", name: "Avintage", country: "França", description: "Caves de vinho Avintage." },
                update: {},
            });
            const category = await tx.category.upsert({
                where: { slug: "caves-encastraveis" },
                create: {
                    slug: "caves-encastraveis", name: "Caves encastráveis", position: 0,
                    description: "Caves para integração em mobiliário, com instalação conforme as instruções do fabricante.",
                },
                update: {},
            });
            let created = 0;
            for (const product of catalogue) {
                // SKU is the supplier identity. Re-imports preserve prices, stock,
                // photos, cutouts, categories and copy edited in the backoffice.
                const existing = await tx.product.findUnique({ where: { sku: product.sku }, select: { id: true } });
                if (existing) continue;
                const summary = `Cave encastrável Avintage ${product.sku} para ${product.capacity} garrafas, com ${product.temperatureZones.length === 1 ? "uma zona" : `${product.temperatureZones.length} zonas`} de temperatura.`;
                await tx.product.create({
                    data: {
                        kind: "WINE_CELLAR", slug: `avintage-${product.sku.toLowerCase()}`, sku: product.sku,
                        ean: product.ean, name: product.name, brandId: brand.id,
                        shortDescription: summary,
                        description: `${summary} Refrigeração por compressor e vidro com proteção UV. Capacidade indicativa para garrafas Bordeaux de 75 cl. Disponibilidade e prazo de entrega sujeitos a confirmação.`,
                        // Initial public reference price, to be reviewed by the seller.
                        priceCents: product.publicPriceCents,
                        capacity: product.capacity, zones: product.temperatureZones.length, installationType: "BUILT_IN",
                        widthMm: product.widthMm, heightMm: product.heightMm, depthMm: product.depthMm,
                        weightGrams: product.weightGrams, reversibleDoor: product.reversibleDoor,
                        uvProtectedGlass: true, ledLighting: product.ledLighting, lock: product.lock,
                        stockQuantity: 0, stockStatus: "PREORDER", featured: false, active: true,
                        seoTitle: `${product.name} | Cave para ${product.capacity} garrafas`, seoDescription: summary,
                        temperatureZones: { create: product.temperatureZones },
                        categories: { create: { categoryId: category.id } },
                    },
                });
                created++;
            }
            // Keep historical references intact, including orders and reservations.
            const retired = await tx.product.updateMany({
                where: { OR: demos, active: true },
                data: { active: false, featured: false },
            });
            return { created, unchanged: catalogue.length - created, retired: retired.count };
        }, { timeout: 30_000 });
        console.log(JSON.stringify(result));
        console.log("Redeploy every storefront instance to refresh catalogue caches.");
    } finally {
        await db.$disconnect();
    }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
