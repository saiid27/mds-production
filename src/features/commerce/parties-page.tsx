import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { listParties, saveParty, type Party } from '@/services/commerce'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { errorMessage } from '@/lib/errors'
import { formatMoney } from '@/lib/format'

export function PartyForm({ kind, onDone }: { kind: Party['kind']; onDone?: () => void }) {
  const { organization } = useWorkspace(); const { t } = useTranslation(); const client = useQueryClient()
  const [name,setName] = useState(''); const [phone,setPhone] = useState(''); const [address,setAddress] = useState('')
  const save = useMutation({ mutationFn: () => saveParty(organization.id,{kind,name,phone:phone || null,address:address || null}), onSuccess: async () => { setName(''); setPhone(''); setAddress(''); await client.invalidateQueries({queryKey:['org',organization.id,'parties']}); toast.success(t('common:saved')); onDone?.() }, onError: e => toast.error(errorMessage(e,t)) })
  return <form className="grid gap-3 rounded border p-3 sm:grid-cols-3" onSubmit={e => { e.preventDefault(); save.mutate() }}><label>{t('commerce:name')}<Input required maxLength={200} value={name} onChange={e => setName(e.target.value)} /></label><label>{t('commerce:phone')}<Input type="tel" maxLength={20} value={phone} onChange={e => setPhone(e.target.value)} /></label><label>{t('commerce:address')}<Input maxLength={500} value={address} onChange={e => setAddress(e.target.value)} /></label><Button type="submit" loading={save.isPending}>{t('common:save')}</Button></form>
}
export function PartiesPage() {
  const { module } = useParams(); const kind = module==='suppliers' ? 'supplier' : 'customer'
  const { organization,can } = useWorkspace(); const { t,i18n } = useTranslation()
  const parties = useQuery({queryKey:['org',organization.id,'parties',kind],queryFn:()=>listParties(organization.id,kind)})
  return <div className="space-y-4"><PageHeader title={t(`app:nav.items.${module}`)} description={t('commerce:party_note')} />{can(kind==='customer'?'customers.manage':'suppliers.manage') && <PartyForm key={kind} kind={kind} />}{parties.isLoading && <Spinner />}{parties.error && <ErrorState title={t('common:error_title')} message={errorMessage(parties.error,t)} />}<div className="overflow-x-auto"><table className="w-full text-start"><thead><tr>{['name','phone','address','outstanding'].map(k=><th className="p-3 text-start" key={k}>{t(`commerce:${k}`)}</th>)}<th /></tr></thead><tbody>{parties.data?.map(p=><tr key={p.id} className="border-t"><td className="p-3">{p.name}</td><td className="p-3" dir="ltr">{p.phone}</td><td className="p-3">{p.address}</td><td className="p-3">{formatMoney(p.balance,organization.base_currency,i18n.language)}</td><td className="p-3"><Link className="underline" to={`/app/m/invoices?party=${p.id}`}>{t('commerce:statement')}</Link></td></tr>)}</tbody></table></div></div>
}
