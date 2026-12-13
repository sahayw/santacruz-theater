import { describe, expect, it } from 'vitest'
import { parseCalendarPaste } from '../public/admin/calendar-paste.js'

const parse = (text: string) => parseCalendarPaste(text, 2027, '19:30')
const perf = (date: string, time = '19:30', perfType = '') => ({ date, time, perfType })

describe('calendar paste parser', () => {
  it('imports all dates and line times from the reported example', () => {
    const result = parse('March 19th, 20th, 26th, and 27th at 7PM\nMarch 20th and 27th at 2PM')
    expect(result).toEqual({
      performances: [
        perf('2027-03-19', '19:00'),
        perf('2027-03-20', '19:00'),
        perf('2027-03-26', '19:00'),
        perf('2027-03-27', '19:00'),
        perf('2027-03-20', '14:00'),
        perf('2027-03-27', '14:00')
      ],
      errors: [],
      ignored: []
    })
  })

  it('supports multiple times on one date', () => {
    expect(parse('Nov 1 2pm and 8pm').performances).toEqual([
      perf('2027-11-01', '14:00'),
      perf('2027-11-01', '20:00')
    ])
    expect(parse('Nov 1 at 12am, 12pm and 19:30').performances).toEqual([
      perf('2027-11-01', '00:00'),
      perf('2027-11-01', '12:00'),
      perf('2027-11-01', '19:30')
    ])
  })

  it('supports existing date formats, explicit years and mixed months', () => {
    expect(
      parse(
        'Friday, Oct. 30\nSat. Nov 7\n2026-10-30\n18 July 2026\nOctober 24, 25, 31, Nov 1, 2026'
      ).performances
    ).toEqual([
      perf('2027-10-30'),
      perf('2027-11-07'),
      perf('2026-10-30'),
      perf('2026-07-18'),
      perf('2026-10-24'),
      perf('2026-10-25'),
      perf('2026-10-31'),
      perf('2026-11-01')
    ])
  })

  it('supports inclusive ranges and explicit cross-year ranges', () => {
    expect(parse('March 19–21 at 7:30pm').performances).toEqual([
      perf('2027-03-19', '19:30'),
      perf('2027-03-20', '19:30'),
      perf('2027-03-21', '19:30')
    ])
    expect(parse('Dec 31 2026 - Jan 2 2027').performances).toEqual([
      perf('2026-12-31'),
      perf('2027-01-01'),
      perf('2027-01-02')
    ])
  })

  it('limits inclusive ranges to 366 dates', () => {
    expect(parse('Jan 1 2028 - Dec 31 2028').performances).toHaveLength(366)
    expect(parse('Jan 1 2027 - Jan 2 2028').errors).toHaveLength(1)
  })

  it('applies labels and supports times with and without a year', () => {
    expect(
      parse('Preview Friday, March 19 at 7PM\nMarch 20, 2027 at 8:00 PM Closing').performances
    ).toEqual([perf('2027-03-19', '19:00', 'Preview'), perf('2027-03-20', '20:00', 'Closing')])
  })

  it.each([
    'March 19, 20th, 32nd at 7PM',
    'February 29 2027',
    '2027-02-30',
    'March 19 at 13PM',
    'March 19 at 7:60pm',
    'March 19 at 7pm extra',
    'March 19,',
    'March 19,, Preview',
    'March 19 and 20 at 2pm and 8pm',
    'March 21–19',
    'December 31–January 2',
    'Every Friday in March at 7pm',
    'March 19 2026, March 20 2027, 21'
  ])('rejects invalid or ambiguous text without partial results: %s', (line) => {
    const result = parse(`March 18 at 7pm\n${line}`)
    expect(result.performances).toEqual([])
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toMatchObject({ line: 2, text: line })
  })

  it('reports ignored prose and student matinees, including when another line fails', () => {
    const result = parse(
      'Upcoming performances\nStudent matinee March 19 at 10am\nMarch 20 at 25:00'
    )
    expect(result.performances).toEqual([])
    expect(result.ignored).toEqual([
      { line: 1, text: 'Upcoming performances' },
      { line: 2, text: 'Student matinee March 19 at 10am' }
    ])
    expect(result.errors).toEqual([{ line: 3, text: 'March 20 at 25:00', reason: 'Invalid time' }])
  })

  it('reports date-like prose rather than ignoring it', () => {
    expect(parse('Tickets cost $20').errors).toHaveLength(1)
    expect(parse('Performances in March').errors).toHaveLength(1)
    expect(parse('A note about PM').errors).toHaveLength(1)
  })
})
