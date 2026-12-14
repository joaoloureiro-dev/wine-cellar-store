CREATE TABLE "ProductCutoutJob" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sourceImageId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProductCutoutJob_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProductCutoutJob_productId_key" ON "ProductCutoutJob"("productId");
CREATE UNIQUE INDEX "ProductCutoutJob_sourceImageId_key" ON "ProductCutoutJob"("sourceImageId");
CREATE INDEX "ProductCutoutJob_status_nextAttemptAt_idx" ON "ProductCutoutJob"("status", "nextAttemptAt");
ALTER TABLE "ProductCutoutJob" ADD CONSTRAINT "ProductCutoutJob_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductCutoutJob" ADD CONSTRAINT "ProductCutoutJob_sourceImageId_fkey" FOREIGN KEY ("sourceImageId") REFERENCES "ProductImage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Queue existing uploaded cellar photos too. Bundled demonstration assets are excluded.
INSERT INTO "ProductCutoutJob" ("id", "productId", "sourceImageId", "updatedAt")
SELECT 'cutout-' || md5(p.id), p.id, first_image.id, CURRENT_TIMESTAMP
FROM "Product" p
JOIN LATERAL (
    SELECT i.id FROM "ProductImage" i
    WHERE i."productId" = p.id AND NOT i."roomCutout"
      AND (i.url LIKE '/media/%' OR i.url LIKE 'https://%')
    ORDER BY i.position, i.id LIMIT 1
) first_image ON true
WHERE p.kind = 'WINE_CELLAR'
  AND NOT EXISTS (SELECT 1 FROM "ProductImage" c WHERE c."productId" = p.id AND c."roomCutout");
