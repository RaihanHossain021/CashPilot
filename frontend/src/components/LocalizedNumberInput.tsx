import { useEffect, useRef, type InputHTMLAttributes } from 'react'
import { bn, localizeDigits, normalizeDigits, useAppLanguage } from './LanguageContext'

type LocalizedNumberInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'onChange' | 'min' | 'max' | 'step'
> & {
  value: string
  onValueChange: (value: string) => void
  min?: number | string
  max?: number | string
  step?: number | string
}

function getValidationMessage(
  value: string,
  min: number | string | undefined,
  max: number | string | undefined,
  step: number | string | undefined,
  language: 'en' | 'bn',
): string {
  if (!value) return ''
  if (!/^-?(?:(?:\d+\.?\d*)|(?:\.\d+))(?:[eE][+-]?\d+)?$/.test(value) || !Number.isFinite(Number(value))) {
    return bn(language, 'Enter a valid number.')
  }

  const numericValue = Number(value)
  const minimum = min === undefined ? undefined : Number(min)
  const maximum = max === undefined ? undefined : Number(max)
  if (minimum !== undefined && numericValue < minimum) {
    return bn(language, 'Value is below the allowed minimum.')
  }
  if (maximum !== undefined && numericValue > maximum) {
    return bn(language, 'Value is above the allowed maximum.')
  }

  if (step !== undefined && step !== 'any') {
    const stepValue = Number(step)
    if (Number.isFinite(stepValue) && stepValue > 0) {
      const base = minimum ?? 0
      const steps = (numericValue - base) / stepValue
      if (Math.abs(steps - Math.round(steps)) > 1e-8) {
        return bn(language, 'Value does not match the required increment.')
      }
    }
  }

  return ''
}

export function LocalizedNumberInput({
  value,
  onValueChange,
  min,
  max,
  step,
  inputMode,
  placeholder,
  ...inputProps
}: LocalizedNumberInputProps) {
  const { language } = useAppLanguage()
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.setCustomValidity(getValidationMessage(value, min, max, step, language))
  }, [value, min, max, step, language])

  return (
    <input
      {...inputProps}
      ref={inputRef}
      type="text"
      inputMode={inputMode ?? 'decimal'}
      placeholder={placeholder ? localizeDigits(placeholder, language) : undefined}
      value={localizeDigits(value, language)}
      onChange={(event) => {
        const normalized = normalizeDigits(event.currentTarget.value)
        inputRef.current?.setCustomValidity(getValidationMessage(normalized, min, max, step, language))
        onValueChange(normalized)
      }}
    />
  )
}
