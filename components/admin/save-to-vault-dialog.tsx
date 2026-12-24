"use client"

import { useEffect, useState } from "react"
import { Building2, Loader2, Search, UserPlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ONBOARDING_LABEL } from "@/lib/vault-onboarding"
import { cn } from "@/lib/utils"

type Customer = { id: string; companyName: string; city: string | null }

/** Same order as VAULT_DEFAULT_FOLDERS in lib/vault.ts (server-only). */
const FOLDERS = ["Sales", "Approvals", "Legal", "Operations", "Finance", "Impact", "Awareness"]

/**
 * Shown after a quotation or pre-service proposal is saved: file its PDF in an existing
 * client's vault folder, or in Onboarding Clients (one folder per prospective client).
 */
export function SaveToVaultDialog({
  open,
  onOpenChange,
  kind,
  config,
  clientName,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: "preservice" | "quotation"
  config: unknown
  clientName: string
  onSaved: (text: string) => void
}) {
  const [target, setTarget] = useState<"onboarding" | "customer">("onboarding")
  const [q, setQ] = useState("")
  const [customers, setCustomers] = useState<Customer[]>([])
  const [picked, setPicked] = useState<Customer | null>(null)
  const [folder, setFolder] = useState("Sales")
  const [onbName, setOnbName] = useState(clientName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (open) {
      setOnbName(clientName)
      setError("")
      setQ((prev) => prev || clientName.split(/\s+/)[0] || "")
    }
  }, [open, clientName])

  useEffect(() => {
    if (!open || target !== "customer") return
    const t = setTimeout(async () => {
      const d = await fetch(`/api/admin/vault/save-document?q=${encodeURIComponent(q)}`, { cache: "no-store" })
        .then((r) => r.json())
        .catch(() => null)
      if (d?.success) setCustomers(d.customers)
    }, 250)
    return () => clearTimeout(t)
  }, [q, open, target])

  async function save() {
    setBusy(true)
    setError("")
    try {
      if (target === "customer" && !picked) throw new Error("Choose a client")
      if (target === "onboarding" && !onbName.trim()) throw new Error("Enter the client name")
      const r = await fetch("/api/admin/vault/save-document", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          config,
          target,
          customerId: picked?.id,
          folder: target === "onboarding" ? onbName.trim() : folder,
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.success) throw new Error(d.error || "Could not save to the vault")
      onSaved(
        target === "onboarding"
          ? `PDF saved in Vault › ${ONBOARDING_LABEL} › ${d.file.fy} › ${d.file.folder}`
          : `PDF saved in Vault › ${picked!.id} ${picked!.companyName} › ${d.file.fy} › ${d.file.folder}`,
      )
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed")
    } finally {
      setBusy(false)
    }
  }

  const option = (k: "onboarding" | "customer", icon: React.ReactNode, title: string, desc: string) => (
    <button
      type="button"
      onClick={() => setTarget(k)}
      className={cn(
        "flex flex-1 items-start gap-2.5 rounded-lg border p-3 text-left transition-colors",
        target === k ? "border-green-700 bg-green-50" : "hover:bg-muted",
      )}
    >
      <span className={cn("mt-0.5", target === k ? "text-green-800" : "text-muted-foreground")}>{icon}</span>
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{desc}</span>
      </span>
    </button>
  )

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="grid-cols-1 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Save PDF to client folder</DialogTitle>
          <DialogDescription>Saved. Also file the PDF in the Vault so the team can find it later?</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2 sm:flex-row">
          {option("onboarding", <UserPlus className="h-4 w-4" />, "Onboarding client", "New client, no customer ID yet")}
          {option("customer", <Building2 className="h-4 w-4" />, "Existing client", "Save in the customer's folder")}
        </div>

        {target === "onboarding" ? (
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Client folder name</Label>
            <Input value={onbName} onChange={(e) => setOnbName(e.target.value)} placeholder="Client name" />
            <p className="text-xs text-muted-foreground">
              Saved in Vault › {ONBOARDING_LABEL} › current year › {onbName.trim() || "…"}. Re-using the same name keeps a client&apos;s files together.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Client</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, ID or city" />
              </div>
              <div className="max-h-48 overflow-y-auto rounded-md border">
                {customers.length === 0 ? (
                  <p className="p-3 text-xs text-muted-foreground">No clients found.</p>
                ) : (
                  customers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setPicked(c)}
                      className={cn(
                        "flex w-full items-center gap-2 border-b px-3 py-2 text-left text-sm last:border-0",
                        picked?.id === c.id ? "bg-green-50" : "hover:bg-muted",
                      )}
                    >
                      <span className="font-semibold text-green-800">{c.id}</span>
                      <span className="min-w-0 flex-1 truncate">{c.companyName}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{c.city}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Folder (current year)</Label>
              <Select value={folder} onValueChange={setFolder}>
                <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>{FOLDERS.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
        )}

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Skip</Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save to Vault
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
