import { useMemo, useState, type ComponentType } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Search, FilePlus2, CornerDownLeft } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/misc'
import { useVisibleNavigation } from './use-visible-navigation'
import { ACCOUNTING_TABS } from '@/app/navigation'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { cn } from '@/lib/utils'

interface Command {
  id: string
  label: string
  group: string
  path: string
  icon: ComponentType<{ className?: string }>
}

/**
 * Keyboard-driven navigation (Ctrl/⌘+K). Searches pages and quick actions.
 * Record-level global search arrives with phase 8 (see ROADMAP.md).
 */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const groups = useVisibleNavigation()
  const { can } = useWorkspace()
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = []
    if (can('accounting.journal.create'))
      list.push({ id: 'new-je', label: t('app:quick.new_journal'), group: t('app:quick.title'), path: '/app/accounting/journals/new', icon: FilePlus2 })
    for (const g of groups)
      for (const i of g.items)
        list.push({ id: i.key, label: t(`app:nav.items.${i.key}`), group: t(`app:nav.groups.${g.key}`), path: i.path, icon: i.icon })
    if (can('accounting.view'))
      for (const tab of ACCOUNTING_TABS)
        list.push({ id: `acc-${tab.key}`, label: t(`accounting:tabs.${tab.key}`), group: t('app:nav.items.accounting'), path: tab.path, icon: tab.icon })
    return list
  }, [groups, can, t])

  const results = useMemo(() => {
    const q = query.trim().toLocaleLowerCase()
    return q ? commands.filter((c) => c.label.toLocaleLowerCase().includes(q) || c.group.toLocaleLowerCase().includes(q)) : commands
  }, [commands, query])

  // Reset the highlighted row whenever the query changes or the palette reopens (render-time adjustment, no effect).
  const resetKey = `${open}|${query}`
  const [prevResetKey, setPrevResetKey] = useState(resetKey)
  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey)
    setIndex(0)
  }

  const run = (c: Command | undefined) => {
    if (!c) return
    onOpenChange(false)
    setQuery('')
    navigate(c.path)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[15%] max-w-xl translate-y-0 gap-0 p-0" closeLabel={t('common:close')}>
        <DialogTitle className="sr-only">{t('app:search.title')}</DialogTitle>
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(i + 1, results.length - 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)) }
              if (e.key === 'Enter') { e.preventDefault(); run(results[index]) }
            }}
            placeholder={t('app:search.placeholder')}
            className="h-12 flex-1 bg-transparent text-sm outline-none"
            role="combobox"
            aria-expanded
            aria-controls="command-results"
          />
        </div>
        <ul id="command-results" role="listbox" className="max-h-80 overflow-y-auto p-1">
          {results.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">{t('app:search.no_results')}</li>}
          {results.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === index}>
              <button
                type="button"
                onMouseEnter={() => setIndex(i)}
                onClick={() => run(c)}
                className={cn('flex w-full items-center gap-3 rounded-md px-3 py-2 text-start text-sm', i === index && 'bg-muted')}
              >
                <c.icon className="size-4 text-muted-foreground" />
                <span className="flex-1">{c.label}</span>
                <span className="text-xs text-muted-foreground">{c.group}</span>
                {i === index && <CornerDownLeft className="size-3 text-muted-foreground" />}
              </button>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
          <span>{t('app:search.hint')}</span>
          <Kbd>Esc</Kbd>
        </div>
      </DialogContent>
    </Dialog>
  )
}
