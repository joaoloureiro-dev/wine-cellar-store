import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { db } from "@/lib/db";
import { addProductImage, deleteImage } from "@/lib/admin/product-images";
import { processProductCutouts } from "@/lib/media/product-cutouts";
import { createProduct, resetDatabase } from "../support/db";

vi.mock("@/lib/env", async (original) => ({
    env: { ...(await original<typeof import("@/lib/env")>()).env, PHOTOROOM_API_KEY: "test-key" },
}));

const admin = { id: "cutout-admin", email: "admin@cellarium.test", name: "Admin" };

beforeEach(async () => {
    vi.unstubAllGlobals();
    await resetDatabase();
    await db.user.create({ data: { ...admin, role: "ADMIN" } });
});

afterEach(() => vi.unstubAllGlobals());

async function imageFile(transparent = false) {
    const pixels = Buffer.alloc(40 * 40 * 4, 255);
    if (transparent) pixels[3] = 0;
    const bytes = await sharp(pixels, { raw: { width: 40, height: 40, channels: 4 } }).png().toBuffer();
    return new File([new Uint8Array(bytes)], "front.png", { type: "image/png" });
}

const photo = async (productId: string, roomCutout = false) =>
    addProductImage(admin, { productId, file: await imageFile(roomCutout), alt: "Vista frontal da cave", roomCutout });

describe("automatic product cutouts", () => {
    it("queues manual products and produces one associated cutout across concurrent workers", async () => {
        const product = await createProduct({ stock: 5 });
        await photo(product.id);
        await photo(product.id);
        expect(await db.productCutoutJob.count()).toBe(1);
        const response = await imageFile(true);
        const request = vi.fn(async () => new Response(response));
        vi.stubGlobal("fetch", request);
        await Promise.all([processProductCutouts(product.id), processProductCutouts(product.id)]);
        expect(request).toHaveBeenCalledTimes(1);
        expect(await db.productImage.count({ where: { productId: product.id, roomCutout: true } })).toBe(1);
        expect(await db.productCutoutJob.findUniqueOrThrow({ where: { productId: product.id } })).toMatchObject({ status: "READY" });
        await processProductCutouts(product.id);
        expect(request).toHaveBeenCalledTimes(1);
    });

    it("retains the original photo on failure and retries through the persisted job", async () => {
        const product = await createProduct({ stock: 5 });
        await photo(product.id);
        vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));
        await processProductCutouts(product.id);
        expect(await db.productImage.count({ where: { productId: product.id } })).toBe(1);
        expect(await db.productCutoutJob.findUniqueOrThrow({ where: { productId: product.id } })).toMatchObject({ status: "PENDING", attempts: 1, lockedUntil: null });
        await db.productCutoutJob.update({ where: { productId: product.id }, data: { nextAttemptAt: new Date(0) } });
        const response = await imageFile(true);
        vi.stubGlobal("fetch", vi.fn(async () => new Response(response)));
        await processProductCutouts(product.id);
        expect(await db.productImage.count({ where: { productId: product.id, roomCutout: true } })).toBe(1);
    });

    it("recovers an expired worker lease and waits safely when configuration is absent", async () => {
        const product = await createProduct({ stock: 5 });
        await photo(product.id);
        const { env } = await import("@/lib/env");
        const key = env.PHOTOROOM_API_KEY;
        env.PHOTOROOM_API_KEY = undefined;
        const request = vi.fn();
        vi.stubGlobal("fetch", request);
        try {
            expect(await processProductCutouts(product.id)).toEqual({ configured: false, processed: 0 });
            expect(request).not.toHaveBeenCalled();
            expect(await db.productCutoutJob.findUniqueOrThrow({ where: { productId: product.id } })).toMatchObject({ attempts: 0 });
        } finally { env.PHOTOROOM_API_KEY = key; }
        await db.productCutoutJob.update({ where: { productId: product.id }, data: { lockedUntil: new Date(0), attempts: 1 } });
        const response = await imageFile(true);
        vi.stubGlobal("fetch", vi.fn(async () => new Response(response)));
        await processProductCutouts(product.id);
        expect(await db.productCutoutJob.findUniqueOrThrow({ where: { productId: product.id } })).toMatchObject({ status: "READY", attempts: 2 });
    });

    it("keeps a manually supplied cutout when it arrives while a worker is preparing one", async () => {
        const product = await createProduct({ stock: 5 });
        await photo(product.id);
        const response = await imageFile(true);
        vi.stubGlobal("fetch", vi.fn(async () => { await photo(product.id, true); return new Response(response); }));
        await processProductCutouts(product.id);
        expect(await db.productImage.count({ where: { productId: product.id, roomCutout: true } })).toBe(1);
    });

    it("queues a replacement when the selected source is deleted", async () => {
        const product = await createProduct({ stock: 5 });
        const first = await photo(product.id);
        const second = await photo(product.id);
        await deleteImage(admin, { imageId: first.id });
        expect(await db.productCutoutJob.findUniqueOrThrow({ where: { productId: product.id } })).toMatchObject({ sourceImageId: second.id });
    });
});
