export const REQUIRED_TEXT_PATTERN = '.*\\S.*'
export const REQUIRED_TEXT_TITLE = 'Please enter a value containing at least one non-space character.'

export function normalizeText(value: string): string {
  return value.trim()
}

export function normalizeEmail(value: string): string {
  return value.trim()
}
