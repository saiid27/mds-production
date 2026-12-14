import {
  addDays, differenceInCalendarDays, endOfMonth, endOfQuarter, endOfWeek, endOfYear, startOfMonth, startOfQuarter,
  startOfWeek, startOfYear, subDays,
} from 'date-fns'
import { isoDate } from './format'

export type PeriodPreset = 'today' | 'week' | 'month' | 'quarter' | 'year' | 'custom'

export interface DateRange {
  from: string
  to: string
}

export function presetRange(preset: Exclude<PeriodPreset, 'custom'>, now = new Date()): DateRange {
  switch (preset) {
    case 'today':
      return { from: isoDate(now), to: isoDate(now) }
    case 'week':
      return { from: isoDate(startOfWeek(now, { weekStartsOn: 1 })), to: isoDate(endOfWeek(now, { weekStartsOn: 1 })) }
    case 'month':
      return { from: isoDate(startOfMonth(now)), to: isoDate(endOfMonth(now)) }
    case 'quarter':
      return { from: isoDate(startOfQuarter(now)), to: isoDate(endOfQuarter(now)) }
    case 'year':
      return { from: isoDate(startOfYear(now)), to: isoDate(endOfYear(now)) }
  }
}

/** The period of identical length immediately preceding `range`. */
export function previousRange(range: DateRange): DateRange {
  const from = new Date(`${range.from}T00:00:00`)
  const to = new Date(`${range.to}T00:00:00`)
  const days = differenceInCalendarDays(to, from) + 1
  const prevTo = subDays(from, 1)
  return { from: isoDate(addDays(prevTo, -(days - 1))), to: isoDate(prevTo) }
}
