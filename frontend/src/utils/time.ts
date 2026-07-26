export const getBrowserTimezone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return ''
  }
}

const buildOptions = (defaults: Intl.DateTimeFormatOptions, overrides?: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions => {
  const result = { ...defaults }
  if (overrides) {
    for (const [key, val] of Object.entries(overrides)) {
      if (val === undefined) {
        delete (result as any)[key]
      } else {
        (result as any)[key] = val
      }
    }
  }
  return result
}

export const formatLocalTime = (
  value: string | number | Date | undefined | null,
  options?: Intl.DateTimeFormatOptions
): string => {
  if (!value) return '-'
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  const opts = buildOptions(
    {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    },
    options
  )
  return new Intl.DateTimeFormat(undefined, opts).format(date)
}

export const formatLocalDate = (value: string | number | Date | undefined | null): string => {
  return formatLocalTime(value, {
    hour: undefined,
    minute: undefined,
    second: undefined,
    timeZoneName: undefined,
  })
}

export const formatLocalTimeOnly = (value: string | number | Date | undefined | null): string => {
  return formatLocalTime(value, {
    year: undefined,
    month: undefined,
    day: undefined,
    timeZoneName: undefined,
  })
}
