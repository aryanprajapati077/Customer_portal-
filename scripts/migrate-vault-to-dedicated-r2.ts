/**
 * Copy customer vault files from the main assets bucket (R2_*) into the dedicated
 * vault bucket (VAULT_R2_*). Keys stay the same, so no database change is needed.
 * Files already in the vault bucket are skipped; safe to run again.
 *
 * Usage: npx tsx scripts/migrate-vault-to-dedicated-r2.ts [--delete-source]
 *   --delete-source  remove each file from the assets bucket once it is copied and checked
 */
import "dotenv/config"
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3"
import { sql } from "../lib/db"

function need(name: string) {
  const v = process.env[name]?.trim()
  if (!v) throw new Error(`${name} is not set`)
  return v
}

function client(accountId: string, accessKeyId: string, secretAccessKey: string) {
  return new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  })
}

function missing(error: unknown) {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } }
  return e?.name === "NotFound" || e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404
}

async function main() {
  const deleteSource = process.argv.includes("--delete-source")
  const src = client(need("R2_ACCOUNT_ID"), need("R2_ACCESS_KEY_ID"), need("R2_SECRET_ACCESS_KEY"))
  const srcBucket = need("R2_BUCKET_NAME")
  const dst = client(need("VAULT_R2_ACCOUNT_ID"), need("VAULT_R2_ACCESS_KEY_ID"), need("VAULT_R2_SECRET_ACCESS_KEY"))
  const dstBucket = need("VAULT_R2_BUCKET_NAME")

  const files = await sql<{ id: string; key: string; size: number; contentType: string | null }>`
    SELECT id, key, size, "contentType" FROM "VaultFile" ORDER BY "createdAt"
  `.catch(() => [] as { id: string; key: string; size: number; contentType: string | null }[])
  console.log(`${files.length} vault file(s): ${srcBucket} → ${dstBucket}`)

  let copied = 0
  let skipped = 0
  let failed = 0
  for (const f of files) {
    try {
      const there = await dst
        .send(new HeadObjectCommand({ Bucket: dstBucket, Key: f.key }))
        .then(() => true)
        .catch((e) => (missing(e) ? false : Promise.reject(e)))
      if (there) {
        skipped++
      } else {
        const res = await src.send(new GetObjectCommand({ Bucket: srcBucket, Key: f.key }))
        const bytes = await res.Body?.transformToByteArray()
        if (!bytes) throw new Error("empty body")
        await dst.send(
          new PutObjectCommand({
            Bucket: dstBucket,
            Key: f.key,
            Body: Buffer.from(bytes),
            ContentType: res.ContentType || f.contentType || "application/octet-stream",
            CacheControl: "private, no-store",
          }),
        )
        const head = await dst.send(new HeadObjectCommand({ Bucket: dstBucket, Key: f.key }))
        if (head.ContentLength !== bytes.length) throw new Error("size mismatch after copy")
        copied++
        console.log(`  copied ${f.key} (${bytes.length} B)`)
      }
      if (deleteSource) {
        await src.send(new DeleteObjectCommand({ Bucket: srcBucket, Key: f.key }))
      }
    } catch (error) {
      if (missing(error)) {
        console.warn(`  missing in source: ${f.key}`)
      } else {
        console.error(`  FAILED ${f.key}:`, (error as Error).message)
      }
      failed++
    }
  }
  console.log(`Done. copied=${copied} already-there=${skipped} failed/missing=${failed}`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
