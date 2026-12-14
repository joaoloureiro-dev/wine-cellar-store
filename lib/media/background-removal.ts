import "server-only";

import sharp from "sharp";

const MAX_BYTES = 8 * 1024 * 1024;

export async function readImageResponse(response: Response) {
    if (!response.ok || !response.body) throw new Error("Image service unavailable");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > MAX_BYTES) throw new Error("Image exceeds output limit");
            chunks.push(value);
        }
        return Buffer.concat(chunks);
    } finally {
        await reader.cancel();
    }
}

/** Room photos never reach this server-side product-image pipeline. */
export async function removeProductBackground(bytes: Uint8Array, apiKey: string) {
    const normalized = await sharp(bytes, { limitInputPixels: 25_000_000 })
        .rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .png().toBuffer();
    const inputStats = await sharp(normalized).ensureAlpha().stats();
    if (inputStats.channels[3].max === 0) throw new Error("Empty product image");
    if (inputStats.channels[3].min === 0 && inputStats.channels[3].mean < 250) return normalized;

    const form = new FormData();
    form.set("image_file", new Blob([new Uint8Array(normalized)], { type: "image/png" }), "product.png");
    form.set("format", "png");
    const response = await fetch("https://sdk.photoroom.com/v1/segment", {
        method: "POST", headers: { "x-api-key": apiKey }, body: form,
        signal: AbortSignal.timeout(20_000), redirect: "error",
    });
    const output = await readImageResponse(response);
    const pipeline = sharp(output, { limitInputPixels: 25_000_000 });
    const metadata = await pipeline.metadata();
    const stats = await pipeline.ensureAlpha().stats();
    if (metadata.format !== "png" || stats.channels[3].min !== 0 || stats.channels[3].max === 0) {
        throw new Error("Image service returned an opaque image");
    }
    return pipeline.png().toBuffer();
}
