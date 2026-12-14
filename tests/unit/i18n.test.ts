import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { NAMESPACES, resources } from '@/i18n/resources'
import { NAVIGATION, ACCOUNTING_TABS } from '@/app/navigation'
import { ACCOUNT_SUBTYPES } from '@/types/domain'
import { COA_TEMPLATES, BASE_CURRENCIES, INDUSTRIES, SELECTABLE_MODULES } from '@/features/onboarding/industry-presets'

type Tree = Record<string, unknown>
const ROOT = process.cwd()
const LANGS = ['en', 'fr', 'ar'] as const
const PLURAL = /_(zero|one|two|few|many|other)$/

/** Flattens to "a.b.c" → leaf; arrays become "a.b[0].c" so structure is compared too. */
function flatten(node: unknown, prefix = '', out = new Map<string, unknown>()) {
  if (Array.isArray(node)) node.forEach((v, i) => flatten(v, `${prefix}[${i}]`, out))
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) flatten(v, prefix ? `${prefix}.${k}` : k, out)
  else out.set(prefix, node)
  return out
}

function lookup(tree: Tree, key: string): unknown {
  return key.split('.').reduce<unknown>((n, k) => (n && typeof n === 'object' ? (n as Tree)[k] : undefined), tree)
}

/** A key exists if it resolves to a string, an object/array (returnObjects), or plural forms. */
function hasKey(lang: (typeof LANGS)[number], ns: string, key: string) {
  const tree = (resources[lang] as Record<string, Tree>)[ns]
  if (!tree) return false
  if (lookup(tree, key) !== undefined) return true
  return lookup(tree, `${key}_one`) !== undefined && lookup(tree, `${key}_other`) !== undefined
}

const placeholders = (s: unknown) => (typeof s === 'string' ? [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort() : [])

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f)
    if (statSync(p).isDirectory()) return sourceFiles(p)
    return /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : []
  })
}

describe('locale parity', () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: fr and ar have exactly the English keys`, () => {
      const en = flatten((resources.en as Record<string, Tree>)[ns])
      for (const lang of ['fr', 'ar'] as const) {
        const other = flatten((resources[lang] as Record<string, Tree>)[ns])
        expect([...other.keys()].filter((k) => !en.has(k)), `${lang} extra`).toEqual([])
        expect([...en.keys()].filter((k) => !other.has(k)), `${lang} missing`).toEqual([])
      }
    })

    it(`${ns}: interpolation placeholders match and no value is empty`, () => {
      const en = flatten((resources.en as Record<string, Tree>)[ns])
      for (const lang of ['fr', 'ar'] as const) {
        const other = flatten((resources[lang] as Record<string, Tree>)[ns])
        for (const [k, v] of en) {
          if (PLURAL.test(k)) continue // plural forms may omit {{count}} (e.g. Arabic "one")
          expect(placeholders(other.get(k)), `${lang}:${ns}:${k}`).toEqual(placeholders(v))
        }
        for (const [k, v] of other) if (typeof v === 'string') expect(v.trim(), `${lang}:${ns}:${k}`).not.toBe('')
      }
    })
  }

  it('every plural key defines all six CLDR forms in every language', () => {
    for (const lang of LANGS)
      for (const ns of NAMESPACES) {
        const keys = [...flatten((resources[lang] as Record<string, Tree>)[ns]).keys()]
        const bases = new Set(keys.filter((k) => PLURAL.test(k)).map((k) => k.replace(PLURAL, '')))
        for (const b of bases)
          for (const s of ['zero', 'one', 'two', 'few', 'many', 'other']) expect(keys, `${lang}:${ns}:${b}`).toContain(`${b}_${s}`)
      }
  })
})

describe('translation keys used in source code', () => {
  const files = sourceFiles(path.join(ROOT, 'src'))
  const nsAlt = NAMESPACES.join('|')
  const staticKey = new RegExp(`['"\`](${nsAlt}):([a-z0-9_.]+[a-z0-9_])['"\`]`, 'g')

  it('every static "ns:key" string exists in all languages', () => {
    const missing: string[] = []
    for (const f of files) {
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(staticKey))
        for (const lang of LANGS) if (!hasKey(lang, m[1]!, m[2]!)) missing.push(`${lang}  ${m[1]}:${m[2]}  (${path.relative(ROOT, f)})`)
    }
    expect([...new Set(missing)]).toEqual([])
  })

  it('every dynamic key family is fully translated', () => {
    const expectKeys = (ns: string, keys: string[]) => {
      const missing = LANGS.flatMap((l) => keys.filter((k) => !hasKey(l, ns, k)).map((k) => `${l} ${ns}:${k}`))
      expect(missing).toEqual([])
    }
    const nav = NAVIGATION.flatMap((g) => g.items)
    expectKeys('app', NAVIGATION.map((g) => `nav.groups.${g.key}`))
    expectKeys('app', nav.map((i) => `nav.items.${i.key}`))
    expectKeys('accounting', ACCOUNTING_TABS.map((t) => `tabs.${t.key}`))
    expectKeys('accounting', Object.keys(ACCOUNT_SUBTYPES).map((t) => `types.${t}`))
    expectKeys('accounting', Object.values(ACCOUNT_SUBTYPES).flat().map((s) => `subtypes.${s}`))
    expectKeys('accounting', ['draft', 'pending_approval', 'approved', 'posted', 'reversed'].map((s) => `status.${s}`))
    expectKeys('accounting', ['manual', 'opening', 'adjustment', 'accrual', 'closing', 'reversal', 'system'].map((s) => `entry_types.${s}`))
    expectKeys('accounting', ['submit', 'approve', 'post', 'delete'].flatMap((a) => [`detail.${a}`, `detail.confirm_${a}_title`, `detail.confirm_${a}_text`]))
    expectKeys('accounting', ['submit', 'approve', 'post', 'delete', 'reject', 'reverse'].map((a) => `detail.done_${a}`))
    expectKeys('accounting', ['draft', 'submit', 'post'].map((m) => `editor.success_${m}`))
    expectKeys('app', INDUSTRIES.map((i) => `industries.${i}`))
    expectKeys('app', ['accounting', ...SELECTABLE_MODULES].map((m) => `modules.${m}`))
    expectKeys('app', COA_TEMPLATES.map((c) => `coa_templates.${c}`))
    expectKeys('app', BASE_CURRENCIES.map((c) => `currencies.${c}`))
    expectKeys('billing', ['trial','active','expired','none','suspended','archived'].map(s => `state.${s}`))
    expectKeys('billing', ['draft','pending','under_review','approved','rejected','cancelled'].map(s => `payment_status.${s}`))
    expectKeys('admin', ['overview','merchants','payments','plans','payment_methods','support','reports','audit','security','admins','roles','settings'].map(s => `nav.${s}`))
    expectKeys('printing', ['browser','usb','serial','bluetooth','network_bridge'].flatMap(s => [`connections.${s}`, `connection_hint.${s}`]))
    expectKeys('printing', ['browser','webusb','webserial','localbridge'].map(s => `strategies.${s}`))
    expectKeys('printing', ['receipt_no','invoice_no','date','cashier','customer','branch','item','qty','price','total','discount','tax','payment_method','received','change','balance','phone','tax_id'].map(s => `labels.${s}`))

    expectKeys('app', ['today', 'week', 'month', 'quarter', 'year', 'custom'].map((p) => `periods.${p}`))
  })
})

describe('database ↔ translation coverage', () => {
  const sql = readdirSync(path.join(ROOT, 'supabase/migrations'))
    .filter((f) => f.endsWith('.sql'))
    .map((f) => readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8'))
    .join('\n')

  it('every error code raised by the database has a message', () => {
    const codes = [...new Set([...sql.matchAll(/raise_app_error\('([a-z_]+)'/g)].map((m) => m[1]!))]
    expect(codes.length).toBeGreaterThan(40)
    for (const lang of LANGS) expect(codes.filter((c) => !hasKey(lang, 'errors', c)), lang).toEqual([])
  })

  it('every permission and permission module has a label', () => {
    const block = sql.slice(sql.indexOf('insert into public.permissions'))
    const perms = [...block.matchAll(/\('([a-z_]+(?:\.[a-z_]+)+)',\s*'([a-z_]+)'/g)]
    expect(perms.length).toBeGreaterThanOrEqual(40)
    for (const lang of LANGS) {
      expect(perms.filter(([, code]) => !hasKey(lang, 'app', `permissions.${code!.replace(/\./g, '_')}`)).map((p) => p[1]), lang).toEqual([])
      expect(perms.filter(([, , mod]) => !hasKey(lang, 'app', `permission_modules.${mod}`)).map((p) => p[2]), lang).toEqual([])
    }
  })

  it('every default role has a label', () => {
    const start = sql.indexOf('private.seed_default_roles')
    const fn = sql.slice(start, sql.indexOf('$$;', start))
    const roles = [...new Set([...fn.matchAll(/\('([a-z_]+)',\s+'[A-Z][A-Za-z -]+',/g)].map((m) => m[1]!))]
    expect(roles.length).toBeGreaterThanOrEqual(14)
    for (const lang of LANGS) expect(roles.filter((r) => !hasKey(lang, 'app', `roles.${r}`)), lang).toEqual([])
  })

  it('every platform role and platform permission has a label', () => {
    const roleBlock = sql.slice(sql.indexOf('insert into public.platform_roles'))
    const roles = [...roleBlock.slice(0, roleBlock.indexOf(';')).matchAll(/\('([a-z_]+)',/g)].map((m) => m[1]!)
    expect(roles.length).toBe(4)
    const permBlock = sql.slice(sql.indexOf('insert into public.platform_permissions'))
    const perms = [...permBlock.slice(0, permBlock.indexOf(';')).matchAll(/\('(platform\.[a-z_.]+)'/g)].map((m) => m[1]!)
    expect(perms.length).toBeGreaterThanOrEqual(15)
    for (const lang of LANGS) {
      expect(roles.filter((r) => !hasKey(lang, 'admin', `roles.${r}`)), lang).toEqual([])
      expect(perms.filter((p) => !hasKey(lang, 'admin', `permissions.${p.replace(/\./g, '_')}`)), lang).toEqual([])
    }
  })
})
