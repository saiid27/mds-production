import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { BookOpen, Lock, Pencil, Plus, Search } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { Switch } from '@/components/ui/tabs-switch'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { Skeleton } from '@/components/ui/misc'
import { FormField } from '@/components/forms/form-field'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { saveAccount } from '@/services/accounting'
import { accountDepths, accountName } from '@/lib/accounts'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { ACCOUNT_SUBTYPES, type Account, type AccountType } from '@/types/domain'
import { accountingKeys, useAccounts, useCurrencies } from './hooks'

const TYPES: AccountType[] = ['asset', 'liability', 'equity', 'revenue', 'expense']

const schema = z.object({
  code: z.string().trim().regex(/^[0-9A-Za-z.-]{1,20}$/, 'accounting:validation.code'),
  name: z.string().trim().min(1, 'common:validation.required').max(200),
  account_type: z.enum(TYPES as [AccountType, ...AccountType[]]),
  account_subtype: z.string().min(1),
  parent_id: z.string().optional(),
  description: z.string().max(1000).optional(),
  is_postable: z.boolean(),
  currency_code: z.string().optional(),
  is_active: z.boolean(),
})
type Values = z.infer<typeof schema>

function AccountDialog({ account, accounts, open, onOpenChange }: { account: Account | null; accounts: Account[]; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const { organization } = useWorkspace()
  const currencies = useCurrencies()
  const queryClient = useQueryClient()
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    values: account
      ? {
          code: account.code, name: accountName(account, lang), account_type: account.account_type, account_subtype: account.account_subtype,
          parent_id: account.parent_id ?? '', description: account.description ?? '', is_postable: account.is_postable,
          currency_code: account.currency_code ?? '', is_active: account.is_active,
        }
      : { code: '', name: '', account_type: 'expense', account_subtype: 'operating_expense', parent_id: '', description: '', is_postable: true, currency_code: '', is_active: true },
  })
  const [type, isPostable, isActive] = useWatch({ control: form.control, name: ['account_type', 'is_postable', 'is_active'] })
  const parents = accounts.filter((a) => !a.is_postable && a.account_type === type && a.id !== account?.id)
  const locked = Boolean(account?.is_system)

  const mutation = useMutation({
    mutationFn: (v: Values) =>
      saveAccount(organization.id, {
        id: account?.id,
        ...v,
        // Keep template translations unless the name was actually changed.
        name: account && v.name === accountName(account, lang) ? account.name : v.name,
        parent_id: v.parent_id || null,
        currency_code: v.currency_code || null,
      }),
    onSuccess: async () => {
      toast.success(t('common:saved'))
      await queryClient.invalidateQueries({ queryKey: accountingKeys.accounts(organization.id) })
      onOpenChange(false)
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  const fe = form.formState.errors

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common:close')}>
        <DialogHeader>
          <DialogTitle>{account ? t('accounting:accounts.edit') : t('accounting:accounts.new')}</DialogTitle>
          {locked && <DialogDescription>{t('accounting:accounts.system_locked')}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={form.handleSubmit((v) => mutation.mutate(v))} className="grid gap-4 sm:grid-cols-2" noValidate>
          <FormField label={t('accounting:fields.code')} htmlFor="code" error={fe.code && t(fe.code.message!)} required>
            <Input dir="ltr" disabled={locked} {...form.register('code')} />
          </FormField>
          <FormField label={t('accounting:fields.type')} htmlFor="account_type">
            <NativeSelect
              disabled={Boolean(account)}
              value={type}
              onChange={(e) => {
                const v = e.target.value as AccountType
                form.setValue('account_type', v)
                form.setValue('account_subtype', ACCOUNT_SUBTYPES[v][0]!)
                form.setValue('parent_id', '')
              }}
            >
              {TYPES.map((x) => <option key={x} value={x}>{t(`accounting:types.${x}`)}</option>)}
            </NativeSelect>
          </FormField>
          <FormField label={t('accounting:fields.name')} htmlFor="name" error={fe.name && t(fe.name.message!)} required className="sm:col-span-2">
            <Input {...form.register('name')} />
          </FormField>
          <FormField label={t('accounting:fields.subtype')} htmlFor="account_subtype">
            <NativeSelect disabled={locked} {...form.register('account_subtype')}>
              {ACCOUNT_SUBTYPES[type].map((s) => <option key={s} value={s}>{t(`accounting:subtypes.${s}`)}</option>)}
            </NativeSelect>
          </FormField>
          <FormField label={t('accounting:fields.parent')} htmlFor="parent_id">
            <NativeSelect disabled={locked} {...form.register('parent_id')}>
              <option value="">{t('accounting:accounts.no_parent')}</option>
              {parents.map((p) => <option key={p.id} value={p.id}>{p.code} · {accountName(p, lang)}</option>)}
            </NativeSelect>
          </FormField>
          <FormField label={t('accounting:fields.currency')} htmlFor="currency_code" hint={t('accounting:accounts.currency_hint')}>
            <NativeSelect {...form.register('currency_code')}>
              <option value="">{t('accounting:accounts.any_currency')}</option>
              {(currencies.data ?? []).map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
            </NativeSelect>
          </FormField>
          <div className="flex flex-col gap-3 pt-1">
            <label className="flex items-center justify-between gap-2 text-sm">
              {t('accounting:fields.postable')}
              <Switch disabled={locked} checked={isPostable} onCheckedChange={(v) => form.setValue('is_postable', v)} />
            </label>
            <label className="flex items-center justify-between gap-2 text-sm">
              {t('accounting:fields.active')}
              <Switch disabled={locked} checked={isActive} onCheckedChange={(v) => form.setValue('is_active', v)} />
            </label>
          </div>
          <FormField label={t('accounting:fields.description')} htmlFor="description" className="sm:col-span-2">
            <Textarea rows={2} {...form.register('description')} />
          </FormField>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('common:cancel')}</Button>
            <Button type="submit" loading={mutation.isPending}>{t('common:save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ChartOfAccountsPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const { organization, can } = useWorkspace()
  const accounts = useAccounts(organization.id)
  const [search, setSearch] = useState('')
  const [type, setType] = useState<AccountType | 'all'>('all')
  const [editing, setEditing] = useState<Account | null>(null)
  const [open, setOpen] = useState(false)
  const canManage = can('accounting.accounts.manage')

  const depths = useMemo(() => accountDepths(accounts.data ?? []), [accounts.data])
  const rows = useMemo(() => {
    const q = search.trim().toLocaleLowerCase()
    return (accounts.data ?? []).filter(
      (a) => (type === 'all' || a.account_type === type) && (!q || a.code.toLowerCase().includes(q) || accountName(a, lang).toLocaleLowerCase().includes(q)),
    )
  }, [accounts.data, search, type, lang])

  return (
    <div>
      <PageHeader
        title={t('accounting:accounts.title')}
        description={t('accounting:accounts.subtitle')}
        actions={canManage && <Button onClick={() => { setEditing(null); setOpen(true) }}><Plus /> {t('accounting:accounts.new')}</Button>}
      />
      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3 top-2.5 size-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('accounting:accounts.search')} className="ps-9" aria-label={t('accounting:accounts.search')} />
        </div>
        <NativeSelect value={type} onChange={(e) => setType(e.target.value as AccountType | 'all')} className="sm:w-48" aria-label={t('accounting:fields.type')}>
          <option value="all">{t('accounting:accounts.all_types')}</option>
          {TYPES.map((x) => <option key={x} value={x}>{t(`accounting:types.${x}`)}</option>)}
        </NativeSelect>
      </div>

      {accounts.error ? (
        <ErrorState title={t('common:error_title')} message={errorMessage(accounts.error, t)} onRetry={() => accounts.refetch()} retryLabel={t('common:retry')} />
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-28">{t('accounting:fields.code')}</TableHead>
                <TableHead>{t('accounting:fields.name')}</TableHead>
                <TableHead className="hidden md:table-cell">{t('accounting:fields.subtype')}</TableHead>
                <TableHead className="hidden sm:table-cell">{t('accounting:fields.status')}</TableHead>
                <TableHead className="w-12"><span className="sr-only">{t('common:actions')}</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.isLoading &&
                Array.from({ length: 8 }).map((_, i) => (
                  <TableRow key={i}><TableCell colSpan={5}><Skeleton className="h-4 w-full" /></TableCell></TableRow>
                ))}
              {!accounts.isLoading && rows.length === 0 && (
                <TableRow><TableCell colSpan={5}><EmptyState icon={BookOpen} title={t('common:no_results')} /></TableCell></TableRow>
              )}
              {rows.map((a) => (
                <TableRow key={a.id} className={cn(!a.is_postable && 'bg-muted/30 font-semibold', !a.is_active && 'opacity-50')}>
                  <TableCell className="font-mono text-xs" dir="ltr">{a.code}</TableCell>
                  <TableCell>
                    <span style={{ paddingInlineStart: `${(depths.get(a.id) ?? 0) * 1.1}rem` }} className="inline-flex items-center gap-1.5">
                      {accountName(a, lang)}
                      {a.is_system && <Lock className="size-3 text-muted-foreground" aria-label={t('accounting:accounts.system')} />}
                    </span>
                  </TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground md:table-cell">{t(`accounting:subtypes.${a.account_subtype}`)}</TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <span className="flex flex-wrap gap-1">
                      {!a.is_postable && <Badge variant="muted">{t('accounting:accounts.header')}</Badge>}
                      {a.is_control && <Badge variant="info">{t('accounting:accounts.control')}</Badge>}
                      {a.currency_code && <Badge variant="outline">{a.currency_code}</Badge>}
                      {!a.is_active && <Badge variant="destructive">{t('accounting:accounts.inactive')}</Badge>}
                    </span>
                  </TableCell>
                  <TableCell>
                    {canManage && (
                      <Button variant="ghost" size="icon-sm" onClick={() => { setEditing(a); setOpen(true) }} aria-label={t('common:edit')}>
                        <Pencil />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {open && <AccountDialog account={editing} accounts={accounts.data ?? []} open={open} onOpenChange={setOpen} />}
    </div>
  )
}
