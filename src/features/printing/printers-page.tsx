import { connectBridge } from '@/lib/printing/local-bridge'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { CheckCircle2, Link2, Link2Off, Pencil, Plus, Printer, RotateCcw, Star, Trash2, XCircle } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input, NativeSelect } from '@/components/ui/input'
import { Alert, EmptyState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FormField } from '@/components/forms/form-field'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { useBranches } from '@/features/organizations/use-workspace'
import { usePrinterConnection, usePrinterStore } from '@/stores/printer-store'
import { capabilities, requestPrinter, type TransportKind } from '@/lib/printing/transports'
import { isThermal, type Connection, type Paper, type PrinterProfile, type ReceiptData } from '@/lib/printing/types'
import { deletePrinterProfile, fetchPrintJobs, savePrinterProfile, type PrinterProfileInput } from '@/services/printing'
import { errorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'
import { receiptLabels } from '@/features/billing/receipt-print'
import { printKeys, resolveProfile, usePrint, usePrinterProfiles } from './use-print'

const PAPERS: Paper[] = ['58mm', '80mm', 'a4', 'a5']
const CONNECTIONS: Connection[] = ['browser', 'usb', 'serial', 'bluetooth', 'network_bridge']
const BAUD_RATES = [9600, 19200, 38400, 57600, 115200]

const schema = z.object({
  name: z.string().trim().min(1, 'common:validation.required').max(100),
  printer_type: z.enum(['thermal', 'standard']),
  connection: z.enum(['browser', 'usb', 'serial', 'bluetooth', 'network_bridge']),
  paper: z.enum(['58mm', '80mm', 'a4', 'a5']),
  branch_id: z.string(),
  copies: z.coerce.number().int().min(1).max(5),
  density: z.coerce.number().int().min(1).max(8),
  margin_mm: z.coerce.number().min(0).max(20),
  render_mode: z.enum(['text', 'image']),
  auto_print: z.boolean(),
  open_cash_drawer: z.boolean(),
  auto_cut: z.boolean(),
  mark_duplicates: z.boolean(),
  is_default: z.boolean(),
  footer_message: z.string().max(300),
})
type Values = z.infer<typeof schema>

const toValues = (p?: PrinterProfile): Values => ({
  name: p?.name ?? '', printer_type: p?.printer_type ?? 'thermal', connection: p?.connection ?? 'browser', paper: p?.paper ?? '80mm',
  branch_id: p?.branch_id ?? '', copies: p?.copies ?? 1, density: p?.density ?? 4, margin_mm: p?.margin_mm ?? 2,
  render_mode: p?.render_mode ?? 'image', auto_print: p?.auto_print ?? false, open_cash_drawer: p?.open_cash_drawer ?? false,
  auto_cut: p?.auto_cut ?? true, mark_duplicates: p?.mark_duplicates ?? true, is_default: p?.is_default ?? false, footer_message: p?.footer_message ?? '',
})

function ProfileDialog({ profile, open, onOpenChange }: { profile?: PrinterProfile; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation()
  const { organization } = useWorkspace()
  const branches = useBranches(organization.id)
  const queryClient = useQueryClient()
  const form = useForm<z.input<typeof schema>, unknown, Values>({ resolver: zodResolver(schema), values: toValues(profile) })
  const [type, connection, paper] = useWatch({ control: form.control, name: ['printer_type', 'connection', 'paper'] })
  const thermal = type === 'thermal' && isThermal(paper as Paper)
  const submit = form.handleSubmit(async (v) => {
    const input: PrinterProfileInput = {
      ...v, branch_id: v.branch_id || null, density: thermal ? v.density : null, code_page: null,
      footer_message: v.footer_message.trim() || null,
      open_cash_drawer: thermal && v.open_cash_drawer, auto_cut: thermal && v.auto_cut,
    }
    try {
      await savePrinterProfile(organization.id, input, profile?.id)
      toast.success(t('common:saved'))
      await queryClient.invalidateQueries({ queryKey: printKeys.profiles(organization.id) })
      onOpenChange(false)
    } catch (e) {
      toast.error(errorMessage(e, t))
    }
  })
  const fe = form.formState.errors
  const check = (name: 'auto_print' | 'open_cash_drawer' | 'auto_cut' | 'mark_duplicates' | 'is_default', disabled = false) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="size-4" disabled={disabled} {...form.register(name)} /> {t(`printing:fields.${name}`)}
    </label>
  )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common:close')} className="max-w-2xl">
        <DialogHeader><DialogTitle>{profile ? t('printing:edit') : t('printing:add')}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid max-h-[70vh] gap-4 overflow-y-auto sm:grid-cols-2" noValidate>
          <FormField label={t('printing:fields.name')} htmlFor="name" error={fe.name && t(fe.name.message!)} required className="sm:col-span-2">
            <Input {...form.register('name')} />
          </FormField>
          <FormField label={t('printing:fields.printer_type')} htmlFor="printer_type">
            <NativeSelect {...form.register('printer_type')}>
              <option value="thermal">{t('printing:types.thermal')}</option>
              <option value="standard">{t('printing:types.standard')}</option>
            </NativeSelect>
          </FormField>
          <FormField label={t('printing:fields.connection')} htmlFor="connection" hint={t(`printing:connection_hint.${connection}`)}>
            <NativeSelect {...form.register('connection')}>
              {CONNECTIONS.map((c) => <option key={c} value={c}>{t(`printing:connections.${c}`)}</option>)}
            </NativeSelect>
          </FormField>
          <FormField label={t('printing:fields.paper')} htmlFor="paper">
            <NativeSelect {...form.register('paper')}>
              {PAPERS.map((p) => <option key={p} value={p}>{t(`printing:paper.${p}`)}</option>)}
            </NativeSelect>
          </FormField>
          <FormField label={t('printing:fields.branch')} htmlFor="branch_id">
            <NativeSelect {...form.register('branch_id')}>
              <option value="">{t('printing:all_branches')}</option>
              {(branches.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </NativeSelect>
          </FormField>
          <FormField label={t('printing:fields.copies')} htmlFor="copies"><Input type="number" min={1} max={5} {...form.register('copies')} /></FormField>
          <FormField label={t('printing:fields.margin_mm')} htmlFor="margin_mm"><Input type="number" min={0} max={20} step="0.5" {...form.register('margin_mm')} /></FormField>
          {thermal && (
            <>
              <FormField label={t('printing:fields.density')} htmlFor="density" hint={t('printing:density_hint')}><Input type="number" min={1} max={8} {...form.register('density')} /></FormField>
              <FormField label={t('printing:fields.render_mode')} htmlFor="render_mode" hint={t('printing:render_hint')}>
                <NativeSelect {...form.register('render_mode')}>
                  <option value="image">{t('printing:render.image')}</option>
                  <option value="text">{t('printing:render.text')}</option>
                </NativeSelect>
              </FormField>
            </>
          )}
          <FormField label={t('printing:fields.footer_message')} htmlFor="footer_message" className="sm:col-span-2"><Input maxLength={300} {...form.register('footer_message')} /></FormField>
          <div className="grid gap-2 sm:col-span-2 sm:grid-cols-2">
            {check('is_default')}
            {check('auto_print')}
            {check('mark_duplicates')}
            {check('auto_cut', !thermal)}
            {check('open_cash_drawer', !thermal)}
          </div>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('common:cancel')}</Button>
            <Button type="submit" loading={form.formState.isSubmitting}>{t('common:save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Test documents are clearly labelled as tests; they contain no business data. */
function testDocument(kind: 'page' | 'receipt', orgName: string, t: ReturnType<typeof useTranslation>['t'], lang: string): ReceiptData {
  const now = new Date()
  return {
    lang: lang as ReceiptData['lang'],
    title: kind === 'page' ? t('printing:test.page_title') : t('printing:test.receipt_title'),
    business: { name: orgName },
    receiptNumber: 'TEST-0001',
    issuedAt: formatDateTime(now, lang),
    lines: kind === 'page' ? [] : [
      { name: t('printing:test.item', { n: 1 }), quantity: '1', unitPrice: '0.00', total: '0.00' },
      { name: t('printing:test.item', { n: 2 }), quantity: '2', unitPrice: '0.00', total: '0.00' },
    ],
    totals: kind === 'page' ? [] : [{ label: t('printing:labels.total'), value: '0.00', strong: true }],
    qr: kind === 'receipt' ? 'TEST-0001' : null,
    barcode: kind === 'receipt' ? 'TEST-0001' : null,
    footer: t('printing:test.footer'),
    labels: receiptLabels(t),
  }
}

export function PrintersPage() {
  const { t, i18n } = useTranslation()
  const { organization, branchId, can } = useWorkspace()
  const canManage = can('printing.manage')
  const profiles = usePrinterProfiles(organization.id)
  const queryClient = useQueryClient()
  const store = usePrinterStore()
  const { transport, setTransport } = usePrinterConnection()
  const { print, printing } = usePrint()
  const caps = capabilities()
  const [editing, setEditing] = useState<PrinterProfile | 'new' | null>(null)
  const [deleting, setDeleting] = useState<PrinterProfile | null>(null)
  const [connecting, setConnecting] = useState(false)
  const jobs = useQuery({ queryKey: printKeys.jobs(organization.id), queryFn: () => fetchPrintJobs(organization.id) })
  const active = resolveProfile(profiles.data ?? [], store.profileByOrg[organization.id], branchId)
  const [bridgeUrl, setBridgeUrl] = useState('https://127.0.0.1:17443')
  const [bridgeToken, setBridgeToken] = useState('')
  const [bridgePrinter, setBridgePrinter] = useState('')
  const neededKind: TransportKind | null = active?.connection === 'network_bridge' ? 'localbridge' : active?.connection === 'usb' ? 'webusb' : active?.connection === 'serial' || active?.connection === 'bluetooth' ? 'webserial' : null
  const supported = neededKind === 'localbridge' || Boolean(neededKind && caps[neededKind])

  const del = useMutation({
    mutationFn: (id: string) => deletePrinterProfile(organization.id, id),
    onSuccess: async () => {
      setDeleting(null)
      await queryClient.invalidateQueries({ queryKey: printKeys.profiles(organization.id) })
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  })

  const connect = async () => {
    if (!neededKind) return
    setConnecting(true)
    try {
      await transport?.close().catch(() => undefined)
      // Opens the browser's own device chooser: the user must pick the printer.
      const tr = neededKind === 'localbridge' ? await connectBridge({ url: bridgeUrl, token: bridgeToken, printer: bridgePrinter }) : await requestPrinter(neededKind, store.baudRate)
      setTransport(tr)
      toast.success(t('printing:connected_to', { name: tr.label }))
    } catch (e) {
      const code = e instanceof Error && /^[a-z_]+$/.test(e.message) ? e.message : 'printer_connect_failed'
      toast.error(t(`printing:errors.${code}`, { defaultValue: t('printing:errors.printer_connect_failed') }))
    } finally {
      setConnecting(false)
    }
  }
  const disconnect = async () => {
    await transport?.close().catch(() => undefined)
    setTransport(null)
  }
  const reset = async () => {
    await disconnect()
    store.reset(organization.id)
    toast.success(t('printing:reset_done'))
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('printing:title')}
        description={t('printing:subtitle')}
        actions={canManage && <Button onClick={() => setEditing('new')}><Plus /> {t('printing:add')}</Button>}
      />

      {/* This workstation */}
      <Card>
        <CardHeader>
          <CardTitle>{t('printing:workstation.title')}</CardTitle>
          <CardDescription>{t('printing:workstation.text')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={t('printing:workstation.profile')} htmlFor="ws_profile">
              <NativeSelect value={store.profileByOrg[organization.id] ?? ''} onChange={(e) => { void disconnect(); store.setProfile(organization.id, e.target.value || null) }}>
                <option value="">{t('printing:workstation.use_default')}</option>
                {(profiles.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </NativeSelect>
            </FormField>
            {(active?.connection === 'serial' || active?.connection === 'bluetooth') && (
              <FormField label={t('printing:workstation.baud')} htmlFor="baud">
                <NativeSelect value={store.baudRate} onChange={(e) => store.setBaudRate(Number(e.target.value))}>
                  {BAUD_RATES.map((b) => <option key={b} value={b}>{b}</option>)}
                </NativeSelect>
              </FormField>
            )}
          </div>
          {neededKind === 'localbridge' && <div className="grid gap-3 sm:grid-cols-3">
            <label>{t('printing:bridge.url')}<Input value={bridgeUrl} onChange={e => { void disconnect(); setBridgeUrl(e.target.value) }} /></label>
            <label>{t('printing:bridge.token')}<Input type="password" autoComplete="off" value={bridgeToken} onChange={e => { void disconnect(); setBridgeToken(e.target.value) }} /></label>
            <label>{t('printing:bridge.printer')}<Input value={bridgePrinter} onChange={e => { void disconnect(); setBridgePrinter(e.target.value) }} /></label>
          </div>}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">{t('printing:workstation.active')}:</span>
            <span className="font-medium">{active ? active.name : t('printing:workstation.browser_fallback')}</span>
            {active && <Badge variant="muted">{t(`printing:connections.${active.connection}`)} · {t(`printing:paper.${active.paper}`)}</Badge>}
            {neededKind && (transport?.connected && transport.kind === neededKind
              ? <Badge variant="success"><CheckCircle2 className="size-3" /> {t('printing:status.connected', { name: transport.label })}</Badge>
              : <Badge variant="warning"><XCircle className="size-3" /> {t('printing:status.not_connected')}</Badge>)}
          </div>
          {active && (active.connection === 'bluetooth' || active.connection === 'network_bridge') && (
            <Alert variant="warning">{t(`printing:connection_hint.${active.connection}`)}</Alert>
          )}
          {neededKind && !supported && <Alert variant="warning">{t('printing:unsupported_browser')}</Alert>}
          <div className="flex flex-wrap gap-2">
            {neededKind && (
              <>
                <Button variant="secondary" loading={connecting} disabled={!supported} onClick={() => void connect()}><Link2 /> {t('printing:actions.connect')}</Button>
                <Button variant="outline" disabled={!transport} onClick={() => void disconnect()}><Link2Off /> {t('printing:actions.disconnect')}</Button>
              </>
            )}
            <Button variant="outline" loading={printing} onClick={() => void print('test', null, testDocument('page', organization.name, t, i18n.language))}><Printer /> {t('printing:actions.test_page')}</Button>
            <Button variant="outline" loading={printing} onClick={() => void print('test', null, testDocument('receipt', organization.name, t, i18n.language))}><Printer /> {t('printing:actions.test_receipt')}</Button>
            <Button variant="ghost" onClick={() => void reset()}><RotateCcw /> {t('printing:actions.reset')}</Button>
          </div>
          <p className="text-xs text-muted-foreground">{t('printing:physical_notice')}</p>
        </CardContent>
      </Card>

      {/* Profiles */}
      <Card>
        <CardHeader><CardTitle>{t('printing:profiles')}</CardTitle></CardHeader>
        <CardContent>
          {profiles.isLoading ? <Spinner /> : (profiles.data ?? []).length === 0 ? (
            <EmptyState icon={Printer} title={t('printing:empty')} description={t('printing:empty_text')} />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('printing:fields.name')}</TableHead>
                    <TableHead>{t('printing:fields.connection')}</TableHead>
                    <TableHead>{t('printing:fields.paper')}</TableHead>
                    <TableHead>{t('printing:fields.copies')}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {profiles.data!.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium">{p.name} {p.is_default && <Star className="inline size-3.5 text-warning" aria-label={t('printing:fields.is_default')} />}</TableCell>
                      <TableCell>{t(`printing:connections.${p.connection}`)}</TableCell>
                      <TableCell>{t(`printing:paper.${p.paper}`)}</TableCell>
                      <TableCell className="tabular-nums">{p.copies}</TableCell>
                      <TableCell className="text-end">
                        {canManage && (
                          <>
                            <Button size="icon" variant="ghost" aria-label={t('common:edit')} onClick={() => setEditing(p)}><Pencil /></Button>
                            <Button size="icon" variant="ghost" aria-label={t('common:delete')} onClick={() => setDeleting(p)}><Trash2 /></Button>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Capabilities */}
      <Card>
        <CardHeader><CardTitle>{t('printing:capabilities.title')}</CardTitle><CardDescription>{t('printing:capabilities.text')}</CardDescription></CardHeader>
        <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
          {(['secureContext', 'webusb', 'webserial', 'webbluetooth'] as const).map((k) => (
            <p key={k} className="flex items-center gap-2">
              {caps[k] ? <CheckCircle2 className="size-4 text-success" /> : <XCircle className="size-4 text-muted-foreground" />}
              {t(`printing:capabilities.${k}`)}
            </p>
          ))}
          <p className="text-xs text-muted-foreground sm:col-span-2">{t('printing:capabilities.bluetooth_note')}</p>
        </CardContent>
      </Card>

      {/* History */}
      <Card>
        <CardHeader><CardTitle>{t('printing:history.title')}</CardTitle></CardHeader>
        <CardContent>
          {jobs.isLoading ? <Spinner /> : (jobs.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">{t('printing:history.empty')}</p> : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('printing:history.date')}</TableHead>
                    <TableHead>{t('printing:history.document')}</TableHead>
                    <TableHead>{t('printing:history.copy')}</TableHead>
                    <TableHead>{t('printing:history.strategy')}</TableHead>
                    <TableHead>{t('printing:history.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobs.data!.map((j) => (
                    <TableRow key={j.id}>
                      <TableCell className="whitespace-nowrap">{formatDateTime(j.created_at, i18n.language)}</TableCell>
                      <TableCell>{t(`printing:documents.${j.document_type}`)}</TableCell>
                      <TableCell className="tabular-nums">{j.copy_number}{j.is_reprint && <Badge variant="muted" className="ms-1">{t('printing:history.reprint')}</Badge>}</TableCell>
                      <TableCell>{t(`printing:strategies.${j.strategy}`)}</TableCell>
                      <TableCell>
                        {j.status === 'sent' ? <Badge variant="success">{t('printing:history.sent')}</Badge> : (
                          <Badge variant="destructive">{t(`printing:errors.${j.error_code ?? 'print_failed'}`, { defaultValue: t('printing:history.failed') })}</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {editing && <ProfileDialog open profile={editing === 'new' ? undefined : editing} onOpenChange={(o) => !o && setEditing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('printing:delete_title')}
        description={deleting?.name}
        confirmLabel={t('common:delete')}
        cancelLabel={t('common:cancel')}
        destructive
        loading={del.isPending}
        onConfirm={() => deleting && del.mutate(deleting.id)}
      />
    </div>
  )
}
