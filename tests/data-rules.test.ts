import { describe, expect, it } from 'vitest'
import {
  addIsoMonths,
  runHasUpcomingWindowPerformance,
  upcomingWindowEndIso
} from '../src/lib/data-rules.ts'
import { run } from './fixtures/calendar.ts'

describe('productions upcoming window', () => {
  it('handles month and year rollover for a three-month window', () => {
    expect(upcomingWindowEndIso('2026-11-30', 3)).toBe('2027-02-28')
    expect(upcomingWindowEndIso('2026-12-01', 3)).toBe('2027-03-01')
  })

  it('clamps add-months dates at month end', () => {
    expect(addIsoMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addIsoMonths('2027-01-31', 13)).toBe('2028-02-29')
  })

  it('includes ongoing runs with at least one performance inside the window', () => {
    const ongoing = run({
      performances: [
        {
          id: 'perf-1',
          date: '2026-11-20',
          time: '19:30',
          perfType: '',
          discounts: '',
          ticketsUrl: ''
        },
        {
          id: 'perf-2',
          date: '2026-12-03',
          time: '19:30',
          perfType: '',
          discounts: '',
          ticketsUrl: ''
        }
      ]
    })
    expect(runHasUpcomingWindowPerformance(ongoing, '2026-12-01', 3)).toBe(true)
  })

  it('uses inclusive date boundaries and excludes performances outside the window', () => {
    const boundary = run({
      performances: [
        {
          id: 'perf-a',
          date: '2026-12-01',
          time: '19:30',
          perfType: '',
          discounts: '',
          ticketsUrl: ''
        },
        {
          id: 'perf-b',
          date: '2027-03-01',
          time: '19:30',
          perfType: '',
          discounts: '',
          ticketsUrl: ''
        }
      ]
    })
    expect(runHasUpcomingWindowPerformance(boundary, '2026-12-01', 3)).toBe(true)

    const outside = run({
      performances: [
        {
          id: 'perf-c',
          date: '2026-11-30',
          time: '19:30',
          perfType: '',
          discounts: '',
          ticketsUrl: ''
        },
        {
          id: 'perf-d',
          date: '2027-03-02',
          time: '19:30',
          perfType: '',
          discounts: '',
          ticketsUrl: ''
        }
      ]
    })
    expect(runHasUpcomingWindowPerformance(outside, '2026-12-01', 3)).toBe(false)
  })
})
