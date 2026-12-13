const MONTHS = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12
}

const TIME = String.raw`\d{1,2}(?:(?:[:.]\d{2})\s*(?:am|pm)?|\s*(?:am|pm))`
const TIMES_AT_END = new RegExp(
  String.raw`\s+(?:at\s+)?(${TIME}(?:\s*(?:,|and)\s*${TIME})*)\s*$`,
  'i'
)
const TIME_TOKEN = new RegExp(TIME, 'gi')
const DATE_TOKEN = /\s*(\d{4}-\d{2}-\d{2}|\d{4}|\d{1,2}(?:st|nd|rd|th)?|[a-z]+\.?|[,–—-])/iy
const WEEKDAY =
  /^(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)$/i
const LABEL = /\b(preview|opening|closing|talk-back|talkback)\b/gi

function parseTime(value) {
  const match = value.match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/i)
  if (!match) return null
  let hour = Number(match[1])
  const minute = Number(match[2] || 0)
  const suffix = match[3]?.toLowerCase()
  if (minute > 59 || (suffix ? hour < 1 || hour > 12 : hour > 23)) return null
  if (suffix === 'am' && hour === 12) hour = 0
  if (suffix === 'pm' && hour !== 12) hour += 12
  if (!suffix && hour >= 1 && hour <= 11) hour += 12
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

function tokenizeDates(text) {
  const tokens = []
  let position = 0
  while (position < text.length) {
    if (!text.slice(position).trim()) break
    DATE_TOKEN.lastIndex = position
    const match = DATE_TOKEN.exec(text)
    if (!match) return null
    tokens.push(match[1].toLowerCase().replace(/\.$/, ''))
    position = DATE_TOKEN.lastIndex
  }
  return tokens
}

function dayNumber(token) {
  const match = token?.match(/^(\d{1,2})(st|nd|rd|th)?$/)
  if (!match) return null
  const day = Number(match[1])
  const suffix =
    day % 100 >= 11 && day % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] || 'th'
  return day >= 1 && day <= 31 && (!match[2] || match[2] === suffix) ? day : null
}

function isoDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function parseDates(text, defaultYear) {
  const tokens = tokenizeDates(text)
  if (!tokens?.length) return null
  const entries = []
  let index = 0
  let month = null
  let separator = null
  let listYear = null

  while (index < tokens.length) {
    while (WEEKDAY.test(tokens[index] || '')) {
      index++
      if (tokens[index] === ',') index++
    }

    const iso = tokens[index]?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    let year = null
    let day = null
    if (iso) {
      year = Number(iso[1])
      month = Number(iso[2])
      day = Number(iso[3])
      index++
    } else {
      if (MONTHS[tokens[index]]) month = MONTHS[tokens[index++]]
      day = dayNumber(tokens[index])
      if (day === null) return null
      index++
      if (MONTHS[tokens[index]]) month = MONTHS[tokens[index++]]
      if (!month) return null
      if (/^\d{4}$/.test(tokens[index] || '')) year = Number(tokens[index++])
    }
    entries.push({ year, month, day, range: separator === 'range' })
    if (index === tokens.length) break

    const next = tokens[index++]
    if (next === ',' || next === 'and') {
      if (next === ',' && tokens[index] === 'and') index++
      if (next === ',' && /^\d{4}$/.test(tokens[index] || '') && index === tokens.length - 1) {
        listYear = Number(tokens[index++])
        break
      }
      separator = 'list'
    } else if (
      next === '-' ||
      next === '–' ||
      next === '—' ||
      next === 'to' ||
      next === 'through'
    ) {
      separator = 'range'
    } else {
      return null
    }
    if (index === tokens.length) return null
  }

  const explicitYears = [
    ...new Set(entries.map((entry) => entry.year).filter((year) => year !== null))
  ]
  if (listYear !== null && explicitYears.some((year) => year !== listYear)) return null
  if (explicitYears.length > 1 && entries.some((entry) => entry.year === null)) return null
  const sharedYear = listYear ?? (explicitYears.length === 1 ? explicitYears[0] : defaultYear)
  const dates = []
  for (const entry of entries) {
    const date = isoDate(entry.year ?? sharedYear, entry.month, entry.day)
    if (!date) return null
    if (entry.range) {
      const start = Date.parse(`${dates[dates.length - 1]}T00:00:00Z`)
      const end = Date.parse(`${date}T00:00:00Z`)
      const days = (end - start) / 86400000
      if (!Number.isInteger(days) || days < 1 || days > 365) return null
      for (let offset = 1; offset <= days; offset++) {
        dates.push(new Date(start + offset * 86400000).toISOString().slice(0, 10))
      }
    } else {
      dates.push(date)
    }
  }
  return dates
}

function parseLine(line, year, defaultTime) {
  const labels = new Set()
  let text = line
    .replace(LABEL, (label) => {
      const normalized = label.toLowerCase()
      labels.add(
        normalized.startsWith('talk')
          ? 'Talk-back'
          : normalized[0].toUpperCase() + normalized.slice(1)
      )
      return ' '
    })
    .trim()
  if (labels.size > 1) return { error: 'Multiple performance labels' }
  if (labels.size) text = text.replace(/^,\s*|,\s*$/g, '').trim()
  const perfType = [...labels][0] || ''

  const timeMatch = text.match(TIMES_AT_END)
  const times = timeMatch
    ? [...timeMatch[1].matchAll(TIME_TOKEN)].map((match) => parseTime(match[0]))
    : [defaultTime]
  if (times.some((time) => !time)) return { error: 'Invalid time' }
  if (timeMatch) text = text.slice(0, timeMatch.index).trim()
  const dates = parseDates(text, year)
  if (!dates) return { error: 'Invalid or unsupported date or time' }
  if (dates.length > 1 && times.length > 1) return { error: 'Multiple times require a single date' }
  return { performances: dates.flatMap((date) => times.map((time) => ({ date, time, perfType }))) }
}

export function parseCalendarPaste(text, year, defaultTime) {
  const performances = []
  const errors = []
  const ignored = []
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim()
    if (!line) continue
    if (
      /student matinee/i.test(line) ||
      !/\d|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|am|pm)\b/i.test(
        line
      )
    ) {
      ignored.push({ line: index + 1, text: line })
      continue
    }
    const result = parseLine(line, year, defaultTime)
    if (result.error) errors.push({ line: index + 1, text: line, reason: result.error })
    else performances.push(...result.performances)
  }
  return { performances: errors.length ? [] : performances, errors, ignored }
}
