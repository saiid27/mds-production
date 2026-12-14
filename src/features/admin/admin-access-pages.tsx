import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { fetchAdmins, fetchRoles, addAdmin, updateAdmin, removeAdmin, saveRole, deleteRole, fetchSettings, updateSettings, permissionKey, PLATFORM_PERMISSIONS, type RoleRow } from '@/services/admin'
import { errorMessage } from '@/lib/errors'
import { useAdmin } from './admin-context'
import { AdminForbidden } from './admin-layout'
import { ReasonDialog } from './admin-ui'

export function AdminsPage() {
  const { t } = useTranslation()
  const { can } = useAdmin()
  const allowed = can('platform.admins.manage')
  const client = useQueryClient()
  const [identifier, setIdentifier] = useState('')
  const [role, setRole] = useState('')
  const [action, setAction] = useState<null | (() => Promise<unknown>)>(null)
  const admins = useQuery({ queryKey: ['admin', 'admins'], queryFn: fetchAdmins, enabled: allowed })
  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: fetchRoles, enabled: allowed && can('platform.roles.manage') })
  const mutate = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onSuccess: async () => { setAction(null); setIdentifier(''); await client.invalidateQueries({ queryKey: ['admin'] }) }, onError: e => toast.error(errorMessage(e, t)) })
  if (!allowed) return <AdminForbidden />
  const options = roles.data ?? [{ key: 'super_admin', name: t('admin:roles.super_admin') }, { key: 'payment_admin', name: t('admin:roles.payment_admin') }, { key: 'merchant_admin', name: t('admin:roles.merchant_admin') }, { key: 'support_admin', name: t('admin:roles.support_admin') }]
  return <div className="space-y-4"><PageHeader title={t('admin:access.admins')} />
    <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (identifier.trim() && role) setAction(() => () => addAdmin(identifier.trim(), role)) }}><Input aria-label={t('admin:access.identifier')} placeholder={t('admin:access.identifier')} value={identifier} onChange={e => setIdentifier(e.target.value)} required /><NativeSelect aria-label={t('admin:access.role')} value={role} onChange={e => setRole(e.target.value)} required><option value="">{t('admin:access.role')}</option>{options.map(r => <option key={r.key} value={r.key}>{r.name}</option>)}</NativeSelect><Button type="submit">{t('admin:access.add')}</Button></form>
    {admins.isLoading && <Spinner />}{admins.error && <ErrorState title={t('common:error_title')} message={errorMessage(admins.error, t)} />}
    {admins.data?.map(a => <article key={a.user_id} className="space-y-2 rounded border p-3"><p>{a.full_name ?? a.phone ?? a.email} · {a.role_name} · {a.status}</p><div className="flex flex-wrap gap-2"><NativeSelect aria-label={t('admin:access.role')} value={a.role_key} onChange={e => { const key = e.target.value; setAction(() => () => updateAdmin(a.user_id, key, a.status)) }}>{options.map(r => <option key={r.key} value={r.key}>{r.name}</option>)}</NativeSelect><Button variant="outline" onClick={() => setAction(() => () => updateAdmin(a.user_id, a.role_key, a.status === 'active' ? 'suspended' : 'active'))}>{t(a.status === 'active' ? 'admin:access.suspend' : 'admin:access.restore')}</Button><Button variant="destructive" onClick={() => setAction(() => () => removeAdmin(a.user_id))}>{t('admin:access.remove')}</Button></div></article>)}
    <ReasonDialog open={Boolean(action)} onOpenChange={open => { if (!open) setAction(null) }} title={t('admin:access.confirm')} confirmLabel={t('common:save')} requireReason={false} loading={mutate.isPending} onConfirm={() => { if (action) mutate.mutate(action) }} />
  </div>
}

export function AdminRolesPage() {
  const { t } = useTranslation()
  const { can } = useAdmin()
  const allowed = can('platform.roles.manage')
  const client = useQueryClient()
  const [draft, setDraft] = useState<Pick<RoleRow, 'id' | 'key' | 'name' | 'description' | 'permissions'> | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: fetchRoles, enabled: allowed })
  const change = useMutation({ mutationFn: async () => { if (removing) return deleteRole(removing); if (draft) return saveRole({ ...draft, id: draft.id || null }) }, onSuccess: async () => { setDraft(null); setRemoving(null); await client.invalidateQueries({ queryKey: ['admin'] }) }, onError: e => toast.error(errorMessage(e, t)) })
  if (!allowed) return <AdminForbidden />
  return <div className="space-y-4"><PageHeader title={t('admin:access.roles')} actions={<Button onClick={() => setDraft({ id: '', key: '', name: '', description: '', permissions: [] })}>{t('admin:access.add')}</Button>} />
    {roles.isLoading && <Spinner />}{roles.error && <ErrorState title={t('common:error_title')} message={errorMessage(roles.error, t)} />}
    {roles.data?.map(r => <div key={r.id} className="flex justify-between gap-2 rounded border p-3"><span>{r.name} ({r.admin_count})</span><div className="flex gap-2"><Button variant="outline" onClick={() => setDraft(r)}>{t('admin:catalog.edit')}</Button>{!r.is_system && <Button variant="destructive" disabled={r.admin_count > 0} onClick={() => { setDraft(null); setRemoving(r.id) }}>{t('admin:access.remove')}</Button>}</div></div>)}
    {draft && <form className="space-y-3 rounded border p-4" onSubmit={e => { e.preventDefault(); change.mutate() }}>
      <label>{t('admin:access.key')}<Input required value={draft.key} disabled={Boolean(draft.id)} onChange={e => setDraft({ ...draft, key: e.target.value })} /></label><label>{t('admin:catalog.name')}<Input required value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label><label>{t('admin:catalog.description')}<Textarea value={draft.description ?? ''} onChange={e => setDraft({ ...draft, description: e.target.value })} /></label>
      <fieldset className="grid gap-2 sm:grid-cols-2"><legend>{t('admin:access.permissions')}</legend>{PLATFORM_PERMISSIONS.map(p => <label key={p} className="flex gap-2"><input type="checkbox" checked={draft.permissions.includes(p)} onChange={e => setDraft({ ...draft, permissions: e.target.checked ? [...draft.permissions, p] : draft.permissions.filter(v => v !== p) })} />{t(permissionKey(p))}</label>)}</fieldset>
      <Button type="submit" loading={change.isPending}>{t('common:save')}</Button><Button type="button" variant="outline" onClick={() => setDraft(null)}>{t('common:cancel')}</Button>
    </form>}
    <ReasonDialog open={Boolean(removing)} onOpenChange={o => { if (!o) setRemoving(null) }} title={t('admin:access.confirm')} confirmLabel={t('admin:access.remove')} requireReason={false} destructive loading={change.isPending} onConfirm={() => change.mutate()} />
  </div>
}

const SETTING_KEYS = ['support_phone', 'support_whatsapp', 'support_email', 'support_hours', 'receipt_issuer_name', 'receipt_issuer_details'] as const
function SettingsForm({ initial }: { initial: Record<string, unknown> }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [draft, setDraft] = useState(initial)
  const mutation = useMutation({ mutationFn: () => updateSettings(draft), onSuccess: async () => { await client.invalidateQueries({ queryKey: ['admin', 'settings'] }); toast.success(t('admin:catalog.saved')) }, onError: e => toast.error(errorMessage(e, t)) })
  return <form className="space-y-3" onSubmit={e => { e.preventDefault(); mutation.mutate() }}>{SETTING_KEYS.map(key => <label key={key} className="block">{t(`admin:settings.${key}`)}<Input maxLength={500} value={String(draft[key] ?? '')} onChange={e => setDraft({ ...draft, [key]: e.target.value })} /></label>)}<label className="flex gap-2"><input type="checkbox" checked={draft.trial_enabled === true} onChange={e => setDraft({ ...draft, trial_enabled: e.target.checked })} />{t('admin:settings.trial_enabled')}</label><Button type="submit" loading={mutation.isPending}>{t('common:save')}</Button></form>
}
export function PlatformSettingsPage() {
  const { t } = useTranslation()
  const { can } = useAdmin()
  const allowed = can('platform.settings.manage')
  const settings = useQuery({ queryKey: ['admin', 'settings'], queryFn: fetchSettings, enabled: allowed })
  if (!allowed) return <AdminForbidden />
  return <div className="space-y-4"><PageHeader title={t('admin:settings.title')} />{settings.isLoading && <Spinner />}{settings.error && <ErrorState title={t('common:error_title')} message={errorMessage(settings.error, t)} />}{settings.data && <SettingsForm initial={settings.data} />}</div>
}
