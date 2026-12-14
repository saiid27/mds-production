import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { NativeSelect, Textarea } from '@/components/ui/input'
import { Spinner } from '@/components/ui/misc'
import { ErrorState } from '@/components/ui/states'
import { fetchAdminTickets, fetchAdminTicket, replyTicket } from '@/services/admin'
import { errorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'
import { useAdmin } from './admin-context'
import { AdminForbidden } from './admin-layout'
import { Pager } from './admin-ui'

function Thread({ id }: { id: string }) {
  const { t, i18n } = useTranslation()
  const client = useQueryClient()
  const [body, setBody] = useState('')
  const [close, setClose] = useState(false)
  const detail = useQuery({ queryKey: ['admin', 'ticket', id], queryFn: () => fetchAdminTicket(id) })
  const reply = useMutation({ mutationFn: () => replyTicket(id, body.trim(), close), onSuccess: async () => {
    setBody(''); setClose(false); await client.invalidateQueries({ queryKey: ['admin'] })
  }, onError: e => toast.error(errorMessage(e, t)) })
  if (detail.isLoading) return <Spinner />
  if (detail.error) return <ErrorState title={t('common:error_title')} message={errorMessage(detail.error, t)} />
  return <section className="space-y-3 rounded border p-4">
    <h2 className="font-semibold">{detail.data?.ticket.subject}</h2>
    {detail.data?.messages.map(m => <article key={m.id} className="rounded bg-muted p-3">
      <p className="text-xs">{m.author ?? '—'} · {formatDateTime(m.created_at, i18n.language)}</p><p className="whitespace-pre-wrap">{m.body}</p>
    </article>)}
    {detail.data?.ticket.status !== 'closed' && <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (body.trim()) reply.mutate() }}>
      <Textarea aria-label={t('billing:support.message')} value={body} onChange={e => setBody(e.target.value)} maxLength={4000} required />
      <label className="flex gap-2"><input type="checkbox" checked={close} onChange={e => setClose(e.target.checked)} />{t('admin:support.close_after_reply')}</label>
      <Button type="submit" loading={reply.isPending} disabled={!body.trim()}>{t('billing:support.send')}</Button>
    </form>}
  </section>
}
export function AdminSupportPage() {
  const { t } = useTranslation()
  const { can } = useAdmin()
  const allowed = can('platform.support.manage')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const tickets = useQuery({ queryKey: ['admin', 'tickets', status, page], queryFn: () => fetchAdminTickets(status || null, page), enabled: allowed })
  if (!allowed) return <AdminForbidden />
  return <div className="space-y-4"><PageHeader title={t('admin:support.title')} />
    <NativeSelect aria-label={t('admin:support.status')} value={status} onChange={e => { setStatus(e.target.value); setPage(0); setSelected(null) }}>
      <option value="">{t('common:all')}</option>{['open', 'answered', 'closed'].map(s => <option key={s} value={s}>{t(`billing:support.status.${s}`)}</option>)}
    </NativeSelect>
    {tickets.isLoading && <Spinner />}
    {tickets.error && <ErrorState title={t('common:error_title')} message={errorMessage(tickets.error, t)} />}
    {tickets.data?.length === 0 && <p>{t('billing:support.empty')}</p>}
    <div className="grid gap-4 lg:grid-cols-2"><div className="space-y-2">{tickets.data?.map(tk => <Button key={tk.id} variant="outline" className="h-auto w-full justify-start whitespace-normal text-start" onClick={() => setSelected(tk.id)}>{tk.organization_name} — {tk.subject} · {t(`billing:support.status.${tk.status}`)}</Button>)}</div>
      {selected && <Thread key={selected} id={selected} />}</div>
    <Pager page={page} total={Number(tickets.data?.[0]?.total ?? 0)} onPage={setPage} />
  </div>
}
