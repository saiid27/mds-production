import { useTranslation } from 'react-i18next'

/** Reads a translated array (content lists live in locales, not in code). */
export function useTList<T>(key: string): T[] {
  const { t } = useTranslation()
  const value = t(key, { returnObjects: true }) as unknown
  return Array.isArray(value) ? (value as T[]) : []
}
