import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { Copy, ImagePlus, MailPlus, Pencil, Plus, ShieldCheck, Trash2, UserX, UserCheck } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { Checkbox, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs-switch'
import { ConfirmDialog, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Alert, ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { FormField } from '@/components/forms/form-field'
import { useAuth } from '@/features/auth/auth-context'
import { useWorkspace } from './workspace-context'
import { qk, useBranches, useModules } from './use-workspace'
import {
  deleteRole, fetchInvitations, fetchMembers, fetchPermissionCatalog, fetchRolePermissions, fetchRoles, inviteMemberByPhone,
  revokeInvitation, saveBranch, saveRole, setMemberRoles, setMemberStatus, setModuleEnabled, updateOrganization, uploadOrganizationLogo,
} from '@/services/organizations'
import { SELECTABLE_MODULES, INDUSTRIES } from '@/features/onboarding/industry-presets'
import { PhoneInput } from '@/components/forms/phone-input'
import { DEFAULT_COUNTRY, toE164, formatPhone } from '@/lib/phone'
import type { CountryCode } from 'libphonenumber-js'
import { env } from '@/lib/env'
import { formatDate } from '@/lib/format'
import { errorMessage } from '@/lib/errors'
import type { Branch, Member, ModuleCode, Organization, Role } from '@/types/domain'

const orgKeys = {
  members: (id: string) => ['org', id, 'members'] as const,
  invitations: (id: string) => ['org', id, 'invitations'] as const,
  roles: (id: string) => ['org', id, 'roles'] as const,
  rolePerms: (id: string) => ['org', id, 'role-permissions'] as const,
}

function useRoleLabel() {
  const { t } = useTranslation()
  return (r: Pick<Role, 'key' | 'name' | 'is_system'>) => (r.is_system ? t(`app:roles.${r.key}`, { defaultValue: r.name }) : r.name)
}

// ---------------------------------------------------------------- general
function GeneralTab() {
  const { t } = useTranslation()
  const { organization, can } = useWorkspace()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const canEdit = can('org.settings.manage')
  const form = useForm<Partial<Organization>>({ values: organization })
  const save = useMutation({
    mutationFn: (v: Partial<Organization>) => updateOrganization(organization.id, v),
    onSuccess: async () => { toast.success(t('common:saved')); await queryClient.invalidateQueries({ queryKey: qk.organizations(user!.id) }) },
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  const logo = useMutation({
    mutationFn: (f: File) => uploadOrganizationLogo(organization.id, f),
    onSuccess: async () => { toast.success(t('common:saved')); await queryClient.invalidateQueries({ queryKey: qk.organizations(user!.id) }) },
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  return (
    <Card>
      <CardContent className="pt-5">
        <form onSubmit={form.handleSubmit((v) => save.mutate(v))} className="grid gap-4 sm:grid-cols-2">
          <fieldset disabled={!canEdit} className="contents">
            <FormField label={t('app:org.fields.name')} htmlFor="org_name" required><Input {...form.register('name', { required: true })} /></FormField>
            <FormField label={t('app:org.fields.legal_name')} htmlFor="org_legal"><Input {...form.register('legal_name')} /></FormField>
            <FormField label={t('app:org.fields.industry')} htmlFor="org_industry">
              <NativeSelect {...form.register('industry')}>{INDUSTRIES.map((i) => <option key={i} value={i}>{t(`app:industries.${i}`)}</option>)}</NativeSelect>
            </FormField>
            <FormField label={t('app:org.fields.city')} htmlFor="org_city"><Input {...form.register('city')} /></FormField>
            <FormField label={t('app:org.fields.address')} htmlFor="org_address" className="sm:col-span-2"><Input {...form.register('address')} /></FormField>
            <FormField label={t('app:org.fields.phone')} htmlFor="org_phone"><Input dir="ltr" {...form.register('phone')} /></FormField>
            <FormField label={t('app:org.fields.email')} htmlFor="org_email"><Input dir="ltr" type="email" {...form.register('email')} /></FormField>
            <FormField label={t('app:org.fields.tax_id')} htmlFor="org_tax"><Input dir="ltr" {...form.register('tax_id')} /></FormField>
            <FormField label={t('app:org.fields.registration_number')} htmlFor="org_reg"><Input dir="ltr" {...form.register('registration_number')} /></FormField>
          </fieldset>
          <div className="grid gap-2 text-sm sm:col-span-2 sm:grid-cols-3">
            <p><span className="text-muted-foreground">{t('app:org.fields.base_currency')}:</span> <strong>{organization.base_currency}</strong></p>
            <p><span className="text-muted-foreground">{t('app:org.fields.accounting_basis')}:</span> <strong>{t(`app:org.basis.${organization.accounting_basis}`)}</strong></p>
            <p><span className="text-muted-foreground">{t('app:org.fields.country')}:</span> <strong>{t(`app:countries.${organization.country_code}`, { defaultValue: organization.country_code })}</strong></p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <Button type="submit" loading={save.isPending}>{t('common:save')}</Button>
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm hover:bg-muted">
                <ImagePlus className="size-4" /> {logo.isPending ? t('common:loading') : t('app:org.upload_logo')}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && logo.mutate(e.target.files[0])} />
              </label>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------- members
function MembersTab() {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const { organization, can } = useWorkspace()
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const roleLabel = useRoleLabel()
  const canManage = can('org.members.manage')
  const members = useQuery({ queryKey: orgKeys.members(organization.id), queryFn: () => fetchMembers(organization.id) })
  const roles = useQuery({ queryKey: orgKeys.roles(organization.id), queryFn: () => fetchRoles(organization.id) })
  const invitations = useQuery({ queryKey: orgKeys.invitations(organization.id), queryFn: () => fetchInvitations(organization.id), enabled: canManage })
  const branches = useBranches(organization.id)
  const [invite, setInvite] = useState({ phone: '', role_id: '', branch_id: '' })
  const [country, setCountry] = useState<CountryCode>(DEFAULT_COUNTRY)
  const [link, setLink] = useState<string | null>(null)
  const [editing, setEditing] = useState<Member | null>(null)
  const [selected, setSelected] = useState<string[]>([])

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['org', organization.id] })
  const onError = (e: unknown) => toast.error(errorMessage(e, t))
  const send = useMutation({
    mutationFn: () => inviteMemberByPhone(organization.id, toE164(invite.phone, country)!, invite.role_id || roles.data![0]!.id, invite.branch_id || null),
    onSuccess: async (r) => { setLink(`${env.appUrl}/invite/${r.token}`); setInvite({ phone: '', role_id: '', branch_id: '' }); await refresh() },
    onError,
  })
  const revoke = useMutation({ mutationFn: revokeInvitation, onSuccess: refresh, onError })
  const status = useMutation({ mutationFn: (p: { id: string; s: 'active' | 'suspended' }) => setMemberStatus(p.id, p.s), onSuccess: refresh, onError })
  const assign = useMutation({
    mutationFn: () => setMemberRoles(editing!.member_id, selected.map((role_id) => ({ role_id }))),
    onSuccess: async () => { toast.success(t('common:saved')); setEditing(null); await refresh() },
    onError,
  })

  if (members.isLoading) return <Spinner label={t('common:loading')} />
  if (members.error) return <ErrorState title={t('common:error_title')} message={errorMessage(members.error, t)} />

  return (
    <div className="space-y-4">
      {canManage && (
        <Card>
          <CardHeader><CardTitle>{t('app:members.invite_title')}</CardTitle><CardDescription>{t('app:members.invite_hint')}</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid items-end gap-2 sm:grid-cols-[1fr_200px_180px_auto]">
              <FormField label={t('auth:fields.phone')} htmlFor="invite_phone"><PhoneInput id="invite_phone" country={country} onCountryChange={setCountry} value={invite.phone} onChange={(e) => setInvite({ ...invite, phone: e.target.value })} /></FormField>
              <FormField label={t('app:members.role')} htmlFor="invite_role">
                <NativeSelect value={invite.role_id} onChange={(e) => setInvite({ ...invite, role_id: e.target.value })}>
                  {roles.data?.map((r) => <option key={r.id} value={r.id}>{roleLabel(r)}</option>)}
                </NativeSelect>
              </FormField>
              <FormField label={t('accounting:fields.branch')} htmlFor="invite_branch">
                <NativeSelect value={invite.branch_id} onChange={(e) => setInvite({ ...invite, branch_id: e.target.value })}>
                  <option value="">{t('app:topbar.all_branches')}</option>
                  {branches.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </NativeSelect>
              </FormField>
              <Button disabled={!toE164(invite.phone, country) || !roles.data?.length} loading={send.isPending} onClick={() => send.mutate()}><MailPlus /> {t('app:members.invite')}</Button>
            </div>
            {link && (
              <Alert variant="success" title={t('app:members.link_title')}>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <code className="flex-1 break-all rounded bg-muted px-2 py-1 text-xs" dir="ltr">{link}</code>
                  <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(link); toast.success(t('common:copied')) }}><Copy /> {t('common:copy')}</Button>
                </div>
                <p className="mt-1 text-xs">{t('app:members.link_note')}</p>
              </Alert>
            )}
          </CardContent>
        </Card>
      )}

      <div className="overflow-hidden rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t('app:members.member')}</TableHead>
              <TableHead>{t('app:members.roles')}</TableHead>
              <TableHead className="hidden sm:table-cell">{t('accounting:fields.status')}</TableHead>
              <TableHead className="w-24"><span className="sr-only">{t('common:actions')}</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.data?.map((m) => (
              <TableRow key={m.member_id}>
                <TableCell>
                  <p className="font-medium">{m.full_name || formatPhone(m.phone) || m.email}</p>
                  <p className="text-xs text-muted-foreground" dir="ltr">{formatPhone(m.phone) || m.email}</p>
                </TableCell>
                <TableCell>
                  <span className="flex flex-wrap gap-1">
                    {m.is_owner && <Badge variant="success">{t('app:members.owner')}</Badge>}
                    {m.roles.map((r) => (
                      <Badge key={`${r.role_id}-${r.branch_id}`} variant="outline">
                        {roleLabel({ ...r, is_system: true })}{r.branch_id ? ` · ${branches.data?.find((b) => b.id === r.branch_id)?.name ?? ''}` : ''}
                      </Badge>
                    ))}
                  </span>
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <Badge variant={m.status === 'active' ? 'success' : 'destructive'}>{t(`app:members.status.${m.status}`)}</Badge>
                </TableCell>
                <TableCell>
                  {canManage && m.user_id !== user?.id && !m.is_owner && (
                    <span className="flex gap-1">
                      <Button variant="ghost" size="icon-sm" aria-label={t('app:members.edit_roles')} onClick={() => { setEditing(m); setSelected(m.roles.map((r) => r.role_id)) }}><Pencil /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={m.status === 'active' ? t('app:members.suspend') : t('app:members.reactivate')}
                        onClick={() => status.mutate({ id: m.member_id, s: m.status === 'active' ? 'suspended' : 'active' })}>
                        {m.status === 'active' ? <UserX /> : <UserCheck />}
                      </Button>
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {canManage && (invitations.data?.filter((i) => i.status === 'pending').length ?? 0) > 0 && (
        <Card>
          <CardHeader><CardTitle>{t('app:members.pending')}</CardTitle></CardHeader>
          <CardContent className="divide-y">
            {invitations.data?.filter((i) => i.status === 'pending').map((i) => (
              <div key={i.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span dir="ltr">{formatPhone(i.phone) || i.email}</span>
                <span className="text-xs text-muted-foreground">{t('app:members.expires', { date: formatDate(i.expires_at, lang) })}</span>
                <Button variant="ghost" size="sm" onClick={() => revoke.mutate(i.id)}><Trash2 /> {t('app:members.revoke')}</Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent closeLabel={t('common:close')}>
          <DialogHeader><DialogTitle>{t('app:members.edit_roles')} — {editing?.full_name || formatPhone(editing?.phone) || editing?.email}</DialogTitle></DialogHeader>
          <div className="grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
            {roles.data?.map((r) => (
              <label key={r.id} className="flex items-center gap-2 rounded-md border p-2 text-sm">
                <Checkbox checked={selected.includes(r.id)} onCheckedChange={(c) => setSelected((s) => (c ? [...s, r.id] : s.filter((x) => x !== r.id)))} />
                {roleLabel(r)}
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>{t('common:cancel')}</Button>
            <Button loading={assign.isPending} onClick={() => assign.mutate()}>{t('common:save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ---------------------------------------------------------------- roles
function RolesTab() {
  const { t } = useTranslation()
  const { organization, can } = useWorkspace()
  const queryClient = useQueryClient()
  const roleLabel = useRoleLabel()
  const canManage = can('org.roles.manage')
  const roles = useQuery({ queryKey: orgKeys.roles(organization.id), queryFn: () => fetchRoles(organization.id) })
  const rolePerms = useQuery({ queryKey: orgKeys.rolePerms(organization.id), queryFn: () => fetchRolePermissions(organization.id) })
  const catalog = useQuery({ queryKey: ['permissions'], queryFn: fetchPermissionCatalog, staleTime: Infinity })
  const [editing, setEditing] = useState<{ id?: string; key: string; name: string; description: string; permissions: string[] } | null>(null)
  const [deleting, setDeleting] = useState<Role | null>(null)

  const byModule = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const p of catalog.data ?? []) m.set(p.module, [...(m.get(p.module) ?? []), p.code])
    return [...m.entries()]
  }, [catalog.data])
  const permsOf = (roleId: string) => (rolePerms.data ?? []).filter((rp) => rp.role_id === roleId).map((rp) => rp.permission_code)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['org', organization.id] })
  const save = useMutation({
    mutationFn: () => saveRole(organization.id, editing!),
    onSuccess: async () => { toast.success(t('common:saved')); setEditing(null); await refresh() },
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  const remove = useMutation({
    mutationFn: (id: string) => deleteRole(id),
    onSuccess: async () => { setDeleting(null); await refresh() },
    onError: (e) => toast.error(errorMessage(e, t)),
  })

  if (roles.isLoading || rolePerms.isLoading) return <Spinner label={t('common:loading')} />
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{t('app:roles_page.hint')}</p>
        {canManage && <Button onClick={() => setEditing({ key: '', name: '', description: '', permissions: [] })}><Plus /> {t('app:roles_page.new')}</Button>}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {roles.data?.map((r) => (
          <Card key={r.id}>
            <CardHeader className="flex-row items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">{roleLabel(r)} {r.is_system && <ShieldCheck className="size-4 text-muted-foreground" />}</CardTitle>
                <CardDescription>{t('app:roles_page.count', { count: permsOf(r.id).length })}</CardDescription>
              </div>
              {canManage && (
                <span className="flex gap-1">
                  <Button variant="ghost" size="icon-sm" aria-label={t('common:edit')}
                    onClick={() => setEditing({ id: r.id, key: r.key, name: roleLabel(r), description: r.description ?? '', permissions: permsOf(r.id) })}><Pencil /></Button>
                  {!r.is_system && <Button variant="ghost" size="icon-sm" aria-label={t('common:delete')} onClick={() => setDeleting(r)}><Trash2 /></Button>}
                </span>
              )}
            </CardHeader>
          </Card>
        ))}
      </div>

      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-3xl" closeLabel={t('common:close')}>
          <DialogHeader><DialogTitle>{editing?.id ? t('app:roles_page.edit') : t('app:roles_page.new')}</DialogTitle></DialogHeader>
          {editing && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label={t('accounting:fields.name')} htmlFor="role_name">
                  <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value, key: editing.id ? editing.key : e.target.value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 50) || 'custom_role' })} />
                </FormField>
                <FormField label={t('accounting:fields.description')} htmlFor="role_desc"><Textarea rows={1} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></FormField>
              </div>
              <div className="max-h-[50dvh] space-y-3 overflow-y-auto rounded-md border p-3">
                {byModule.map(([module, codes]) => (
                  <div key={module}>
                    <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">{t(`app:permission_modules.${module}`)}</p>
                    <div className="grid gap-1 sm:grid-cols-2">
                      {codes.map((code) => (
                        <label key={code} className="flex items-center gap-2 text-sm">
                          <Checkbox checked={editing.permissions.includes(code)}
                            onCheckedChange={(c) => setEditing({ ...editing, permissions: c ? [...editing.permissions, code] : editing.permissions.filter((p) => p !== code) })} />
                          {t(`app:permissions.${code.replace(/\./g, '_')}`)}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>{t('common:cancel')}</Button>
            <Button disabled={!editing?.name.trim()} loading={save.isPending} onClick={() => save.mutate()}>{t('common:save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)} title={t('app:roles_page.delete_confirm', { name: deleting?.name })}
        confirmLabel={t('common:delete')} cancelLabel={t('common:cancel')} destructive loading={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting.id)} />
    </div>
  )
}

// ---------------------------------------------------------------- branches
function BranchesTab() {
  const { t } = useTranslation()
  const { organization, can } = useWorkspace()
  const branches = useBranches(organization.id)
  const queryClient = useQueryClient()
  const canManage = can('org.branches.manage')
  const [editing, setEditing] = useState<Partial<Branch> | null>(null)
  const save = useMutation({
    mutationFn: () => saveBranch(organization.id, editing as Branch),
    onSuccess: async () => { toast.success(t('common:saved')); setEditing(null); await queryClient.invalidateQueries({ queryKey: qk.branches(organization.id) }) },
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  return (
    <div className="space-y-3">
      {canManage && <div className="flex justify-end"><Button onClick={() => setEditing({ code: '', name: '', is_active: true })}><Plus /> {t('app:branches.new')}</Button></div>}
      <div className="overflow-hidden rounded-lg border bg-card">
        <Table>
          <TableHeader><TableRow className="hover:bg-transparent">
            <TableHead>{t('accounting:fields.code')}</TableHead><TableHead>{t('accounting:fields.name')}</TableHead>
            <TableHead className="hidden sm:table-cell">{t('app:org.fields.city')}</TableHead><TableHead>{t('accounting:fields.status')}</TableHead><TableHead className="w-12" />
          </TableRow></TableHeader>
          <TableBody>
            {branches.data?.map((b) => (
              <TableRow key={b.id}>
                <TableCell className="font-mono text-xs" dir="ltr">{b.code}</TableCell>
                <TableCell>{b.name} {b.is_headquarters && <Badge variant="info">{t('app:branches.hq')}</Badge>}</TableCell>
                <TableCell className="hidden sm:table-cell">{b.city}</TableCell>
                <TableCell><Badge variant={b.is_active ? 'success' : 'muted'}>{b.is_active ? t('app:branches.active') : t('app:branches.inactive')}</Badge></TableCell>
                <TableCell>{canManage && <Button variant="ghost" size="icon-sm" aria-label={t('common:edit')} onClick={() => setEditing(b)}><Pencil /></Button>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent closeLabel={t('common:close')}>
          <DialogHeader><DialogTitle>{editing?.id ? t('app:branches.edit') : t('app:branches.new')}</DialogTitle></DialogHeader>
          {editing && (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t('accounting:fields.code')} htmlFor="b_code"><Input dir="ltr" value={editing.code ?? ''} onChange={(e) => setEditing({ ...editing, code: e.target.value })} /></FormField>
              <FormField label={t('accounting:fields.name')} htmlFor="b_name"><Input value={editing.name ?? ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></FormField>
              <FormField label={t('app:org.fields.city')} htmlFor="b_city"><Input value={editing.city ?? ''} onChange={(e) => setEditing({ ...editing, city: e.target.value })} /></FormField>
              <FormField label={t('app:org.fields.phone')} htmlFor="b_phone"><Input dir="ltr" value={editing.phone ?? ''} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></FormField>
              <FormField label={t('app:org.fields.address')} htmlFor="b_address" className="sm:col-span-2"><Input value={editing.address ?? ''} onChange={(e) => setEditing({ ...editing, address: e.target.value })} /></FormField>
              {!editing.is_headquarters && (
                <label className="flex items-center gap-2 text-sm"><Switch checked={editing.is_active ?? true} onCheckedChange={(v) => setEditing({ ...editing, is_active: v })} /> {t('app:branches.active')}</label>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>{t('common:cancel')}</Button>
            <Button disabled={!editing?.code || !editing?.name} loading={save.isPending} onClick={() => save.mutate()}>{t('common:save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ---------------------------------------------------------------- modules
function ModulesTab() {
  const { t } = useTranslation()
  const { organization, can } = useWorkspace()
  const modules = useModules(organization.id)
  const queryClient = useQueryClient()
  const toggle = useMutation({
    mutationFn: (p: { m: ModuleCode; on: boolean }) => setModuleEnabled(organization.id, p.m, p.on),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qk.modules(organization.id) }),
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  return (
    <div className="space-y-3">
      <Alert variant="info">{t('app:modules_page.hint')}</Alert>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {(['accounting', ...SELECTABLE_MODULES] as ModuleCode[]).map((m) => (
          <label key={m} className="flex items-center justify-between gap-2 rounded-md border bg-card p-3 text-sm">
            {t(`app:modules.${m}`)}
            <Switch disabled={m === 'accounting' || !can('org.modules.manage')} checked={m === 'accounting' || modules.isEnabled(m)} onCheckedChange={(on) => toggle.mutate({ m, on })} />
          </label>
        ))}
      </div>
    </div>
  )
}

export function OrganizationPage() {
  const { t } = useTranslation()
  const { organization } = useWorkspace()
  return (
    <div>
      <PageHeader title={t('app:org.title')} description={organization.name} />
      <Tabs defaultValue="general">
        <TabsList className="mb-4 flex-wrap">
          {(['general', 'members', 'roles', 'branches', 'modules'] as const).map((k) => <TabsTrigger key={k} value={k}>{t(`app:org.tabs.${k}`)}</TabsTrigger>)}
        </TabsList>
        <TabsContent value="general"><GeneralTab /></TabsContent>
        <TabsContent value="members"><MembersTab /></TabsContent>
        <TabsContent value="roles"><RolesTab /></TabsContent>
        <TabsContent value="branches"><BranchesTab /></TabsContent>
        <TabsContent value="modules"><ModulesTab /></TabsContent>
      </Tabs>
    </div>
  )
}
