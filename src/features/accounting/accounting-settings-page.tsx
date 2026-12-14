import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus, ShieldCheck } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, NativeSelect } from '@/components/ui/input'
import { Switch } from '@/components/ui/tabs-switch'
import { Alert, ErrorState } from '@/components/ui/states'
import { Badge } from '@/components/ui/badge'
import { FormField } from '@/components/forms/form-field'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { qk, useOrganizationSettings } from '@/features/organizations/use-workspace'
import { saveCostCenter, updateAccountingSettings } from '@/services/accounting'
import { fetchIntegrityCheck } from '@/services/reports'
import { accountName } from '@/lib/accounts'
import { errorMessage } from '@/lib/errors'
import { accountingKeys, useAccounts, useCostCenters } from './hooks'

export function AccountingSettingsPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const { organization, can } = useWorkspace()
  const settings = useOrganizationSettings(organization.id)
  const accounts = useAccounts(organization.id)
  const costCenters = useCostCenters(organization.id)
  const queryClient = useQueryClient()
  const canManage = can('accounting.periods.manage')
  const [cc, setCc] = useState({ code: '', name: '' })
  const [runCheck, setRunCheck] = useState(false)
  const integrity = useQuery({ queryKey: ['org', organization.id, 'integrity'], queryFn: () => fetchIntegrityCheck(organization.id), enabled: runCheck && can('reports.view') })

  const update = useMutation({
    mutationFn: (patch: Record<string, unknown>) => updateAccountingSettings(organization.id, patch),
    onSuccess: async () => { toast.success(t('common:saved')); await queryClient.invalidateQueries({ queryKey: qk.settings(organization.id) }) },
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  const addCc = useMutation({
    mutationFn: () => saveCostCenter(organization.id, cc),
    onSuccess: async () => { setCc({ code: '', name: '' }); await queryClient.invalidateQueries({ queryKey: accountingKeys.costCenters(organization.id) }) },
    onError: (e) => toast.error(errorMessage(e, t)),
  })

  if (settings.error) return <ErrorState title={t('common:error_title')} message={errorMessage(settings.error, t)} />
  const s = settings.data
  const reAccounts = (accounts.data ?? []).filter((a) => a.account_subtype === 'retained_earnings' && a.is_postable)

  return (
    <div className="space-y-4">
      <PageHeader title={t('accounting:settings.title')} description={t('accounting:settings.subtitle')} />
      <Card>
        <CardHeader><CardTitle>{t('accounting:settings.controls')}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <label className="flex items-start justify-between gap-4">
            <span>
              <span className="block text-sm font-medium">{t('accounting:settings.require_approval')}</span>
              <span className="block text-xs text-muted-foreground">{t('accounting:settings.require_approval_hint')}</span>
            </span>
            <Switch disabled={!canManage || !s} checked={Boolean(s?.require_journal_approval)} onCheckedChange={(v) => update.mutate({ require_journal_approval: v })} />
          </label>
          <label className="flex items-start justify-between gap-4">
            <span>
              <span className="block text-sm font-medium">{t('accounting:settings.allow_self_approval')}</span>
              <span className="block text-xs text-muted-foreground">{t('accounting:settings.allow_self_approval_hint')}</span>
            </span>
            <Switch disabled={!canManage || !s} checked={Boolean(s?.allow_self_approval)} onCheckedChange={(v) => update.mutate({ allow_self_approval: v })} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={t('accounting:settings.retained_earnings')} htmlFor="re_account">
              <NativeSelect disabled={!canManage} value={s?.retained_earnings_account_id ?? ''} onChange={(e) => update.mutate({ retained_earnings_account_id: e.target.value })}>
                {reAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {accountName(a, lang)}</option>)}
              </NativeSelect>
            </FormField>
            <FormField label={t('accounting:settings.journal_prefix')} htmlFor="je_prefix" hint={t('accounting:settings.journal_prefix_hint')}>
              <Input dir="ltr" disabled={!canManage} defaultValue={s?.journal_number_prefix} key={s?.journal_number_prefix}
                onBlur={(e) => { const v = e.target.value.trim().toUpperCase(); if (v && v !== s?.journal_number_prefix) update.mutate({ journal_number_prefix: v }) }} />
            </FormField>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('accounting:settings.cost_centers')}</CardTitle>
          <CardDescription>{t('accounting:settings.cost_centers_hint')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(costCenters.data ?? []).map((c) => <Badge key={c.id} variant="outline">{c.code} · {c.name}</Badge>)}
            {costCenters.data?.length === 0 && <p className="text-sm text-muted-foreground">{t('accounting:settings.no_cost_centers')}</p>}
          </div>
          {can('accounting.accounts.manage') && (
            <div className="flex flex-wrap items-end gap-2">
              <FormField label={t('accounting:fields.code')} htmlFor="cc_code" className="w-32"><Input dir="ltr" value={cc.code} onChange={(e) => setCc({ ...cc, code: e.target.value })} /></FormField>
              <FormField label={t('accounting:fields.name')} htmlFor="cc_name" className="flex-1"><Input value={cc.name} onChange={(e) => setCc({ ...cc, name: e.target.value })} /></FormField>
              <Button variant="outline" disabled={!cc.code || !cc.name} loading={addCc.isPending} onClick={() => addCc.mutate()}><Plus /> {t('common:add')}</Button>
            </div>
          )}
        </CardContent>
      </Card>

      {can('reports.view') && (
        <Card>
          <CardHeader>
            <CardTitle>{t('accounting:settings.integrity')}</CardTitle>
            <CardDescription>{t('accounting:settings.integrity_hint')}</CardDescription>
          </CardHeader>
          <CardContent>
            {!runCheck ? (
              <Button variant="outline" onClick={() => setRunCheck(true)}><ShieldCheck /> {t('accounting:settings.run_check')}</Button>
            ) : integrity.isLoading ? null : integrity.data?.length === 0 ? (
              <Alert variant="success">{t('accounting:settings.integrity_ok')}</Alert>
            ) : (
              <Alert variant="error" title={t('accounting:settings.integrity_issues')}>
                <ul className="list-disc ps-4">{integrity.data?.map((i, n) => <li key={n}>{i.check_name}: {i.detail}</li>)}</ul>
              </Alert>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
