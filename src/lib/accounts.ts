import type { Account, Language } from '@/types/domain'

type Named = Pick<Account, 'name' | 'name_translations'> | { name: string; name_translations?: Partial<Record<Language, string>> | null }

/** Template accounts carry translations; user-renamed accounts use their own name. */
export function accountName(account: Named | null | undefined, lang: string): string {
  if (!account) return ''
  const tr = account.name_translations?.[lang as Language]
  return tr || account.name
}

export function accountLabel(account: (Named & { code: string | null }) | null | undefined, lang: string): string {
  if (!account) return ''
  return account.code ? `${account.code} · ${accountName(account, lang)}` : accountName(account, lang)
}

/** Builds a depth map for indenting hierarchical charts of accounts. */
export function accountDepths(accounts: Pick<Account, 'id' | 'parent_id'>[]): Map<string, number> {
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const depth = new Map<string, number>()
  const resolve = (id: string, guard = 0): number => {
    if (depth.has(id)) return depth.get(id)!
    const a = byId.get(id)
    const d = a?.parent_id && guard < 20 ? resolve(a.parent_id, guard + 1) + 1 : 0
    depth.set(id, d)
    return d
  }
  accounts.forEach((a) => resolve(a.id))
  return depth
}
