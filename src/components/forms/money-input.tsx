import * as React from 'react'
import { cn } from '@/lib/utils'
import { inputClass } from '@/components/ui/input'
import { currencyDecimals, parseAmount } from '@/lib/money'

interface MoneyInputProps extends Omit<React.ComponentProps<'input'>, 'value' | 'onChange' | 'type'> {
  value: string
  onValueChange: (value: string) => void
  currency: string
}

/**
 * Amount input that keeps the raw string (no float coercion). Accepts
 * Arabic-Indic digits and either decimal separator; normalises on blur
 * to the currency's precision. Validation is repeated on the server.
 */
export function MoneyInput({ value, onValueChange, currency, className, onBlur, ...props }: MoneyInputProps) {
  return (
    <input
      inputMode="decimal"
      autoComplete="off"
      dir="ltr"
      className={cn(inputClass, 'text-end tabular', className)}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
      onBlur={(e) => {
        const parsed = parseAmount(value)
        if (parsed && parsed.decimalPlaces() <= currencyDecimals(currency)) {
          onValueChange(parsed.toFixed(currencyDecimals(currency)))
        }
        onBlur?.(e)
      }}
      {...props}
    />
  )
}
