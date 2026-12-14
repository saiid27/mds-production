import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { LifeBuoy, MessageSquarePlus, Send } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { FormField } from '@/components/forms/form-field'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { addTicketMessage, createTicket, fetchTicketMessages, type SupportTicket } from '@/services/billing'
import { errorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { cn } from '@/lib/utils'
import { billingKeys, useBillingOverview, useTickets } from './use-billing'

const TICKET_CATEGORIES = ['account', 'billing', 'technical', 'other'] as const
const STATUS_VARIANT = { open: 'warning', answered: 'success', closed: 'muted' } as const

const newTicketSchema = z.object({
  subject: z.string().trim().min(3, 'common:validation.required').max(200),
  category: z.enum(TICKET_CATEGORIES),
  body: z.string().trim().min(1, 'common:validation.required').max(4000),
})

function NewTicketDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation()
  const { organization } = useWorkspace()
  const queryClient = useQueryClient()
  const form = useForm<z.infer<typeof newTicketSchema>>({ resolver: zodResolver(newTicketSchema), defaultValues: { subject: '', category: 'billing', body: '' } })
  const submit = form.handleSubmit(async (v) => {
    try {
      await createTicket(organization.id, v.subject, v.category, v.body)
      toast.success(t('billing:support.created'))
      form.reset()
      onOpenChange(false)
      await queryClient.invalidateQueries({ queryKey: billingKeys.tickets(organization.id) })
    } catch (e) {
      toast.error(errorMessage(e, t))
    }
  })
  const fe = form.formState.errors
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common:close')}>
        <DialogHeader><DialogTitle>{t('billing:support.new')}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <FormField label={t('billing:support.subject')} htmlFor="subject" error={fe.subject && t(fe.subject.message!)} required>
            <Input {...form.register('subject')} />
          </FormField>
          <FormField label={t('billing:support.category')} htmlFor="category">
            <NativeSelect {...form.register('category')}>
              {TICKET_CATEGORIES.map((c) => <option key={c} value={c}>{t(`billing:support.categories.${c}`)}</option>)}
            </NativeSelect>
          </FormField>
          <FormField label={t('billing:support.message')} htmlFor="body" error={fe.body && t(fe.body.message!)} required>
            <Textarea rows={5} {...form.register('body')} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('common:cancel')}</Button>
            <Button type="submit" loading={form.formState.isSubmitting}><Send /> {t('billing:support.send')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function TicketThread({ ticket }: { ticket: SupportTicket }) {
  const { t, i18n } = useTranslation()
  const { organization } = useWorkspace()
  const queryClient = useQueryClient()
  const [body, setBody] = useState('')
  const messages = useQuery({ queryKey: ['support', ticket.id], queryFn: () => fetchTicketMessages(ticket.id) })
  const reply = useMutation({
    mutationFn: () => addTicketMessage(ticket.id, body),
    onSuccess: async () => {
      setBody('')
      await queryClient.invalidateQueries({ queryKey: ['support', ticket.id] })
      await queryClient.invalidateQueries({ queryKey: billingKeys.tickets(organization.id) })
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  return (
    <div className="space-y-3">
      {messages.isLoading && <Spinner />}
      {(messages.data ?? []).map((m) => (
        <div key={m.id} className={cn('max-w-[85%] rounded-lg border p-3 text-sm', m.is_staff ? 'bg-info/8 ms-0 me-auto' : 'bg-muted ms-auto me-0')}>
          <p className="mb-1 text-xs font-medium text-muted-foreground">{m.is_staff ? t('billing:support.staff') : t('billing:support.you')} · {formatDateTime(m.created_at, i18n.language)}</p>
          <p className="whitespace-pre-wrap">{m.body}</p>
        </div>
      ))}
      {ticket.status !== 'closed' ? (
        <div className="flex gap-2">
          <Textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} placeholder={t('billing:support.reply_placeholder')} maxLength={4000} />
          <Button className="self-end" disabled={!body.trim()} loading={reply.isPending} onClick={() => reply.mutate()} aria-label={t('billing:support.send')}><Send /></Button>
        </div>
      ) : (
        <p className="text-center text-xs text-muted-foreground">{t('billing:support.closed_notice')}</p>
      )}
    </div>
  )
}

export function SupportPage() {
  const { t, i18n } = useTranslation()
  const { organization } = useWorkspace()
  const tickets = useTickets(organization.id)
  const billing = useBillingOverview(organization.id)
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const support = billing.data?.support ?? {}
  const current = tickets.data?.find((x) => x.id === selected) ?? null

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('billing:support.title')}
        description={t('billing:support.subtitle')}
        actions={<Button onClick={() => setOpen(true)}><MessageSquarePlus /> {t('billing:support.new')}</Button>}
      />
      {(support.support_phone || support.support_whatsapp || support.support_email) && (
        <Card>
          <CardContent className="flex flex-wrap gap-x-6 gap-y-1 pt-5 text-sm">
            {support.support_phone && <span>{t('billing:support.phone')}: <span dir="ltr">{formatPhone(support.support_phone)}</span></span>}
            {support.support_whatsapp && <span>{t('billing:support.whatsapp')}: <span dir="ltr">{formatPhone(support.support_whatsapp)}</span></span>}
            {support.support_email && <span>{t('billing:support.email')}: <span dir="ltr">{support.support_email}</span></span>}
            {support.support_hours && <span>{t('billing:support.hours')}: {support.support_hours}</span>}
          </CardContent>
        </Card>
      )}
      {tickets.isLoading ? <Spinner label={t('common:loading')} /> : tickets.error ? (
        <ErrorState title={t('common:error_title')} message={errorMessage(tickets.error, t)} />
      ) : (tickets.data ?? []).length === 0 ? (
        <EmptyState icon={LifeBuoy} title={t('billing:support.empty')} description={t('billing:support.empty_text')} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <Card>
            <CardContent className="divide-y p-0">
              {tickets.data!.map((tk) => (
                <button
                  key={tk.id}
                  type="button"
                  onClick={() => setSelected(tk.id)}
                  className={cn('flex w-full items-start justify-between gap-3 p-3 text-start text-sm hover:bg-muted', selected === tk.id && 'bg-muted')}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{tk.subject}</span>
                    <span className="text-xs text-muted-foreground">{t(`billing:support.categories.${tk.category}`)} · {formatDateTime(tk.last_message_at, i18n.language)}</span>
                  </span>
                  <Badge variant={STATUS_VARIANT[tk.status]}>{t(`billing:support.status.${tk.status}`)}</Badge>
                </button>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>{current?.subject ?? t('billing:support.select')}</CardTitle></CardHeader>
            <CardContent>{current ? <TicketThread ticket={current} /> : <p className="text-sm text-muted-foreground">{t('billing:support.select_text')}</p>}</CardContent>
          </Card>
        </div>
      )}
      <NewTicketDialog open={open} onOpenChange={setOpen} />
    </div>
  )
}
