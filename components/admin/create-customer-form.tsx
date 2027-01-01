"use client"

import { useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { CUSTOMER_INDUSTRY_OPTIONS } from "@/lib/customer-fields"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  COLLECTION_FREQUENCY_OPTIONS,
  getCitiesForState,
  INDIA_STATES,
} from "@/lib/india-locations"
import { Loader2, Plus, Trash2 } from "lucide-react"
import {
  emptyCollectionPocForm,
  type CollectionPocForm,
  type PocStatus,
} from "@/lib/poc-config"
import { PocEmailStatusControls } from "@/components/admin/poc-email-status-controls"
import { defaultContractRenewalDate } from "@/lib/admin-permissions"

export type { CollectionPocForm } from "@/lib/poc-config"

export type CreateCustomerFormState = {
  brandName: string
  tradeName: string
  industry: string
  state: string
  city: string
  lsuName: string
  lsuTechnicianName: string
  operationsIncharge: string
  primaryPocName: string
  primaryPocEmail: string
  primaryPocNumber: string
  primaryPocDesignation: string
  primaryPocEmailEnabled: boolean
  primaryPocStatus: PocStatus
  collectionPocs: CollectionPocForm[]
  serviceStartDate: string
  contractRenewalDate: string
  noOfKiosk: string
  noOfBasicKiosk: string
  noOfAdvanceKiosk: string
  noOfPanVendorKiosk: string
  noOfWallMountKiosk: string
  collectionFrequency: string
  kraftrebornCredits: string
  gstin: string
  latitude: string
  longitude: string
  logoBase64: string
  logoPreview: string
}

export const EMPTY_CREATE_CUSTOMER_FORM: CreateCustomerFormState = {
  brandName: "",
  tradeName: "",
  industry: "",
  state: "",
  city: "",
  lsuName: "",
  lsuTechnicianName: "",
  operationsIncharge: "",
  primaryPocName: "",
  primaryPocEmail: "",
  primaryPocNumber: "",
  primaryPocDesignation: "",
  primaryPocEmailEnabled: true,
  primaryPocStatus: "Active",
  collectionPocs: [emptyCollectionPocForm()],
  serviceStartDate: "",
  contractRenewalDate: "",
  noOfKiosk: "",
  noOfBasicKiosk: "0",
  noOfAdvanceKiosk: "0",
  noOfPanVendorKiosk: "0",
  noOfWallMountKiosk: "0",
  collectionFrequency: "",
  kraftrebornCredits: "",
  gstin: "",
  latitude: "",
  longitude: "",
  logoBase64: "",
  logoPreview: "",
}

function Req({ children }: { children: React.ReactNode }) {
  return (
    <Label>
      {children} <span className="text-red-500">*</span>
    </Label>
  )
}

function FormSection({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: React.ReactNode
}) {
  return (
    <section className="space-y-4 rounded-xl border border-[#ebe9e4] bg-[#fafaf8] p-4">
      <div>
        <h3 className="text-sm font-semibold text-[#141414]">{title}</h3>
        {description ? <p className="mt-0.5 text-xs text-[#6b6b6b]">{description}</p> : null}
      </div>
      {children}
    </section>
  )
}

export function CreateCustomerForm({
  form,
  setForm,
  nextId,
  error,
  loading,
  onSubmit,
  onCancel,
}: {
  form: CreateCustomerFormState
  setForm: React.Dispatch<React.SetStateAction<CreateCustomerFormState>>
  nextId: string
  error: string | null
  loading: boolean
  onSubmit: (e: React.FormEvent) => void
  onCancel: () => void
}) {
  const cities = useMemo(() => getCitiesForState(form.state), [form.state])
  const [lsuTeams, setLsuTeams] = useState<{ lsuName: string; technicianName: string }[]>([])
  const [opsManagers, setOpsManagers] = useState<string[]>([])
  const [lsuManagers, setLsuManagers] = useState<Record<string, string>>({})
  const [dropdownsLoading, setDropdownsLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setDropdownsLoading(true)
      try {
        const [teamsRes, managersRes, assignRes] = await Promise.all([
          fetch("/api/admin/lsu-teams"),
          fetch("/api/admin/operations-managers"),
          fetch("/api/admin/lsu-assignments"),
        ])
        const teamsData = await teamsRes.json()
        const managersData = await managersRes.json()
        const assignData = await assignRes.json()
        if (cancelled) return
        setLsuTeams(
          (teamsData.teams || []).map((t: { lsuName: string; technicianName: string }) => ({
            lsuName: t.lsuName,
            technicianName: t.technicianName,
          })),
        )
        setOpsManagers(
          (managersData.managers || []).map((m: { name: string }) => m.name).filter(Boolean),
        )
        const map: Record<string, string> = {}
        for (const row of assignData.assignments || []) {
          if (row.lsuName && row.operationsManagerName) map[row.lsuName] = row.operationsManagerName
        }
        setLsuManagers(map)
      } catch {
        if (!cancelled) {
          setLsuTeams([])
          setOpsManagers([])
        }
      } finally {
        if (!cancelled) setDropdownsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const selectLsu = (lsuName: string) => {
    const team = lsuTeams.find((t) => t.lsuName === lsuName)
    setForm((p) => ({
      ...p,
      lsuName,
      lsuTechnicianName: team?.technicianName || "",
      operationsIncharge: lsuManagers[lsuName] || p.operationsIncharge,
    }))
  }

  const updatePoc = (index: number, patch: Partial<CollectionPocForm>) => {
    setForm((p) => ({
      ...p,
      collectionPocs: p.collectionPocs.map((poc, i) => (i === index ? { ...poc, ...patch } : poc)),
    }))
  }

  const addPoc = () => {
    setForm((p) => ({
      ...p,
      collectionPocs: [...p.collectionPocs, emptyCollectionPocForm()],
    }))
  }

  const removePoc = (index: number) => {
    setForm((p) => ({
      ...p,
      collectionPocs:
        p.collectionPocs.length <= 1
          ? p.collectionPocs
          : p.collectionPocs.filter((_, i) => i !== index),
    }))
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <FormSection title="Customer ID" description="Auto-generated when you save.">
        <Input value={nextId || "BI01"} readOnly className="max-w-xs bg-white font-semibold text-[#1B7339]" />
      </FormSection>

      <FormSection title="Company" description="Brand and legal details shown on reports.">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Req>Customer Brand Name</Req>
          <Input
            required
            value={form.brandName}
            onChange={(e) => setForm((p) => ({ ...p, brandName: e.target.value }))}
            placeholder="Brand name"
          />
        </div>
        <div className="space-y-2">
          <Req>Customer Trade Name</Req>
          <Input
            required
            value={form.tradeName}
            onChange={(e) => setForm((p) => ({ ...p, tradeName: e.target.value }))}
            placeholder="Trade / legal name"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>GSTIN</Label>
          <Input
            value={form.gstin}
            onChange={(e) => setForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))}
            placeholder="22AAAAA0000A1Z5"
            maxLength={15}
          />
        </div>
        <div className="space-y-2">
          <Label>Customer Logo</Label>
          <Input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (!file) {
                setForm((p) => ({ ...p, logoBase64: "", logoPreview: "" }))
                return
              }
              if (file.size > 2 * 1024 * 1024) {
                alert("Logo must be under 2MB")
                return
              }
              const reader = new FileReader()
              reader.onload = () => {
                const result = String(reader.result || "")
                setForm((p) => ({ ...p, logoBase64: result, logoPreview: result }))
              }
              reader.readAsDataURL(file)
            }}
          />
          {form.logoPreview && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={form.logoPreview}
              alt="Logo preview"
              className="mt-2 h-14 w-auto max-w-[160px] rounded-lg border border-[#E5E5E5] bg-white object-contain p-1"
            />
          )}
        </div>
      </div>
      </FormSection>

      <FormSection title="Location" description="State, city, and map coordinates for collections routing.">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Req>State</Req>
          <Select
            value={form.state || undefined}
            onValueChange={(v) => setForm((p) => ({ ...p, state: v, city: "" }))}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select state" />
            </SelectTrigger>
            <SelectContent className="max-h-64">
              {INDIA_STATES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Req>City</Req>
          <Select
            value={form.city || undefined}
            onValueChange={(v) => setForm((p) => ({ ...p, city: v }))}
            disabled={!form.state}
          >
            <SelectTrigger>
              <SelectValue placeholder={form.state ? "Select city" : "Select state first"} />
            </SelectTrigger>
            <SelectContent className="max-h-64">
              {cities.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>Latitude</Label>
          <Input
            type="number"
            step="any"
            value={form.latitude}
            onChange={(e) => setForm((p) => ({ ...p, latitude: e.target.value }))}
            placeholder="e.g. 12.9716"
          />
        </div>
        <div className="space-y-2">
          <Label>Longitude</Label>
          <Input
            type="number"
            step="any"
            value={form.longitude}
            onChange={(e) => setForm((p) => ({ ...p, longitude: e.target.value }))}
            placeholder="e.g. 77.5946"
          />
        </div>
      </div>
      </FormSection>

      <FormSection title="LSU & operations" description="Field team assignment for this client.">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Req>LSU Name</Req>
          <Select
            value={form.lsuName || undefined}
            onValueChange={selectLsu}
            disabled={dropdownsLoading || lsuTeams.length === 0}
          >
            <SelectTrigger>
              <SelectValue
                placeholder={
                  dropdownsLoading
                    ? "Loading…"
                    : lsuTeams.length
                      ? "Select LSU name"
                      : "Add LSU teams in Dropdowns"
                }
              />
            </SelectTrigger>
            <SelectContent className="max-h-64">
              {lsuTeams.map((team) => (
                <SelectItem key={team.lsuName} value={team.lsuName}>
                  {team.lsuName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!dropdownsLoading && lsuTeams.length === 0 && (
            <p className="text-[11px] text-[#C62828]">
              No active LSU teams yet. Add them under Admin → Dropdowns.
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Req>LSU Technician Name</Req>
          <Input
            readOnly
            required
            value={form.lsuTechnicianName}
            placeholder="Auto-filled from LSU"
            className="bg-[#F7FBF7]"
          />
          <p className="text-[11px] text-[#6B6B6B]">Filled automatically when you select an LSU.</p>
        </div>
      </div>

      <div className="space-y-2">
        <Req>Operations Incharge</Req>
        <Select
          value={form.operationsIncharge || undefined}
          onValueChange={(v) => setForm((p) => ({ ...p, operationsIncharge: v }))}
          disabled={dropdownsLoading || opsManagers.length === 0}
          required
        >
          <SelectTrigger className="bg-white">
            <SelectValue
              placeholder={
                dropdownsLoading
                  ? "Loading…"
                  : opsManagers.length
                    ? "Select operations manager"
                    : "Add managers in Dropdowns first"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {opsManagers.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!dropdownsLoading && opsManagers.length === 0 && (
          <p className="text-[11px] text-amber-700">
            No active managers — add them under Admin → Dropdowns → Operations managers.
          </p>
        )}
      </div>
      </FormSection>

      <FormSection title="Primary POC" description="Portal login uses the primary POC email.">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Req>Primary POC name</Req>
            <Input
              required
              value={form.primaryPocName}
              onChange={(e) => setForm((p) => ({ ...p, primaryPocName: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Req>Primary POC Email</Req>
            <Input
              type="email"
              required
              value={form.primaryPocEmail}
              onChange={(e) => setForm((p) => ({ ...p, primaryPocEmail: e.target.value }))}
              placeholder="name@company.com"
            />
          </div>
          <div className="space-y-2">
            <Req>Primary POC Number</Req>
            <Input
              required
              value={form.primaryPocNumber}
              onChange={(e) => setForm((p) => ({ ...p, primaryPocNumber: e.target.value }))}
              placeholder="+91 ..."
            />
          </div>
          <div className="space-y-2">
            <Label>Primary POC Designation</Label>
            <Input
              value={form.primaryPocDesignation}
              onChange={(e) => setForm((p) => ({ ...p, primaryPocDesignation: e.target.value }))}
            />
          </div>
          <PocEmailStatusControls
            emailEnabled={form.primaryPocEmailEnabled}
            status={form.primaryPocStatus}
            onEmailEnabledChange={(value) => setForm((p) => ({ ...p, primaryPocEmailEnabled: value }))}
            onStatusChange={(value) => setForm((p) => ({ ...p, primaryPocStatus: value }))}
          />
        </div>
        <p className="text-[11px] text-[#6B6B6B]">
          Portal username = Primary POC Email. Password is generated on create; welcome email is not
          sent yet — use <strong>Send welcome emails</strong> on the Customers page after all clients
          are entered.
        </p>
      </FormSection>

      <FormSection title="Collection POCs" description="CC recipients on ESG report emails.">
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={addPoc}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add more
          </Button>
        </div>

        {form.collectionPocs.map((poc, index) => (
          <div
            key={index}
            className="space-y-3 rounded-lg border border-[#EAEAEA] bg-white p-3"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#1B7339]">
                Collection POC {index + 1}
              </p>
              {form.collectionPocs.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-red-600 hover:text-red-700"
                  onClick={() => removePoc(index)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Req>Collection POC name</Req>
                <Input
                  required
                  value={poc.name}
                  onChange={(e) => updatePoc(index, { name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Req>Collection POC Email</Req>
                <Input
                  type="email"
                  required
                  value={poc.email}
                  onChange={(e) => updatePoc(index, { email: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Req>Collection POC Number</Req>
                <Input
                  required
                  value={poc.number}
                  onChange={(e) => updatePoc(index, { number: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Collection POC Designation</Label>
                <Input
                  value={poc.designation}
                  onChange={(e) => updatePoc(index, { designation: e.target.value })}
                />
              </div>
              <PocEmailStatusControls
                emailEnabled={poc.emailEnabled}
                status={poc.status}
                onEmailEnabledChange={(value) => updatePoc(index, { emailEnabled: value })}
                onStatusChange={(value) => updatePoc(index, { status: value })}
              />
            </div>
          </div>
        ))}
      </FormSection>

      <FormSection title="Service & kiosks" description="Collection schedule and installed units.">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Req>Service Start Date</Req>
          <Input
            type="date"
            required
            value={form.serviceStartDate}
            onChange={(e) => {
              const value = e.target.value
              setForm((p) => ({
                ...p,
                serviceStartDate: value,
                contractRenewalDate: p.contractRenewalDate || defaultContractRenewalDate(value),
              }))
            }}
          />
        </div>
        <div className="space-y-2">
          <Req>Contract Renewal Date</Req>
          <Input
            type="date"
            required
            value={form.contractRenewalDate}
            onChange={(e) => setForm((p) => ({ ...p, contractRenewalDate: e.target.value }))}
          />
        </div>
        <div className="space-y-2">
          <Label>Industry</Label>
          <Select
            value={form.industry || undefined}
            onValueChange={(v) => setForm((p) => ({ ...p, industry: v }))}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select industry" />
            </SelectTrigger>
            <SelectContent>
              {CUSTOMER_INDUSTRY_OPTIONS.map((opt) => (
                <SelectItem key={opt} value={opt}>
                  {opt}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Req>Collection Frequency</Req>
          <Select
            value={form.collectionFrequency || undefined}
            onValueChange={(v) => setForm((p) => ({ ...p, collectionFrequency: v }))}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select frequency" />
            </SelectTrigger>
            <SelectContent>
              {COLLECTION_FREQUENCY_OPTIONS.map((opt) => (
                <SelectItem key={opt} value={opt}>
                  {opt}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="space-y-2">
          <Req>No. Of Kiosk</Req>
          <Input
            type="number"
            min={0}
            required
            value={form.noOfKiosk}
            onChange={(e) => setForm((p) => ({ ...p, noOfKiosk: e.target.value }))}
          />
        </div>
        <div className="space-y-2">
          <Label>No. of Basic Kiosk</Label>
          <Input
            type="number"
            min={0}
            value={form.noOfBasicKiosk}
            onChange={(e) => setForm((p) => ({ ...p, noOfBasicKiosk: e.target.value }))}
          />
        </div>
        <div className="space-y-2">
          <Label>No. of Advance Kiosk</Label>
          <Input
            type="number"
            min={0}
            value={form.noOfAdvanceKiosk}
            onChange={(e) => setForm((p) => ({ ...p, noOfAdvanceKiosk: e.target.value }))}
          />
        </div>
        <div className="space-y-2">
          <Label>No. of Pan Vendor Kiosk</Label>
          <Input
            type="number"
            min={0}
            value={form.noOfPanVendorKiosk}
            onChange={(e) => setForm((p) => ({ ...p, noOfPanVendorKiosk: e.target.value }))}
          />
        </div>
        <div className="space-y-2">
          <Label>No. of wall mount Kiosk</Label>
          <Input
            type="number"
            min={0}
            value={form.noOfWallMountKiosk}
            onChange={(e) => setForm((p) => ({ ...p, noOfWallMountKiosk: e.target.value }))}
          />
        </div>
      </div>
      </FormSection>

      <FormSection title="KraftReborn credits" description="Credits start locked. Unlock them from KR Credits once payment is cleared.">
        <div className="space-y-2">
          <Req>KR Amount (₹)</Req>
          <Input
            type="number"
            min={0}
            step={1}
            required
            value={form.kraftrebornCredits}
            onChange={(e) => setForm((p) => ({ ...p, kraftrebornCredits: e.target.value }))}
            placeholder="e.g. 30000"
            className="max-w-xs"
          />
        </div>
      </FormSection>

      <div className="flex justify-end gap-2 border-t border-[#ebe9e4] pt-4">
        <Button type="button" variant="outline" className="rounded-full" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={
            loading ||
            !form.state ||
            !form.city ||
            !form.lsuName ||
            !form.lsuTechnicianName ||
            !form.collectionFrequency ||
            form.kraftrebornCredits === ""
          }
          className="rounded-full bg-[#1B7339] hover:bg-[#145a2c]"
        >
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Create Customer
        </Button>
      </div>
    </form>
  )
}

export function useNextCustomerId(open: boolean) {
  const [nextId, setNextId] = useState("BI01")

  useEffect(() => {
    if (!open) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch("/api/admin/customers?nextId=1")
        const data = await res.json()
        if (!cancelled && data?.nextId) setNextId(data.nextId)
      } catch {
        if (!cancelled) setNextId("BI01")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open])

  return nextId
}
