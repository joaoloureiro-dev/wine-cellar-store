import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { processProductCutouts } from "@/lib/media/product-cutouts";
import { safeEqual } from "@/lib/payments/webhooks/verify";

export const maxDuration = 60;

export async function GET(request: Request) {
    if (!env.CRON_SECRET) return NextResponse.json({ error: "Not configured" }, { status: 503 });
    if (!safeEqual(request.headers.get("authorization") ?? "", `Bearer ${env.CRON_SECRET}`)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json(await processProductCutouts(), { headers: { "Cache-Control": "no-store" } });
}
