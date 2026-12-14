import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Banknote, Plus } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input, NativeSelect } from '@/components/ui/input'
import { Alert, EmptyState, ErrorState } from '@/components/ui/states'
import { AmountCell, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FormField } from '@/components/forms/form-field'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { fetchExchangeRates, saveExchangeRate } from '@/services/accounting'
import { formatDate, isoDate } from '@/lib/format'
import { parseAmount } from '@/lib/money'
import { errorMessage } from '@/lib/errors'
import { accountingKeys, useCurrencies } from './hooks'

export function ExchangeRatesPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const { organization, can } = useWorkspace()
  const base = organization.base_currency
  const currencies = useCurrencies()
  const rates = useQuery({ queryKey: accountingKeys.rates(organization.id), queryFn: () => fetchExchangeRates(organization.id) })
  const queryClient = useQueryClient()
  const foreign = (currencies.data ?? []).filter((c) => c.code !== base && !(['MRU', 'MRO'].includes(c.code) && ['MRU', 'MRO'].includes(base)))
  const [form, setForm] = useState({ currency_code: '', rate_date: isoDate(new Date()), rate: '' })
  const currency = form.currency_code || foreign[0]?.code || ''
  const valid = Boolean(currency && parseAmount(form.rate)?.greaterThan(0))

  const save = useMutation({
    mutationFn: () => saveExchangeRate(organization.id, { currency_code: currency, rate_date: form.rate_date, rate: parseAmount(form.rate)!.toFixed() }),
    onSuccess: async () => {
      toast.success(t('common:saved'))
      setForm((f) => ({ ...f, rate: '' }))
      await queryClient.invalidateQueries({ queryKey: accountingKeys.rates(organization.id) })
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  })

  return (
    <div>
      <PageHeader title={t('accounting:rates.title')} description={t('accounting:rates.subtitle', { base })} />
      <Alert variant="info" className="mb-4">{t('accounting:rates.mro_note')}</Alert>
      {can('accounting.rates.manage') && (
        <Card className="mb-4">
          <CardContent className="grid items-end gap-3 pt-4 sm:grid-cols-4 sm:pt-5">
            <FormField label={t('accounting:fields.currency')} htmlFor="rate_currency">
              <NativeSelect value={currency} onChange={(e) => setForm((f) => ({ ...f, currency_code: e.target.value }))}>
                {foreign.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
              </NativeSelect>
            </FormField>
            <FormField label={t('accounting:fields.date')} htmlFor="rate_date">
              <Input type="date" value={form.rate_date} onChange={(e) => setForm((f) => ({ ...f, rate_date: e.target.value }))} />
            </FormField>
            <FormField label={t('accounting:rates.rate_label', { currency, base })} htmlFor="rate_value">
              <Input inputMode="decimal" dir="ltr" value={form.rate} onChange={(e) => setForm((f) => ({ ...f, rate: e.target.value }))} />
            </FormField>
            <Button disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}><Plus /> {t('common:save')}</Button>
          </CardContent>
        </Card>
      )}
      {rates.error ? (
        <ErrorState title={t('common:error_title')} message={errorMessage(rates.error, t)} />
      ) : rates.data?.length === 0 ? (
        <EmptyState icon={Banknote} title={t('accounting:rates.empty')} />
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t('accounting:fields.date')}</TableHead>
                <TableHead>{t('accounting:fields.currency')}</TableHead>
                <TableHead className="text-end">{t('accounting:fields.exchange_rate')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rates.data?.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{formatDate(r.rate_date, lang)}</TableCell>
                  <TableCell>1 {r.currency_code} =</TableCell>
                  <AmountCell dir="ltr">{String(r.rate)} {base}</AmountCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
