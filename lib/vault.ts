import "server-only"
import { mkdir, readFile, unlink, writeFile } from "fs/promises"
import path from "path"
import { randomBytes, randomUUID } from "crypto"
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3"
import { sql } from "@/lib/db"
import { getR2Client, getR2Config } from "@/lib/object-storage"

/**
 * Customer document vault. Files live in a private Cloudflare R2 bucket under
 * vault/<customerId>/<fy>/<folder>/… and every download goes through an
 * admin-authenticated route.
 *
 * Storage: the VAULT_R2_* variables point at a dedicated R2 bucket (its own Cloudflare
 * account). Files uploaded before that bucket existed live in the main assets bucket
 * (R2_*), so reads and deletes fall back to it. Without either (local dev) files go
 * to ./.vault-storage.
 */

type VaultStore = { client: S3Client; bucket: string }

function vaultR2Config() {
  const accountId = process.env.VAULT_R2_ACCOUNT_ID?.trim()
  const accessKeyId = process.env.VAULT_R2_ACCESS_KEY_ID?.trim()
  const secretAccessKey = process.env.VAULT_R2_SECRET_ACCESS_KEY?.trim()
  const bucket = process.env.VAULT_R2_BUCKET_NAME?.trim()
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null
  return { accountId, accessKeyId, secretAccessKey, bucket }
}

/** The dedicated vault bucket, or null when VAULT_R2_* is not configured. */
function dedicatedStore(): VaultStore | null {
  const config = vaultR2Config()
  if (!config) return null
  const g = globalThis as typeof globalThis & { __buffVaultR2?: S3Client }
  if (!g.__buffVaultR2) {
    g.__buffVaultR2 = new S3Client({
      region: "auto",
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    })
  }
  return { client: g.__buffVaultR2, bucket: config.bucket }
}

/** The main assets bucket, where vault files were kept before the dedicated bucket. */
function legacyStore(): VaultStore | null {
  const config = getR2Config()
  if (!config) return null
  return { client: getR2Client(config), bucket: config.bucket }
}

/** Where new uploads go. */
function primaryStore(): VaultStore | null {
  return dedicatedStore() ?? legacyStore()
}

function isMissingObject(error: unknown) {
  const e = error as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } }
  return e?.name === "NoSuchKey" || e?.Code === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404
}

async function getFromStore(store: VaultStore, key: string): Promise<Buffer> {
  const res = await store.client.send(new GetObjectCommand({ Bucket: store.bucket, Key: key }))
  const bytes = await res.Body?.transformToByteArray()
  if (!bytes) throw new Error("Vault file is empty")
  return Buffer.from(bytes)
}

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

/** Vercel caps a function request body at 4.5 MB; keep a margin for the multipart envelope. */
export const VAULT_MAX_BYTES = 4 * 1024 * 1024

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

  const folders = years.flatMap(({ fy }) => {
    const names = new Set<string>(VAULT_DEFAULT_FOLDERS)
    for (const f of custom) if (f.fy === fy) names.add(f.name)
    for (const f of files) if (f.fy === fy) names.add(f.folder)
    return [...names].map((name) => ({
      fy,
      name,
      isDefault: (VAULT_DEFAULT_FOLDERS as readonly string[]).includes(name),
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
      ORDER BY COALESCE(v.n, 0) DESC, c."companyName" ASC
      LIMIT 300`,
    [like],
  )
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
  const store = primaryStore()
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
  const dedicated = dedicatedStore()
  const legacy = legacyStore()
  if (!dedicated && !legacy) return readFile(path.join(LOCAL_ROOT, key))
  if (dedicated) {
    try {
      return await getFromStore(dedicated, key)
    } catch (error) {
      if (!legacy || !isMissingObject(error)) throw error
    }
  }
  return getFromStore(legacy!, key)
}

async function removeObject(key: string) {
  const stores = [dedicatedStore(), legacyStore()].filter((s): s is VaultStore => Boolean(s))
  if (!stores.length) {
    await unlink(path.join(LOCAL_ROOT, key)).catch(() => undefined)
    return
  }
  // Deleting a key that is not there succeeds on R2, so clear it from both buckets.
  await Promise.all(
    stores.map((store) => store.client.send(new DeleteObjectCommand({ Bucket: store.bucket, Key: key }))),
  )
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
