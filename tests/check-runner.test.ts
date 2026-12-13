import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runChecks } from '../scripts/check.ts'
import { activity, ctx, run } from './fixtures/calendar.ts'

describe('check runner', () => {
  it('runs every check and fails if any check fails', () => {
    const ran: string[] = []
    const result = runChecks([
      () => (ran.push('reference'), false),
      () => (ran.push('shows'), false),
      () => (ran.push('activities'), true)
    ])
    expect(ran).toEqual(['reference', 'shows', 'activities'])
    expect(result).toBe(false)
  })

  it('succeeds when every check succeeds', () => {
    expect(runChecks([() => true, () => true])).toBe(true)
  })

  it('continues validating show and activity files when a show file has invalid JSON', () => {
    const root = resolve('.')
    const temp = mkdtempSync(join(tmpdir(), 'theater-check-'))
    try {
      mkdirSync(join(temp, 'scripts'), { recursive: true })
      mkdirSync(join(temp, 'src', 'lib'), { recursive: true })
      mkdirSync(join(temp, 'data', 'shows', '2026'), { recursive: true })
      mkdirSync(join(temp, 'data', 'activities', '2026'), { recursive: true })
      writeFileSync(join(temp, 'package.json'), '{"type":"module"}')
      for (const script of ['check-shows.ts', 'check-activities.ts'])
        cpSync(join(root, 'scripts', script), join(temp, 'scripts', script))
      for (const lib of [
        'data-rules.ts',
        'file-checks.ts',
        'occurrence-ids.ts',
        'organizers.ts',
        'venues.ts'
      ])
        cpSync(join(root, 'src', 'lib', lib), join(temp, 'src', 'lib', lib))
      const writeJson = (path: string, value: unknown) =>
        writeFileSync(join(temp, 'data', path), JSON.stringify(value))
      writeJson('sc-theater-companies.json', { companies: ctx.companies })
      writeJson('sc-theater-venues.json', { venues: ctx.venues })
      writeJson('cancellations.json', { cancelled: [] })
      writeFileSync(join(temp, 'data', 'shows', '2026', '00-bad.json'), '{')
      writeJson('shows/2026/10-valid.json', {
        company: 'tst',
        year: 2026,
        runs: [
          run({ show: '' }),
          run({ id: 'run-1700000000009', show: 'King Lear', performances: [] })
        ]
      })
      const withOneOff = activity({
        id: 'activity-1700000000200',
        title: 'Season auditions',
        dates: [
          {
            id: 'session-1700000000200',
            date: '2026-11-05',
            startTime: '18:00',
            location: { name: 'Library' }
          }
        ]
      })
      const anotherOneOff = activity({
        id: 'activity-1700000000300',
        title: undefined,
        genre: undefined,
        productionId: 'run-1700000000009',
        dates: [
          {
            id: 'session-1700000000300',
            date: '2026-11-06',
            startTime: '18:00',
            location: { name: 'Library' }
          }
        ]
      })
      writeJson('activities/2026/tst-activities-2026.json', {
        company: 'tst',
        year: 2026,
        activities: [activity({ title: '' }), withOneOff, anotherOneOff]
      })
      const execute = (script: string) =>
        spawnSync(process.execPath, ['--import', 'tsx', join(temp, 'scripts', script)], {
          cwd: root,
          encoding: 'utf8'
        })

      const shows = execute('check-shows.ts')
      expect(shows.status).toBe(1)
      expect(shows.stderr).toContain('00-bad.json: JSON parse error')
      expect(shows.stderr).toContain('Full Show Title is required')

      const activities = execute('check-activities.ts')
      expect(activities.status).toBe(1)
      expect(activities.stderr).toContain('00-bad.json: cannot check production links')
      expect(activities.stderr).toContain('Title is required')
      expect(activities.stdout).toContain('Season auditions): not linked to a production')
      expect(activities.stdout).toContain('Warnings — one-off locations (1)')

      unlinkSync(join(temp, 'data', 'shows', '2026', '00-bad.json'))
      writeJson('activities/2026/tst-activities-2026.json', {
        company: 'tst',
        year: 2026,
        activities: [withOneOff, anotherOneOff]
      })
      const warningsOnly = execute('check-activities.ts')
      expect(warningsOnly.status).toBe(0)
      expect(warningsOnly.stdout).toContain('Warnings — one-off locations (1)')
      expect(warningsOnly.stdout).toContain('Library (2 sessions)')
      expect(warningsOnly.stdout).toContain(
        'activities/2026/tst-activities-2026.json activity[0] (activity-1700000000200 — Season auditions): dates[0] (session-1700000000200, 2026-11-05)'
      )
      expect(warningsOnly.stdout).toContain(
        'activities/2026/tst-activities-2026.json activity[1] (activity-1700000000300 — King Lear — production run-1700000000009): dates[0] (session-1700000000300, 2026-11-06)'
      )
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  })
})
