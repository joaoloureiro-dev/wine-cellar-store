import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { readImageResponse, removeProductBackground } from "@/lib/media/background-removal";

async function picture(transparent = false) {
    const pixels = Buffer.alloc(20 * 20 * 4, 255);
    if (transparent) pixels[3] = 0;
    return sharp(pixels, { raw: { width: 20, height: 20, channels: 4 } }).png().toBuffer();
}

afterEach(() => vi.unstubAllGlobals());

describe("product background removal", () => {
    it("sends the product bytes with a server key and returns a transparent PNG", async () => {
        const output = await picture(true);
        const request = vi.fn(async () => new Response(new Uint8Array(output)));
        vi.stubGlobal("fetch", request);
        const result = await removeProductBackground(await picture(), "server-key");
        expect((await sharp(result).metadata()).format).toBe("png");
        expect((await sharp(result).ensureAlpha().stats()).channels[3].min).toBe(0);
        const [url, options] = request.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe("https://sdk.photoroom.com/v1/segment");
        expect(options.headers).toEqual({ "x-api-key": "server-key" });
        expect((options.body as FormData).get("image_file")).toBeInstanceOf(File);
    });

    it("rejects an opaque result instead of showing the catalogue background", async () => {
        const opaque = await picture();
        vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(opaque))));
        await expect(removeProductBackground(opaque, "server-key")).rejects.toThrow("opaque");
    });

    it("does not contact the provider for a cutout that already has substantial transparency", async () => {
        const pixels = Buffer.alloc(20 * 20 * 4, 0);
        pixels.fill(255, 0, 20 * 4);
        const input = await sharp(pixels, { raw: { width: 20, height: 20, channels: 4 } }).png().toBuffer();
        const request = vi.fn();
        vi.stubGlobal("fetch", request);
        await removeProductBackground(input, "server-key");
        expect(request).not.toHaveBeenCalled();
    });

    it("bounds provider output and rejects failed requests", async () => {
        await expect(readImageResponse(new Response(null, { status: 429 }))).rejects.toThrow();
        await expect(readImageResponse(new Response(new Uint8Array(8 * 1024 * 1024 + 1)))).rejects.toThrow("limit");
    });
});
