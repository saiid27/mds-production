import { requireSupabase } from '@/lib/supabase'
import type {
  Branch, Invitation, Member, ModuleCode, Organization, OrganizationSettings, Permission, Profile, Role, RolePermission,
} from '@/types/domain'

const db = () => requireSupabase()

export async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await db().from('profiles').select('id, full_name, phone, preferred_language, last_organization_id').eq('id', userId).maybeSingle()
  if (error) throw error
  return data as Profile | null
}

export async function updateProfile(userId: string, patch: Partial<Pick<Profile, 'full_name' | 'preferred_language' | 'last_organization_id'>>) {
  const { error } = await db().from('profiles').update(patch).eq('id', userId)
  if (error) throw error
}

export async function fetchMyOrganizations(): Promise<Organization[]> {
  // RLS returns only organisations where the caller is an active member.
  const { data, error } = await db().from('organizations').select('*').order('name')
  if (error) throw error
  return (data ?? []) as Organization[]
}

export async function fetchOrganizationSettings(orgId: string): Promise<OrganizationSettings | null> {
  const { data, error } = await db().from('organization_settings').select('*').eq('organization_id', orgId).maybeSingle()
  if (error) throw error
  return data as OrganizationSettings | null
}

export interface CreateOrganizationInput {
  name: string
  legal_name?: string
  industry: string
  country_code: string
  city?: string
  address?: string
  phone?: string
  email?: string
  tax_id?: string
  registration_number?: string
  base_currency: string
  fiscal_year_start_month: number
  accounting_basis: 'accrual' | 'cash'
  default_language: string
  coa_template: string
  invoice_number_prefix?: string
  require_journal_approval?: boolean
  branch_name?: string
  modules: string[]
}

export async function createOrganization(input: CreateOrganizationInput): Promise<string> {
  const { data, error } = await db().rpc('create_organization', { p: input })
  if (error) throw error
  return data as string
}

export async function updateOrganization(orgId: string, patch: Partial<Organization>) {
  const allowed: (keyof Organization)[] = ['name', 'legal_name', 'industry', 'city', 'address', 'phone', 'email', 'tax_id', 'registration_number', 'logo_path', 'default_language']
  const required: (keyof Organization)[] = ['name', 'industry', 'default_language']
  // Blank optional fields are stored as NULL (CHECK constraints validate non-empty values).
  const clean = Object.fromEntries(
    Object.entries(patch)
      .filter(([k]) => allowed.includes(k as keyof Organization))
      .map(([k, v]) => {
        const value = typeof v === 'string' ? v.trim() : v
        return [k, value === '' && !required.includes(k as keyof Organization) ? null : value]
      }),
  )
  const { error } = await db().from('organizations').update(clean).eq('id', orgId)
  if (error) throw error
}

const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp']
export const MAX_LOGO_BYTES = 2 * 1024 * 1024

export async function uploadOrganizationLogo(orgId: string, file: File): Promise<string> {
  if (!LOGO_TYPES.includes(file.type)) throw new Error('invalid_file_type')
  if (file.size > MAX_LOGO_BYTES) throw new Error('file_too_large')
  const ext = file.type.split('/')[1]
  const path = `${orgId}/branding/logo-${Date.now()}.${ext}`
  const { error } = await db().storage.from('organization-files').upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw error
  await updateOrganization(orgId, { logo_path: path })
  return path
}

export async function signedFileUrl(path: string, seconds = 300): Promise<string | null> {
  const { data, error } = await db().storage.from('organization-files').createSignedUrl(path, seconds)
  if (error) return null
  return data.signedUrl
}

export async function fetchMyPermissions(orgId: string): Promise<string[]> {
  const { data, error } = await db().rpc('my_permissions', { p_org: orgId })
  if (error) throw error
  return (data ?? []) as string[]
}

export async function fetchModules(orgId: string): Promise<Record<string, boolean>> {
  const { data, error } = await db().from('organization_modules').select('module_code, is_enabled').eq('organization_id', orgId)
  if (error) throw error
  return Object.fromEntries((data ?? []).map((m) => [m.module_code as string, m.is_enabled as boolean]))
}

export async function setModuleEnabled(orgId: string, module: ModuleCode, enabled: boolean) {
  const { error } = await db().rpc('set_module_enabled', { p_org: orgId, p_module: module, p_enabled: enabled })
  if (error) throw error
}

export async function fetchBranches(orgId: string): Promise<Branch[]> {
  const { data, error } = await db().from('branches').select('*').eq('organization_id', orgId).order('is_headquarters', { ascending: false }).order('name')
  if (error) throw error
  return (data ?? []) as Branch[]
}

export async function saveBranch(orgId: string, branch: Partial<Branch> & { code: string; name: string }) {
  const payload = {
    code: branch.code,
    name: branch.name,
    city: branch.city || null,
    address: branch.address || null,
    phone: branch.phone || null,
    is_active: branch.is_active ?? true,
  }
  // organization_id is immutable server-side: only sent on insert.
  const q = branch.id
    ? db().from('branches').update(payload).eq('id', branch.id).eq('organization_id', orgId)
    : db().from('branches').insert({ ...payload, organization_id: orgId })
  const { error } = await q
  if (error) throw error
}

export async function fetchRoles(orgId: string): Promise<Role[]> {
  const { data, error } = await db().from('roles').select('*').eq('organization_id', orgId).order('is_system', { ascending: false }).order('name')
  if (error) throw error
  return (data ?? []) as Role[]
}

export async function fetchRolePermissions(orgId: string): Promise<RolePermission[]> {
  const { data, error } = await db().from('role_permissions').select('role_id, permission_code').eq('organization_id', orgId)
  if (error) throw error
  return (data ?? []) as RolePermission[]
}

export async function fetchPermissionCatalog(): Promise<Permission[]> {
  const { data, error } = await db().from('permissions').select('*').order('sort_order')
  if (error) throw error
  return (data ?? []) as Permission[]
}

export async function saveRole(orgId: string, input: { id?: string; key: string; name: string; description?: string; permissions: string[] }) {
  const { data, error } = await db().rpc('save_role', {
    p_org: orgId,
    p_role_id: input.id ?? null,
    p_key: input.key,
    p_name: input.name,
    p_description: input.description ?? null,
    p_permissions: input.permissions,
  })
  if (error) throw error
  return data as string
}

export async function deleteRole(roleId: string) {
  const { error } = await db().rpc('delete_role', { p_role_id: roleId })
  if (error) throw error
}

export async function fetchMembers(orgId: string): Promise<Member[]> {
  const { data, error } = await db().rpc('list_members', { p_org: orgId })
  if (error) throw error
  return (data ?? []) as Member[]
}

export async function setMemberRoles(memberId: string, roles: { role_id: string; branch_id?: string | null }[]) {
  const { error } = await db().rpc('set_member_roles', { p_member_id: memberId, p_roles: roles })
  if (error) throw error
}

export async function setMemberStatus(memberId: string, status: 'active' | 'suspended') {
  const { error } = await db().rpc('set_member_status', { p_member_id: memberId, p_status: status })
  if (error) throw error
}

export async function fetchInvitations(orgId: string): Promise<Invitation[]> {
  const { data, error } = await db()
    .from('invitations')
    .select('id, organization_id, email, phone, role_id, branch_id, status, expires_at, created_at')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as Invitation[]
}

export async function inviteMember(orgId: string, email: string, roleId: string, branchId?: string | null) {
  const { data, error } = await db().rpc('invite_member', { p_org: orgId, p_email: email, p_role_id: roleId, p_branch_id: branchId ?? null })
  if (error) throw error
  return data as { invitation_id: string; token: string }
}

export async function revokeInvitation(id: string) {
  const { error } = await db().rpc('revoke_invitation', { p_invitation_id: id })
  if (error) throw error
}

export async function getInvitation(token: string) {
  const { data, error } = await db().rpc('get_invitation', { p_token: token })
  if (error) throw error
  return data as { organization_name: string; role_key: string; role_name: string; email: string; expires_at: string }
}

export async function acceptInvitation(token: string): Promise<string> {
  const { data, error } = await db().rpc('accept_invitation', { p_token: token })
  if (error) throw error
  return data as string
}

export async function inviteMemberByPhone(orgId: string, phone: string, roleId: string, branchId?: string | null) {
  const { data, error } = await db().rpc('invite_member_by_phone', { p_org: orgId, p_phone: phone, p_role_id: roleId, p_branch_id: branchId ?? null })
  if (error) throw error
  return data as { invitation_id: string; token: string }
}
