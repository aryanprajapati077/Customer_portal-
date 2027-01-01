/**
 * Month folders. The vault stores one folder level per year, so a month inside a folder is saved
 * as "<Folder> - <Month> <Year>" (the ops panel files verified collection photos this way:
 * "Operations - December 2026"). The vault page shows these inside their parent folder.
 */
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]
const MONTH_FOLDER_RE = new RegExp(`^(.+) - ((${MONTHS.join("|")}) (\\d{4}))$`)

/** "Operations - December 2026" → its parent, label and sort position; null for any other folder. */
export function parseMonthFolder(name: string) {
  const m = name.match(MONTH_FOLDER_RE)
  if (!m) return null
  return { parent: m[1], label: m[2], order: Number(m[4]) * 12 + MONTHS.indexOf(m[3]) }
}

/** Folders of one year as a tree. A month folder whose parent is not there stays at the top. */
export function groupMonthFolders<T extends { name: string; count: number }>(folders: T[]) {
  const names = new Set(folders.map((f) => f.name))
  const isChild = (f: T) => names.has(parseMonthFolder(f.name)?.parent ?? "")
  return folders
    .filter((f) => !isChild(f))
    .map((f) => {
      const months = folders
        .map((c) => ({ ...c, month: parseMonthFolder(c.name) }))
        .filter((c) => c.month?.parent === f.name)
        .sort((a, b) => b.month!.order - a.month!.order)
        .map((c) => ({ name: c.name, label: c.month!.label, count: c.count }))
      return { ...f, months, total: f.count + months.reduce((n, c) => n + c.count, 0) }
    })
}
