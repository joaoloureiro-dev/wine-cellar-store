import "server-only";

import { randomUUID } from "node:crypto";
import type { Prisma, ProductCutoutJob } from "@/generated/prisma/client";
import { invalidateCatalog } from "@/lib/catalog/cache";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { createLogger } from "@/lib/logger";
import { readImageResponse, removeProductBackground } from "@/lib/media/background-removal";
import { getMediaStorage, readLocalMedia } from "@/lib/media/storage";

const log = createLogger("product-cutouts");
const MAX_ATTEMPTS = 3;

/** Caller holds the product row lock, shared with photo upload/removal. */
export async function queueProductCutout(tx: Prisma.TransactionClient, productId: string) {
    const product = await tx.product.findUnique({
        where: { id: productId },
        select: { kind: true, images: { orderBy: { position: "asc" }, select: { id: true, url: true, roomCutout: true } } },
    });
    if (!product || product.kind !== "WINE_CELLAR" || product.images.some((image) => image.roomCutout)) return;
    const source = product.images.find((image) => getMediaStorage().keyFor(image.url));
    if (!source) return;
    const job = await tx.productCutoutJob.findUnique({ where: { productId } });
    if (job?.status === "PENDING") return;
    await tx.productCutoutJob.upsert({
        where: { productId },
        create: { productId, sourceImageId: source.id },
        update: { sourceImageId: source.id, status: "PENDING", attempts: 0, lockedUntil: null, nextAttemptAt: new Date(), lastError: null },
    });
}

async function sourceBytes(url: string) {
    const storage = getMediaStorage();
    const key = storage.keyFor(url);
    if (!key || storage.urlFor(key) !== url) throw new Error("Unmanaged source photo");
    if (env.MEDIA_STORAGE === "local") return readLocalMedia(key);
    return readImageResponse(await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "error" }));
}

async function processJob(job: ProductCutoutJob) {
    const lease = { id: job.id, status: "PENDING", lockedUntil: job.lockedUntil };
    let key: string | undefined;
    let attached = false;
    try {
        if (job.attempts > MAX_ATTEMPTS) throw new Error("Retry limit reached");
        const source = await db.productImage.findUnique({ where: { id: job.sourceImageId } });
        if (!source || source.roomCutout) throw new Error("Missing source photo");
        const exists = await db.productImage.count({ where: { productId: job.productId, roomCutout: true } });
        if (exists) {
            await db.productCutoutJob.updateMany({ where: lease, data: { status: "READY", lockedUntil: null } });
            return;
        }
        const output = await removeProductBackground(await sourceBytes(source.url), env.PHOTOROOM_API_KEY!);
        const storage = getMediaStorage();
        key = `products/${job.productId}/${randomUUID()}.png`;
        await storage.put(key, output, "image/png");
        const url = storage.urlFor(key);
        attached = await db.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${job.productId} FOR UPDATE`;
            const current = await tx.productCutoutJob.findFirst({ where: lease });
            if (!current) return false;
            if (await tx.productImage.count({ where: { productId: job.productId, roomCutout: true } })) {
                await tx.productCutoutJob.update({ where: { id: job.id }, data: { status: "READY", lockedUntil: null } });
                return false;
            }
            const last = await tx.productImage.aggregate({ where: { productId: job.productId }, _max: { position: true } });
            await tx.productImage.create({
                data: { productId: job.productId, url, roomCutout: true, alt: source.alt, position: (last._max.position ?? 0) + 1 },
            });
            await tx.productCutoutJob.update({ where: { id: job.id }, data: { status: "READY", lockedUntil: null, lastError: null } });
            return true;
        });
        if (attached) invalidateCatalog();
    } catch {
        await db.productCutoutJob.updateMany({
            where: lease,
            data: {
                status: job.attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING", lockedUntil: null,
                lastError: "Não foi possível gerar o recorte. Confirme a fotografia e a configuração do serviço.",
                nextAttemptAt: new Date(Date.now() + job.attempts * 5 * 60_000),
            },
        });
        log.warn("Automatic cutout failed", { jobId: job.id, attempt: job.attempts });
    } finally {
        if (key && !attached) {
            try { await getMediaStorage().remove(key); }
            catch { log.warn("Could not clean unused cutout", { jobId: job.id }); }
        }
    }
}

/** Each invocation handles one photo so provider I/O remains within request limits. */
export async function processProductCutouts(productId?: string) {
    if (!env.PHOTOROOM_API_KEY) return { configured: false, processed: 0 };
    const jobs = await db.$queryRaw<ProductCutoutJob[]>`
        UPDATE "ProductCutoutJob"
        SET "lockedUntil" = now() + interval '180 seconds', attempts = attempts + 1, "updatedAt" = now()
        WHERE id IN (
            SELECT id FROM "ProductCutoutJob"
            WHERE status = 'PENDING' AND "nextAttemptAt" <= now()
              AND ("lockedUntil" IS NULL OR "lockedUntil" < now())
              AND (${productId ?? null}::text IS NULL OR "productId" = ${productId ?? null})
            ORDER BY "nextAttemptAt", id LIMIT 1 FOR UPDATE SKIP LOCKED
        ) RETURNING *`;
    for (const job of jobs) await processJob(job);
    return { configured: true, processed: jobs.length };
}

export async function getProductCutoutStatus(productId: string) {
    if (await db.productImage.count({ where: { productId, roomCutout: true } })) return "Pronto para pré-visualização";
    const job = await db.productCutoutJob.findUnique({ where: { productId } });
    if (!job) return "Adicione uma fotografia frontal da cave para preparar a pré-visualização.";
    if (!env.PHOTOROOM_API_KEY) return "Configuração necessária para gerar o recorte automaticamente.";
    if (job.status === "FAILED") return "Não foi possível gerar o recorte. Verifique o serviço e volte a carregar uma fotografia frontal.";
    return "A preparar o recorte automaticamente. Atualize esta página dentro de instantes.";
}
