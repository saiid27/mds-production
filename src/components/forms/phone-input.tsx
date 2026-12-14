import { useMemo, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import type { CountryCode } from 'libphonenumber-js'
import { Input, NativeSelect } from '@/components/ui/input'
import { countryOptions } from '@/lib/phone'
import { cn } from '@/lib/utils'

interface PhoneInputProps extends Omit<ComponentProps<'input'>, 'type'> {
  country: CountryCode
  onCountryChange: (country: CountryCode) => void
}

/**
 * Country calling code + national number. The value is normalised to E.164
 * by the form (see toE164); phone numbers are always laid out left-to-right.
 */
export function PhoneInput({ country, onCountryChange, className, id, ...props }: PhoneInputProps) {
  const { t, i18n } = useTranslation()
  const options = useMemo(() => countryOptions(i18n.resolvedLanguage ?? 'fr'), [i18n.resolvedLanguage])
  return (
    <div className={cn('flex gap-2', className)} dir="ltr">
      <NativeSelect
        aria-label={t('auth:fields.country_code')}
        className="w-28 shrink-0"
        value={country}
        onChange={(e) => onCountryChange(e.target.value as CountryCode)}
      >
        {options.map((o) => (
          <option key={o.code} value={o.code}>{`${o.dialCode} · ${o.name}`}</option>
        ))}
      </NativeSelect>
      <Input id={id} type="tel" inputMode="tel" autoComplete="tel-national" className="flex-1" {...props} />
    </div>
  )
}
