// The save-time check (src/lib/file-checks.ts) — fixture data only.
import { describe, expect, it } from 'vitest'
import { activitiesFileCheck, saveErrors } from '../src/lib/file-checks.ts'
import { activity, ctx, run } from './fixtures/calendar.ts'

const TODAY = '2026-10-15'
const refs = { ...ctx, subcategories: new Set(['lighting']) }
const showsFile = (runs = [run()]) => ({ company: 'tst', year: 2026, runs })
const activitiesFile = (activities = [activity()]) => ({ company: 'tst', year: 2026, activities })

describe('saveErrors', () => {
  it('accepts valid show and activity files', () => {
    expect(saveErrors('shows/2026/tst-2026.json', showsFile(), refs, TODAY)).toEqual([])
    expect(
      saveErrors('activities/2026/tst-activities-2026.json', activitiesFile(), refs, TODAY)
    ).toEqual([])
  })

  describe('activity diagnostics', () => {
    it('identifies unlinked activities by title and linked activities by production id', () => {
      const unlinked = activity({ title: 'Season auditions' })
      const linked = activity({
        id: 'activity-2',
        title: undefined,
        genre: undefined,
        productionId: 'run-123',
        dates: [{ id: 'session-2', date: '2026-11-05', startTime: '18:00', venue: 'unknown' }]
      })
      const result = activitiesFileCheck(
        activitiesFile([unlinked, linked]),
        'activities.json',
        2026,
        refs
      )
      expect(result.warnings).toContain(
        'activities.json activity[0] (activity-1700000000100 — Season auditions): not linked to a production'
      )
      expect(result.errors).toContain(
        'activities.json activity[1] (activity-2 — production run-123): date row 1 has venue "unknown", which isn\'t in the venue list'
      )
    })
  })

  it('refuses performances without ids — what a stale editor tab writes', () => {
    const noIds = run({ performances: run().performances.map(({ id: _id, ...p }) => p) as never })
    const errors = saveErrors('shows/2026/tst-2026.json', showsFile([noIds]), refs, TODAY)
    expect(errors).toEqual([
      'data/shows/2026/tst-2026.json: runs[0].performances[0].id must be a string',
      'data/shows/2026/tst-2026.json: runs[0].performances[1].id must be a string'
    ])
  })

  it('refuses ids duplicated within the file', () => {
    const twice = run({ performances: [run().performances[0], run().performances[0]] })
    const errors = saveErrors('shows/2026/tst-2026.json', showsFile([twice]), refs, TODAY)
    expect(errors[0]).toMatch(/is a duplicate: perf-1700000000001/)
  })

  it('reports malformed performances in separate runs rather than stopping at the first', () => {
    const missing = run({
      performances: run().performances.map(({ id: _id, ...p }) => p) as never
    })
    const errors = saveErrors(
      'shows/2026/tst-2026.json',
      showsFile([missing, missing]),
      refs,
      TODAY
    )
    expect(errors).toEqual([
      'data/shows/2026/tst-2026.json: runs[0].performances[0].id must be a string',
      'data/shows/2026/tst-2026.json: runs[0].performances[1].id must be a string',
      'data/shows/2026/tst-2026.json: runs[1].performances[0].id must be a string',
      'data/shows/2026/tst-2026.json: runs[1].performances[1].id must be a string'
    ])
  })

  it('reports independent malformed fields in the same run and performance', () => {
    const invalid = run({
      show: undefined as never,
      performances: [{ date: '2026-11-05', perfType: '', discounts: '', ticketsUrl: '' }] as never
    })
    expect(saveErrors('shows/2026/tst-2026.json', showsFile([invalid]), refs, TODAY)).toEqual([
      'data/shows/2026/tst-2026.json: runs[0].show must be a string',
      'data/shows/2026/tst-2026.json: runs[0].performances[0].id must be a string',
      'data/shows/2026/tst-2026.json: runs[0].performances[0].time must be a string'
    ])
  })

  it('applies the content rules, as the build does', () => {
    const errors = saveErrors(
      'shows/2026/tst-2026.json',
      showsFile([run({ show: '' })]),
      refs,
      TODAY
    )
    expect(errors).toEqual([
      'data/shows/2026/tst-2026.json: runs[0] (Much Ado): Full Show Title is required'
    ])
  })

  it('refuses a session without an id', () => {
    const a = activity({ dates: [{ date: '2026-11-05', startTime: '18:00' }] as never })
    const errors = saveErrors(
      'activities/2026/tst-activities-2026.json',
      activitiesFile([a]),
      refs,
      TODAY
    )
    expect(errors[0]).toMatch(/dates\[0\]\.id must be "session-<timestamp>"/)
  })

  it("doesn't check an audition's production (it may not be deployed yet)", () => {
    const linked = activity({
      productionId: 'run-1799999999999',
      title: undefined,
      genre: undefined
    } as never)
    expect(
      saveErrors('activities/2026/tst-activities-2026.json', activitiesFile([linked]), refs, TODAY)
    ).toEqual([])
  })

  it('checks services against the category list, and leaves other files alone', () => {
    const listing = {
      id: 'service-1',
      name: 'Lights Co',
      categories: ['sound'],
      contact: {},
      active: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    }
    expect(saveErrors('sc-theater-services.json', { listings: [listing] }, refs, TODAY)[0]).toMatch(
      /category "sound" is not a subcategory/
    )
    expect(saveErrors('sc-theater-companies.json', { anything: true }, refs, TODAY)).toEqual([])
  })
})

describe('silent removals and cancellations', () => {
  const removal = { id: 'perf-1700000000009', date: '2026-11-08' }

  it('accepts silentRemovals on runs and activities', () => {
    const r = run({ silentRemovals: [removal] })
    expect(saveErrors('shows/2026/tst-2026.json', showsFile([r]), refs, TODAY)).toEqual([])
    const a = activity({ silentRemovals: [{ id: 'session-1700000000009', date: '2026-11-08' }] })
    expect(
      saveErrors('activities/2026/tst-activities-2026.json', activitiesFile([a]), refs, TODAY)
    ).toEqual([])
  })

  it('refuses malformed silentRemovals', () => {
    const bad = run({ silentRemovals: [{ id: 'session-1', date: '2026-11-08' }] })
    expect(saveErrors('shows/2026/tst-2026.json', showsFile([bad]), refs, TODAY)[0]).toMatch(
      /silentRemovals must be a list/
    )
  })

  it('checks cancellations.json', () => {
    const entry = {
      kind: 'run',
      company: 'tst',
      deletedOn: '2026-10-15',
      record: run()
    }
    expect(saveErrors('cancellations.json', { cancelled: [entry] }, refs, TODAY)).toEqual([])
    expect(saveErrors('cancellations.json', { cancelled: [] }, refs, TODAY)).toEqual([])
    expect(saveErrors('cancellations.json', {}, refs, TODAY)[0]).toMatch(/must be \{ "cancelled"/)
    expect(
      saveErrors(
        'cancellations.json',
        { cancelled: [{ ...entry, deletedOn: 'x' }] },
        refs,
        TODAY
      )[0]
    ).toMatch(/deletedOn/)
  })
})
