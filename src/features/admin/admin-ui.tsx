import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/input'
import { FormField } from '@/components/forms/form-field'
import { PAGE_SIZE } from '@/services/admin'
import { formatMoney } from '@/lib/format'

export function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <Card>
      <CardContent className="pt-5">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  )
}

/** One line per currency: totals are never summed across currencies. */
export function MoneyList({ rows, field = "total", empty = "—" }: { rows: object[]; field?: string; empty?: string }) {
  const { i18n } = useTranslation()
  if (rows.length === 0) return <>{empty}</>
  return (
    <span className="flex flex-col">
      {(rows as Record<string, unknown>[]).map((r) => <span key={String(r.currency)}>{formatMoney(String(r[field] ?? 0), String(r.currency), i18n.language)}</span>)}
    </span>
  )
}

export function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  const { t } = useTranslation()
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  if (pages <= 1) return null
  return (
    <div className="flex items-center justify-end gap-2 pt-3 text-sm">
      <Button size="icon" variant="outline" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label={t('admin:pager.previous')}><ChevronLeft className="rtl:rotate-180" /></Button>
      <span className="tabular-nums">{t('admin:pager.page', { page: page + 1, pages })}</span>
      <Button size="icon" variant="outline" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)} aria-label={t('admin:pager.next')}><ChevronRight className="rtl:rotate-180" /></Button>
    </div>
  )
}

/**
 * Confirmation for a sensitive administrative action. A written reason is
 * required (it is stored in the audit trail by the database).
 */
export function ReasonDialog({
  open, onOpenChange, title, description, confirmLabel, destructive, loading, onConfirm, children, requireReason = true,
}: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: ReactNode; confirmLabel: string
  destructive?: boolean; loading?: boolean; onConfirm: (reason: string) => void; children?: ReactNode; requireReason?: boolean
}) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const invalid = requireReason && reason.trim().length < 3
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => { if (!o) { setReason(''); setTouched(false) } onOpenChange(o) }}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      cancelLabel={t('common:cancel')}
      destructive={destructive}
      loading={loading}
      onConfirm={() => { setTouched(true); if (!invalid) onConfirm(reason.trim()) }}
    >
      {children}
      {requireReason && (
        <FormField label={t('admin:reason')} htmlFor="reason" error={touched && invalid ? t('admin:reason_required') : undefined} required>
          <Textarea id="reason" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      )}
    </ConfirmDialog>
  )
}
