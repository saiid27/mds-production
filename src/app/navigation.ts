import {
  BarChart3, Banknote, BookOpen, CreditCard, LifeBuoy, Boxes, Briefcase, Building2, Calculator, ClipboardList, Factory, FileText, FolderKanban,
  HandCoins, HelpCircle, Landmark, LayoutDashboard, Bell, Package, PiggyBank, Receipt, Scale, Settings, ShoppingBag,
  ShoppingCart, Sparkles, Store, Truck, UserCog, Users, Wallet, Warehouse, type LucideIcon,
} from 'lucide-react'

export type NavStatus = 'available' | 'planned'

export interface NavItem {
  key: string
  path: string
  icon: LucideIcon
  /** Module that must be enabled for the organisation. */
  module?: string
  /** Permission required to see the entry (UI only; backend re-checks). */
  permission?: string
  status: NavStatus
  /** Roadmap phase delivering the module (for "planned" items). */
  phase?: number
}

export interface NavGroup {
  key: string
  items: NavItem[]
}

export const NAVIGATION: NavGroup[] = [
  {
    key: 'overview',
    items: [{ key: 'dashboard', path: '/app', icon: LayoutDashboard, status: 'available' }],
  },
  {
    key: 'finance',
    items: [
      { key: 'accounting', path: '/app/accounting', icon: BookOpen, module: 'accounting', permission: 'accounting.view', status: 'available' },
      { key: 'reports', path: '/app/reports', icon: BarChart3, permission: 'reports.view', status: 'available' },
      { key: 'treasury', path: '/app/m/treasury', icon: Wallet, module: 'treasury', status: 'planned', phase: 3 },
      { key: 'banking', path: '/app/m/banking', icon: Landmark, module: 'banking', status: 'planned', phase: 5 },
      { key: 'expenses', path: '/app/m/expenses', icon: Receipt, module: 'expenses', status: 'planned', phase: 3 },
      { key: 'taxes', path: '/app/m/taxes', icon: Calculator, module: 'taxes', status: 'planned', phase: 5 },
      { key: 'budgets', path: '/app/m/budgets', icon: PiggyBank, module: 'budgets', status: 'planned', phase: 5 },
      { key: 'assets', path: '/app/m/assets', icon: Building2, module: 'assets', status: 'planned', phase: 5 },
    ],
  },
  {
    key: 'commercial',
    items: [
      { key: 'invoices', path: '/app/m/invoices', icon: FileText, status: 'available' },
      { key: 'sales', path: '/app/m/sales', icon: ShoppingCart, module: 'sales', permission: 'sales.view', status: 'available' },
      { key: 'customers', path: '/app/m/customers', icon: Users, module: 'sales', permission: 'customers.view', status: 'available' },
      { key: 'purchases', path: '/app/m/purchases', icon: ShoppingBag, module: 'inventory', permission: 'inventory.view', status: 'available' },
      { key: 'suppliers', path: '/app/m/suppliers', icon: Truck, permission: 'suppliers.view', status: 'available' },
      { key: 'inventory', path: '/app/m/inventory', icon: Package, module: 'inventory', permission: 'inventory.view', status: 'available' },
      { key: 'warehouses', path: '/app/m/warehouses', icon: Warehouse, module: 'inventory', permission: 'inventory.view', status: 'available' },
      { key: 'pos', path: '/app/m/pos', icon: Store, module: 'pos', permission: 'pos.use', status: 'available' },
    ],
  },
  {
    key: 'operations',
    items: [
      { key: 'hr', path: '/app/m/hr', icon: Briefcase, module: 'hr', status: 'planned', phase: 6 },
      { key: 'payroll', path: '/app/m/payroll', icon: HandCoins, module: 'payroll', status: 'planned', phase: 6 },
      { key: 'projects', path: '/app/m/projects', icon: FolderKanban, module: 'projects', status: 'planned', phase: 5 },
      { key: 'manufacturing', path: '/app/m/manufacturing', icon: Factory, module: 'manufacturing', status: 'planned', phase: 7 },
      { key: 'documents', path: '/app/m/documents', icon: FileText, module: 'documents', status: 'planned', phase: 8 },
      { key: 'ai', path: '/app/m/ai', icon: Sparkles, module: 'ai', status: 'planned', phase: 8 },
    ],
  },
  {
    key: 'administration',
    items: [
      { key: 'notifications', path: '/app/m/notifications', icon: Bell, status: 'planned', phase: 8 },
      { key: 'organization', path: '/app/organization', icon: UserCog, status: 'available' },
      { key: 'billing', path: '/app/billing', icon: CreditCard, status: 'available' },
      { key: 'support', path: '/app/support', icon: LifeBuoy, status: 'available' },
      { key: 'audit', path: '/app/audit', icon: ClipboardList, permission: 'audit.view', status: 'available' },
      { key: 'settings', path: '/app/settings', icon: Settings, status: 'available' },
      { key: 'help', path: '/help', icon: HelpCircle, status: 'available' },
    ],
  },
]

export const PLANNED_MODULES = NAVIGATION.flatMap((g) => g.items).filter((i) => i.status === 'planned')

/** Accounting sub-navigation. */
export const ACCOUNTING_TABS = [
  { key: 'journals', path: '/app/accounting/journals', icon: ClipboardList },
  { key: 'accounts', path: '/app/accounting/accounts', icon: Boxes },
  { key: 'periods', path: '/app/accounting/periods', icon: Scale },
  { key: 'rates', path: '/app/accounting/rates', icon: Banknote },
  { key: 'settings', path: '/app/accounting/settings', icon: Settings },
] as const

/**
 * Paths that stay reachable when the organisation has no active trial or
 * subscription (or is suspended): account settings, subscription, payment
 * requests, support, and read-only reports for data export. The database
 * enforces the same restriction on every write.
 */
export const RESTRICTED_ALLOWED_PATHS = ['/app/billing', '/app/support', '/app/settings', '/app/reports', '/app/m/invoices'] as const

export function isAllowedWhileRestricted(pathname: string): boolean {
  return RESTRICTED_ALLOWED_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}
