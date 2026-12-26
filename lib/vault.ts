import "server-only"
import { mkdir, readFile, unlink, writeFile } from "fs/promises"
import path from "path"
import { randomBytes, randomUUID } from "crypto"
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import { sql } from "@/lib/db"
import { ONBOARDING_ID, ONBOARDING_LABEL } from "@/lib/vault-onboarding"

/**
 * Customer document vault. Files live in the vault's own private Cloudflare R2 bucket
 * (VAULT_R2_*, a separate Cloudflare account) under vault/<customerId>/<fy>/<folder>/…,
 * and every download goes through an admin-authenticated route.
 *
 * The vault never uses the main R2 bucket (R2_*): that one holds product images and other
 * site assets and is left completely alone. Without VAULT_R2_* the vault stores files in
 * ./.vault-storage in local dev, and refuses to store anything on Vercel.
 */

type VaultStore = { client: S3Client; bucket: string }

/** The vault bucket, or null when VAULT_R2_* is not configured. */
function vaultStore(): VaultStore | null {
  const accountId = process.env.VAULT_R2_ACCOUNT_ID?.trim()
  const accessKeyId = process.env.VAULT_R2_ACCESS_KEY_ID?.trim()
  const secretAccessKey = process.env.VAULT_R2_SECRET_ACCESS_KEY?.trim()
  const bucket = process.env.VAULT_R2_BUCKET_NAME?.trim()
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    if (process.env.VERCEL) throw new Error("Vault storage is not configured (VAULT_R2_* environment variables).")
    return null
  }
  const g = globalThis as typeof globalThis & { __buffVaultR2?: S3Client }
  if (!g.__buffVaultR2) {
    g.__buffVaultR2 = new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    })
  }
  return { client: g.__buffVaultR2, bucket }
}

/** Vault objects always live under vault/. */
function isVaultKey(key: string) {
  // Block path traversal (a ".." segment), not filenames that merely contain dots like "PM...jpeg".
  return key.startsWith("vault/") && !key.split("/").some((seg) => seg === ".." || seg === "." || seg === "")
}

export { ONBOARDING_ID, ONBOARDING_LABEL }

/** Folders every financial year starts with, always listed first and in this order. */
export const VAULT_DEFAULT_FOLDERS = [
  "Sales",
  "Approvals",
  "Legal",
  "Operations",
  "Finance",
  "Impact",
  "Awareness",
] as const

// Indian financial year, April–March, labelled "2025-26". Dates bucket in IST.
const IST_OFFSET_MS = 330 * 60 * 1000
const FY_RE = /^(\d{4})-(\d{2})$/

export function fyLabel(startYear: number) {
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`
}

export function fyOf(input: Date | string = new Date()) {
  const d = new Date(new Date(input).getTime() + IST_OFFSET_MS)
  const y = d.getUTCFullYear()
  return fyLabel(d.getUTCMonth() >= 3 ? y : y - 1)
}

/** "2025-26" → 2025, or null when the label is not a real financial year. */
export function parseFy(raw: unknown): number | null {
  const m = String(raw ?? "").trim().match(FY_RE)
  if (!m) return null
  const start = Number(m[1])
  if (start < 2000 || start > 2100 || (start + 1) % 100 !== Number(m[2])) return null
  return start
}

/** Largest file the vault accepts. */
export const VAULT_MAX_BYTES = 10 * 1024 * 1024
/**
 * Vercel caps a function request body at 4.5 MB, so files larger than this are sent in pieces
 * of this size (with a margin for the multipart envelope) and joined on the server.
 */
export const VAULT_CHUNK_BYTES = 3.5 * 1024 * 1024
/** Pieces a single upload may have (10 MB / 3.5 MB → 3). */
export const VAULT_MAX_PARTS = Math.ceil(VAULT_MAX_BYTES / VAULT_CHUNK_BYTES)

export type VaultFile = {
  id: string
  customerId: string
  fy: string
  folder: string
  name: string
  size: number
  contentType: string
  uploadedBy: string | null
  createdAt: string
}

const LOCAL_ROOT = path.join(process.cwd(), ".vault-storage")

export async function ensureVaultTables() {
  const g = globalThis as typeof globalThis & { __buffVaultTables?: Promise<void> }
  if (!g.__buffVaultTables) {
    g.__buffVaultTables = (async () => {
      // Already set up: skip the ALTERs below. They lock the tables, so running them on every
      // server start could block or deadlock with other vault requests.
      const ready = await sql.query<{ ok: boolean }>(`
        SELECT to_regclass('"VaultFile"') IS NOT NULL
           AND to_regclass('"VaultFolder_customer_fy_name_key"') IS NOT NULL
           AND EXISTS (
             SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'VaultFile' AND column_name = 'fy'
           ) AS ok`)
      if (ready[0]?.ok) return
      await sql.query(`
        CREATE TABLE IF NOT EXISTS "VaultFile" (
          "id" TEXT PRIMARY KEY,
          "customerId" TEXT NOT NULL,
          "folder" TEXT NOT NULL,
          "name" TEXT NOT NULL,
          "key" TEXT NOT NULL,
          "size" INTEGER NOT NULL DEFAULT 0,
          "contentType" TEXT NOT NULL DEFAULT 'application/octet-stream',
          "uploadedBy" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW()
        )`)
      await sql.query(`CREATE INDEX IF NOT EXISTS "VaultFile_customerId_idx" ON "VaultFile" ("customerId")`)
      await sql.query(`
        CREATE TABLE IF NOT EXISTS "VaultFolder" (
          "customerId" TEXT NOT NULL,
          "name" TEXT NOT NULL,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(),
          PRIMARY KEY ("customerId", "name")
        )`)
      // Year-wise folders: every file and custom folder belongs to a financial year.
      await sql.query(`ALTER TABLE "VaultFile" ADD COLUMN IF NOT EXISTS "fy" TEXT`)
      await sql.query(`
        UPDATE "VaultFile" SET "fy" = CASE
            WHEN EXTRACT(MONTH FROM ("createdAt" + INTERVAL '330 minutes')) >= 4
              THEN EXTRACT(YEAR FROM ("createdAt" + INTERVAL '330 minutes'))::int
            ELSE EXTRACT(YEAR FROM ("createdAt" + INTERVAL '330 minutes'))::int - 1
          END::text || '-' || LPAD(((CASE
            WHEN EXTRACT(MONTH FROM ("createdAt" + INTERVAL '330 minutes')) >= 4
              THEN EXTRACT(YEAR FROM ("createdAt" + INTERVAL '330 minutes'))::int
            ELSE EXTRACT(YEAR FROM ("createdAt" + INTERVAL '330 minutes'))::int - 1
          END + 1) % 100)::text, 2, '0')
        WHERE "fy" IS NULL`)
      await sql.query(`ALTER TABLE "VaultFolder" ADD COLUMN IF NOT EXISTS "fy" TEXT NOT NULL DEFAULT ''`)
      await sql.query(`ALTER TABLE "VaultFolder" DROP CONSTRAINT IF EXISTS "VaultFolder_pkey"`)
      await sql.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS "VaultFolder_customer_fy_name_key" ON "VaultFolder" ("customerId", "fy", "name")`,
      )
      // The default folders were first named "_Sales", "_Legal", …; move anything saved under those names.
      const legacy = VAULT_DEFAULT_FOLDERS.map((n) => `_${n}`)
      await sql.query(`UPDATE "VaultFile" SET "folder" = SUBSTRING("folder" FROM 2) WHERE "folder" = ANY($1::text[])`, [legacy])
      await sql.query(`DELETE FROM "VaultFolder" WHERE "name" = ANY($1::text[])`, [legacy])
    })().catch((e) => {
      g.__buffVaultTables = undefined
      throw e
    })
  }
  await g.__buffVaultTables
}

export function cleanFolderName(raw: unknown): string | null {
  const s = String(raw ?? "")
    .replace(/[\\/]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
  if (!s || s === "." || s === "..") return null
  return s
}

function keySegment(s: string) {
  return s.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "file"
}

function cleanFileName(raw: string) {
  const s = raw.replace(/[\\/]+/g, "_").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 180)
  return s || "file"
}

export async function customerExists(customerId: string) {
  if (customerId === ONBOARDING_ID) return true
  const rows = await sql`SELECT id FROM "Customer" WHERE id = ${customerId} LIMIT 1`
  return rows.length > 0
}

/**
 * Everything in one customer's vault: the financial years to show (installation year → current
 * year, plus any year that already holds files), the folders of each year and all files.
 */
export async function listVault(customerId: string) {
  await ensureVaultTables()
  const [files, custom, cust] = await Promise.all([
    sql.query<VaultFile>(
      `SELECT "id","customerId","fy","folder","name","size","contentType","uploadedBy","createdAt"
         FROM "VaultFile" WHERE "customerId" = $1 ORDER BY "createdAt" DESC`,
      [customerId],
    ),
    sql.query<{ fy: string; name: string }>(
      `SELECT "fy","name" FROM "VaultFolder" WHERE "customerId" = $1 AND "fy" <> '' ORDER BY "name"`,
      [customerId],
    ),
    sql.query<{ installed: string | null }>(
      `SELECT COALESCE("serviceStartDate", "joinDate") AS installed FROM "Customer" WHERE id = $1`,
      [customerId],
    ),
  ])

  const current = parseFy(fyOf())!
  const installed = cust[0]?.installed ? parseFy(fyOf(cust[0].installed)) : null
  const yearSet = new Set<number>()
  for (let y = Math.min(installed ?? current, current); y <= current; y++) yearSet.add(y)
  for (const f of files) {
    const y = parseFy(f.fy)
    if (y != null) yearSet.add(y)
  }
  for (const f of custom) {
    const y = parseFy(f.fy)
    if (y != null) yearSet.add(y)
  }
  const years = [...yearSet]
    .sort((a, b) => b - a)
    .map((y) => {
      const fy = fyLabel(y)
      return { fy, current: y === current, count: files.filter((f) => f.fy === fy).length }
    })

  const onboarding = customerId === ONBOARDING_ID
  const folders = years.flatMap(({ fy }) => {
    // Onboarding folders are client names, so it has no default Sales / Legal / … folders.
    const names = new Set<string>(onboarding ? [] : VAULT_DEFAULT_FOLDERS)
    for (const f of custom) if (f.fy === fy) names.add(f.name)
    for (const f of files) if (f.fy === fy) names.add(f.folder)
    return [...names].map((name) => ({
      fy,
      name,
      isDefault: !onboarding && (VAULT_DEFAULT_FOLDERS as readonly string[]).includes(name),
      count: files.filter((f) => f.fy === fy && f.folder === name).length,
    }))
  })
  return { years, folders, files }
}

/** Every customer with how many vault files it has (for the vault home list). */
export async function listVaultCustomers(q: string) {
  await ensureVaultTables()
  const like = `%${q.trim().toLowerCase()}%`
  return sql.query<{
    id: string
    companyName: string
    city: string | null
    isGroup: boolean | null
    fileCount: number
    lastUpload: string | null
  }>(
    `SELECT c.id, c."companyName", c.city, c."isGroup",
            COALESCE(v.n, 0)::int AS "fileCount", v.last AS "lastUpload"
       FROM "Customer" c
       LEFT JOIN (SELECT "customerId", COUNT(*) AS n, MAX("createdAt") AS last FROM "VaultFile" GROUP BY "customerId") v
         ON v."customerId" = c.id
      WHERE $1 = '%%' OR LOWER(c.id) LIKE $1 OR LOWER(c."companyName") LIKE $1 OR LOWER(COALESCE(c.city,'')) LIKE $1
      -- Every customer in the customer list, in ID order (BI001, BI002 …), then group IDs (BIG01 …).
      ORDER BY CASE WHEN c.id ~ '^BI[0-9]+$' THEN 0 ELSE 1 END,
               NULLIF(regexp_replace(c.id, '[^0-9]', '', 'g'), '')::int NULLS LAST,
               c.id ASC
      LIMIT 5000`,
    [like],
  )
}

/** File count and last upload of the onboarding vault, for its card on the vault home. */
export async function onboardingSummary() {
  await ensureVaultTables()
  const rows = await sql.query<{ fileCount: number; lastUpload: string | null }>(
    `SELECT COUNT(*)::int AS "fileCount", MAX("createdAt") AS "lastUpload" FROM "VaultFile" WHERE "customerId" = $1`,
    [ONBOARDING_ID],
  )
  return rows[0] ?? { fileCount: 0, lastUpload: null }
}

export async function createVaultFolder(customerId: string, fy: string, name: string) {
  await ensureVaultTables()
  await sql.query(
    `INSERT INTO "VaultFolder" ("customerId","fy","name") VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
    [customerId, fy, name],
  )
}

/** Remove an empty custom folder of one year. Folders that still hold files are refused. */
export async function deleteVaultFolder(customerId: string, fy: string, name: string) {
  await ensureVaultTables()
  const n = await sql.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM "VaultFile" WHERE "customerId" = $1 AND "fy" = $2 AND "folder" = $3`,
    [customerId, fy, name],
  )
  if ((n[0]?.n ?? 0) > 0) return false
  await sql.query(`DELETE FROM "VaultFolder" WHERE "customerId" = $1 AND "fy" = $2 AND "name" = $3`, [
    customerId,
    fy,
    name,
  ])
  return true
}

async function putObject(key: string, body: Buffer, contentType: string) {
  if (!isVaultKey(key)) throw new Error("Not a vault file")
  const store = vaultStore()
  if (!store) {
    const file = path.join(LOCAL_ROOT, key)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, body)
    return
  }
  await store.client.send(
    new PutObjectCommand({
      Bucket: store.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: "private, no-store",
    }),
  )
}

export async function readVaultObject(key: string): Promise<Buffer> {
  if (!isVaultKey(key)) throw new Error("Not a vault file")
  const store = vaultStore()
  if (!store) return readFile(path.join(LOCAL_ROOT, key))
  const res = await store.client.send(new GetObjectCommand({ Bucket: store.bucket, Key: key }))
  const bytes = await res.Body?.transformToByteArray()
  if (!bytes) throw new Error("Vault file is empty")
  return Buffer.from(bytes)
}

/**
 * A short-lived signed link straight to the vault bucket, for files too large to pass
 * through a Vercel function (4.5 MB response limit). Null in local dev without R2.
 */
export async function vaultSignedUrl(
  key: string,
  options: { fileName: string; contentType: string; inline: boolean; expiresIn?: number },
): Promise<string | null> {
  if (!isVaultKey(key)) throw new Error("Not a vault file")
  const store = vaultStore()
  if (!store) return null
  const disposition = `${options.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(options.fileName)}`
  return getSignedUrl(
    store.client,
    new GetObjectCommand({
      Bucket: store.bucket,
      Key: key,
      ResponseContentDisposition: disposition,
      ResponseContentType: options.inline ? options.contentType : "application/octet-stream",
      ResponseCacheControl: "private, no-store",
    }),
    { expiresIn: options.expiresIn ?? 300 },
  )
}

async function removeObject(key: string) {
  if (!isVaultKey(key)) throw new Error("Not a vault file")
  const store = vaultStore()
  if (!store) {
    await unlink(path.join(LOCAL_ROOT, key)).catch(() => undefined)
    return
  }
  await store.client.send(new DeleteObjectCommand({ Bucket: store.bucket, Key: key }))
}

// ── Uploads in pieces (files over VAULT_CHUNK_BYTES) ─────────────────────
// Each piece is kept as a temporary object until the last one arrives; then the pieces are
// joined, saved as one vault file, and removed.

const UPLOAD_ID_RE = /^[A-Za-z0-9-]{8,64}$/

export function isValidUploadId(id: string) {
  return UPLOAD_ID_RE.test(id)
}

const partKey = (uploadId: string, part: number) => `vault/_uploads/${uploadId}/${String(part).padStart(3, "0")}`

export async function saveVaultUploadPart(uploadId: string, part: number, body: Buffer) {
  if (!isValidUploadId(uploadId)) throw new Error("Invalid upload id")
  await putObject(partKey(uploadId, part), body, "application/octet-stream")
}

/** Joins pieces 0…parts-1 in order and deletes them. Throws if one is missing. */
export async function assembleVaultUpload(uploadId: string, parts: number): Promise<Buffer> {
  if (!isValidUploadId(uploadId)) throw new Error("Invalid upload id")
  const pieces: Buffer[] = []
  for (let i = 0; i < parts; i++) pieces.push(await readVaultObject(partKey(uploadId, i)))
  await discardVaultUpload(uploadId, parts)
  return Buffer.concat(pieces)
}

export async function discardVaultUpload(uploadId: string, parts: number) {
  if (!isValidUploadId(uploadId)) return
  await Promise.all(Array.from({ length: parts }, (_, i) => removeObject(partKey(uploadId, i)).catch(() => undefined)))
}

export async function saveVaultFile(options: {
  customerId: string
  fy: string
  folder: string
  fileName: string
  contentType: string
  body: Buffer
  uploadedBy: string | null
}) {
  await ensureVaultTables()
  const name = cleanFileName(options.fileName)
  const ext = path.extname(name).toLowerCase().slice(0, 12)
  const base = keySegment(path.basename(name, path.extname(name)))
  const key = `vault/${keySegment(options.customerId)}/${options.fy}/${keySegment(options.folder)}/${base}-${randomBytes(6).toString("hex")}${ext}`
  const contentType = options.contentType || "application/octet-stream"
  await putObject(key, options.body, contentType)
  const id = randomUUID()
  try {
    const rows = await sql.query<VaultFile>(
      `INSERT INTO "VaultFile" ("id","customerId","fy","folder","name","key","size","contentType","uploadedBy")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING "id","customerId","fy","folder","name","size","contentType","uploadedBy","createdAt"`,
      [id, options.customerId, options.fy, options.folder, name, key, options.body.length, contentType, options.uploadedBy],
    )
    return rows[0]
  } catch (e) {
    await removeObject(key).catch(() => undefined)
    throw e
  }
}

export async function getVaultFileRecord(id: string) {
  await ensureVaultTables()
  const rows = await sql.query<VaultFile & { key: string }>(`SELECT * FROM "VaultFile" WHERE "id" = $1 LIMIT 1`, [id])
  return rows[0] ?? null
}

export async function deleteVaultFile(id: string) {
  const rec = await getVaultFileRecord(id)
  if (!rec) return false
  await removeObject(rec.key)
  await sql.query(`DELETE FROM "VaultFile" WHERE "id" = $1`, [id])
  return true
}

export async function moveVaultFile(id: string, folder: string, fy?: string) {
  await ensureVaultTables()
  // The object key keeps its original path; the year and folder shown are the DB values.
  const rows = await sql.query(
    `UPDATE "VaultFile" SET "folder" = $2, "fy" = COALESCE($3, "fy") WHERE "id" = $1 RETURNING "id"`,
    [id, folder, fy ?? null],
  )
  return rows.length > 0
}
