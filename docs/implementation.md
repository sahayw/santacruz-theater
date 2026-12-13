# Implementation Reference

How the system is built. For what it does, see
[`feature-guide.md`](feature-guide.md).

## Contents

1. [Stack & architecture](#1-stack--architecture)
2. [Repository layout](#2-repository-layout)
3. [Data files & schemas](#3-data-files--schemas)
4. [Data flow](#4-data-flow)
5. [The `/admin` SPA](#5-the-admin-spa)
6. [Shared modules](#6-shared-modules--srclib)
7. [Display — pages, previews and emails](#7-display--pages-previews-and-emails)
8. [Calendar feeds](#8-calendar-feeds)
9. [Netlify functions](#9-netlify-functions)
10. [Email notifications](#10-email-notifications)
11. [Validation scripts](#11-validation-scripts)
12. [Local development](#12-local-development)
13. [Environment variables](#13-environment-variables)
14. [Build, deploy & branch workflow](#14-build-deploy--branch-workflow)
15. [Design notes](#15-design-notes)

---

## 1. Stack & architecture

- Astro 6, static output, TypeScript strict, no UI framework — Astro
  components plus vanilla client JS. Hosted on Netlify.
- **No runtime database.** Public pages are compiled at build time from JSON
  in `data/`.
- `/admin` editors write those JSON files back (GitHub in production, disk in
  local dev — [§4](#4-data-flow)). Each write triggers a rebuild, the site's
  only publish mechanism.
- Routes: `/` hub → `/calendar`, `/companies`, `/events`, `/services`,
  `/about`. `SiteNav.astro` is shared; its `subscribe` prop adds
  **Subscribe for updates** (to `/subscribe?list=…&from=…`) on `/calendar`,
  `/events` and `/productions` (hidden by the page script on
  `/productions?company=<id>`).

## 2. Repository layout

```
src/
  components/     calendar.astro (calendar UI), SiteNav.astro,
                  PageBar.astro (/productions bar, §7),
                  AddToCalendar.astro (feed dialog, §8),
                  SubscribeShell.astro, SubscribeChoices.astro (/subscribe pages, §10)
  layouts/        page layout wrappers
  pages/          routes — index, calendar, companies, events, productions,
                  subscribe, subscribe/manage,
                  services, about, admin/*.js.ts (shared modules for /admin, §6),
                  admin/version.json.ts (editor-code fingerprint, §4),
                  [...feed].ics.ts (calendar feeds, §8),
                  missing-details.json.ts (§6)
  lib/
    data.ts             build-time data loading (import.meta.glob)
    audition-format.ts  shared formatting — Astro, functions, browser (§6)
    production-view.ts  production display: pips, record body, email description cut (§7)
    activity-view.ts    audition/event display: pips, card body, wording, CSS (§7)
    data-rules.ts       shared validation rules + missing-details gaps — editors + check scripts (§6)
    file-checks.ts      per-file checks — check scripts + the save function (§4)
    organizers.ts       who organizes a record; organizer rules (§6)
    venues.ts           venue codes and one-off locations → places (§6)
    occurrence-ids.ts   perf-/session- id generator + backfill (§6)
    calendar-model.ts   runs/activities → calendar events + feeds (§8)
    ics.ts              RFC 5545 serializer for the feeds (§8)
    browser-module.ts   serves a src/lib module to /admin (§6)
    email-lists.ts      the email lists and their Buttondown tags (§10)
    notice-rules.ts     digest change detection (§10)
    subscribe-choices.ts  browser helpers for the subscribe forms (§10)
  types.ts        shared TypeScript interfaces
  styles/         global CSS
data/             canonical data files (§3)
public/
  admin/          editor SPA, served at /admin
  images/companies/, images/services/   locally stored images
netlify/functions/  serverless functions (§9)
scripts/          check-json.ts, check-reference.ts, check-shows.ts,
                  check-activities.ts, check-services.ts, check-markdown.ts,
                  check-emails.ts, email-samples.ts,
                  check-feeds.ts (post-build),
                  migrate-occurrence-ids.ts, migrate-organizers-venues.ts,
                  migrate-subscribers.ts (one-off),
                  sync-branches.sh, release.sh
tests/            vitest unit tests + fixtures/ (§11)
docs/             feature-guide.md, implementation.md, ics-spec.md,
                  notifications-spec.md (design records)
astro.config.mjs  one dev-server redirect (§12)
netlify.toml      build command, included_files, headers
```

## 3. Data files & schemas

The canonical definition of every data shape.

### Companies — `data/sc-theater-companies.json`

Hand-edited (there's no editor for it). `{ "companies": [<CompanyEntry>] }`.
The single list of **organizers**: companies with their own data files, plus
smaller organizers whose records are filed under Other
([`notifications-spec.md`](notifications-spec.md)).

| Field             | Type                  | Notes                                                                     |
| ----------------- | --------------------- | ------------------------------------------------------------------------- |
| `id`              | `string`              | kebab-case slug, e.g. `"scs"`; permanent (saved choices and links use it) |
| `abvName`         | `string`              | short label: chips, calendar entries, selectors; ≤ 12 chars (warning)     |
| `name`            | `string`              | full name                                                                 |
| `primaryVenue`    | `string?`             | venue code; a session with no venue falls back to it                      |
| `website`         | `string?`             |                                                                           |
| `logo`            | `string?`             | local path, e.g. `/images/companies/scs-logo.png`                         |
| `logoDark`        | `boolean?`            | logo needs a dark card background                                         |
| `logoFill`        | `boolean?`            | logo fills its card                                                       |
| `logoBg`          | `string?`             | hex; the logo image's own background colour, used to fill the whole card  |
| `editors`         | `{email,datasets}[]?` | grants each email the listed dataset keys                                 |
| `adminOnly`       | `boolean?`            | sentinel entries (`admin`, `other`); never organizers                     |
| `filedUnderOther` | `boolean?`            | no data files of its own; its records live in `other-<year>` files        |
| `archived`        | `boolean?`            | excluded from editor access and choices; historical records remain        |
| `major`           | `boolean?`            | offered as a checkbox in subscriptions; has a calendar colour             |
| `majorCode`       | `number?`             | 1, 2, 4, 8…; permanent (a former major keeps it); numbers filtered feeds  |
| `colour`          | `string?`             | majors only, hex                                                          |
| `onCompaniesPage` | `boolean?`            | listed on `/companies`                                                    |

**Sentinels** (`adminOnly: true`):

- `admin` — must be first. Its `editors` are site-wide admins.
- `other` — must be last. Not an organizer: the bucket for the
  `other-<year>` data files of organizers marked `filedUnderOther`.
  Admin-edited only.

**Adding an organizer** (hand edit): add an entry with `id`, `abvName`,
`name`, `website?` and `filedUnderOther: true`. Editors pick it from a list;
they can't create one. **Promoting** one to its own files: remove
`filedUnderOther`, move its records into `<id>-<year>.json` files, keep the
`id`.

**Entry order is display order** in public company filters (no sort). The
editor's selectors (`buildCompanyOptions()` in `api.js`) list companies with
their own files, sorted by `abvName`, then `other`; `filedUnderOther`
organizers aren't in it.

Archived organizers and their records are excluded from editor selection, including
co-productions and linked activities. Their records remain in saved files.

### Venues — `data/sc-theater-venues.json`

Hand-edited. `{ code, name, address?, website? }[]`. Productions refer to a
venue by `code` (`Run.venue`); audition/event sessions by `ActivityDate.venue`,
or give a one-off `location`. Either may add a `room` ("Second Stage"), shown
as "Venue, Room". Codes are permanent.

### Shows — `data/shows/<year>/<company-id>-<year>.json`

One file per company per year: `{ company, year, runs: [<Run>] }`.

#### `Run`

| Field            | Type               | Notes                                                                                                                                        |
| ---------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`             | `string`           | `"run-<timestamp>"`, editor-assigned                                                                                                         |
| `company`        | `string`           | the file's company id (`"other"` for the catch-all file)                                                                                     |
| `showAbv`        | `string`           | chip label; required, ≤ 20 chars                                                                                                             |
| `show`           | `string`           | full title; required                                                                                                                         |
| `description`    | `string?`          | Markdown ([`renderMd`](#formatting--srclibaudition-formatts))                                                                                |
| `genre`          | `Genre[]`          | see [Genre](#genre); older runs store one genre as a string — read it with `toGenres()` (`audition-format.ts`)                               |
| `organizers`     | `string[]?`        | organizer ids, main first — see below                                                                                                        |
| `venue`          | `string`           | venue code; required, must be listed                                                                                                         |
| `room`           | `string?`          | space within the venue                                                                                                                       |
| `price`          | `string`           | e.g. `"$72-$92"`; empty → warning                                                                                                            |
| `discounts`      | `string`           | default; overridable per performance                                                                                                         |
| `infoUrl`        | `string`           | empty → warning                                                                                                                              |
| `ticketsUrl`     | `string`           | default; overridable per performance                                                                                                         |
| `performances`   | `Performance[]`    | kept in date, then time order (the editor sorts on save); empty → warning (run never appears on the calendar)                                |
| `updatedAt`      | `string?`          | ISO 8601; set by the editor on Save when the run changed                                                                                     |
| `silentRemovals` | `SilentRemoval[]?` | performances deleted as data-entry corrections — the digest doesn't announce them; see [Silent removals](#silent-removals-and-cancellations) |

#### `Performance`

`{ id: "perf-<timestamp>", date: "YYYY-MM-DD", time: "HH:MM" (24h), perfType:
"" | Preview | Opening | Closing | Talk-back, discounts, ticketsUrl }` —
non-empty `discounts` / `ticketsUrl` override the run's. `id` is a stable
[occurrence id](#occurrence-ids--srcliboccurrence-idsts).

`getPerformances()` (`src/lib/data.ts`) flattens all runs into a
`PerformanceEvent[]` (each carrying its performance `id`) with run fields
merged and overrides resolved, sorted by date then time. Each carries its
`organizers`, `organizerName`, `organizerLabel`, the venue's display name in
`venue` and its code in `venueCode`.

**Organizers**: a record in a company's own file is organized by that
company; a run may list co-producers in `organizers`. A record in an
`other-<year>` file must list its organizers, main first, and the main one
must be `filedUnderOther`. Auditions and events have exactly one organizer —
`organizers` only under Other, with one id. `recordOrganizerIds()`
([§6](#organizers-and-venues--srcliborganizersts-srclibvenuests)) turns
either into the full list.

### Activities — `data/activities/<year>/<company-id>-activities-<year>.json`

One file per company per year: `{ company, year, activities: [<Activity>] }`.
Auditions and events share one schema.

#### `Activity`

| Field                            | Type                    | Applies to | Notes                                                                                                                                    |
| -------------------------------- | ----------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                             | `string`                | both       | `"activity-<timestamp>"`, editor-assigned                                                                                                |
| `type`                           | `'audition' \| 'event'` | both       | set at creation; immutable                                                                                                               |
| `title`                          | `string?`               | both       | required, except a linked audition: its title is looked up from `productionId` (`activityTitle()`), never stored                         |
| `dates`                          | `ActivityDate[]`        | both       | ordered sessions                                                                                                                         |
| `contact`                        | `ActivityContact?`      | both       | `{ name?, email?, phone? }`                                                                                                              |
| `noticeUrl`                      | `string?`               | both       | primary info link                                                                                                                        |
| `organizers`                     | `string[]?`             | both       | organizer ids, main first — see [Organizers](#run)                                                                                       |
| `closed`                         | `boolean?`              | both       | excluded from upcoming; reversible                                                                                                       |
| `createdAt` / `updatedAt`        | `string`                | both       | ISO 8601 — record history; the digests don't use them ([§10](#10-email-notifications))                                                   |
| `genre`                          | `Genre[]?`              | audition   | not stored when linked: taken from the production (`auditionDetails()`)                                                                  |
| `rehearsalStart` / `openingDate` | `string?`               | audition   | `YYYY-MM-DD`; when linked, `openingDate` isn't stored: it's the production's Opening performance, else its first (`runOpeningDate()`)    |
| `productionUrl`                  | `string?`               | audition   | not stored when linked: the production's `infoUrl`                                                                                       |
| `rolesAvailable`                 | `AuditionRole[]?`       | audition   | hidden publicly when empty                                                                                                               |
| `prep`                           | `AuditionPrep?`         | audition   | `{ acting?, singing?, dance?, bring? }`                                                                                                  |
| `notes`                          | `string?`               | audition   | Markdown                                                                                                                                 |
| `virtualSubmission`              | `boolean?`              | audition   | dates optional; always upcoming until closed                                                                                             |
| `productionId`                   | `string?`               | audition   | a `Run.id` (any year); validated; Production picker                                                                                      |
| `briefDescription`               | `string?`               | event      | collapsed-card blurb                                                                                                                     |
| `description`                    | `string?`               | event      | Markdown, expanded card                                                                                                                  |
| `cost`                           | `string?`               | event      |                                                                                                                                          |
| `registerUrl`                    | `string?`               | event      |                                                                                                                                          |
| `datesByRequest`                 | `boolean?`              | event      | dates optional; shows "On request"; upcoming until closed                                                                                |
| `silentRemovals`                 | `SilentRemoval[]?`      | both       | sessions deleted as data-entry corrections — the digest doesn't announce them; see [Silent removals](#silent-removals-and-cancellations) |

Validation rules (required dates, event contact route, etc.) are in the
[rule reference](#rule-reference); the upcoming rule is in
[§6](#the-upcoming-rule).

#### `ActivityDate`

`{ id: "session-<timestamp>", date: "YYYY-MM-DD", startTime?: "HH:MM",
endTime?: "HH:MM", notes?, venue?, location?: { name, address? }, room? }` —
place is per session: `venue` is a listed venue code; `location` is a one-off
place not in the list (never both). With neither, feeds fall back to the main
organizer's `primaryVenue`. `id` is a stable
[occurrence id](#occurrence-ids--srcliboccurrence-idsts).

#### `AuditionRole`

`{ role, type: 'lead'|'supporting'|'ensemble', gender: 'female'|'male'|'any',
ageRange?, voicePart? (Musical only), description? }`

#### Silent removals and cancellations

The digest compares ids, so a deletion that must not be announced is recorded
in the data in the same commit ([feature guide](feature-guide.md#removing-dates-and-records)).

- **`silentRemovals`** (on a run or activity) — `SilentRemoval[]`, `{ id, date }`:
  performances or sessions deleted as corrections. The digest skips them
  ([§10](#10-email-notifications)). Save drops entries whose date has passed.
- **`data/cancellations.json`** — `{ cancelled: Cancellation[] }`, one per whole
  record deleted with Notify cancellation: `{ kind: 'run' | 'activity', company,
year?, deletedOn, record }`, `record` being the record as last saved. The digest
  treats it as the record with no dates, so it reports "Cancelled" once. Ignored
  if a record with that id exists. Entries are written before the record is
  deleted, replace one with the same id, and are dropped after 30 days.

`getActivities()` (`src/lib/data.ts`) globs every activities file into a
sorted `ActivityEvent[]`: activity + `company` (the file's) + `year` +
`organizerIds`, `organizerName`, `organizerEntries`, and each date's
resolved `place`.

### Services

- `data/sc-theater-service-categories.json` — hand-edited hierarchy.
- `data/sc-theater-services.json` — flat listings, edited via `/admin`.

**Category**: `{ id, label, subcategories: [{ id, label, description? }] }`.
A subcategory's `description`, if set, is its pill text (else `label`).
Listings reference **subcategory ids only**; `check-services.ts` fails the
build on an unknown id, so renaming or removing a subcategory means
updating its listings in the same change.

#### `ServiceListing`

| Field                     | Type             | Notes                                                          |
| ------------------------- | ---------------- | -------------------------------------------------------------- |
| `id`                      | `string`         | `"service-<timestamp>"`                                        |
| `name`                    | `string`         |                                                                |
| `categories`              | `string[]`       | one or more subcategory ids                                    |
| `contact`                 | `ServiceContact` | `{ name?, tel?, email?, address? }`; `tel` or `email` required |
| `photo`                   | `string?`        | under `public/images/services/`                                |
| `url`                     | `string?`        |                                                                |
| `description`             | `string?`        | Markdown                                                       |
| `active`                  | `boolean`        | `false` hides it publicly                                      |
| `createdAt` / `updatedAt` | `string`         | ISO 8601                                                       |

The editor holds `_`-prefixed fields in memory only (e.g. `_photoDataUrl`)
and strips them on save; `check-services.ts` rejects any in the file.

`getServiceCategories()` / `getServices()` (`src/lib/data.ts`) load both
files at build.

### `Genre`

`Drama | Musical | Comedy | Other`, hard-coded. Stored as an array, max 2
(the multi-select drops the oldest on a third pick). Legacy single strings
are coerced to a 1-item array on read.

---

## 4. Data flow

**Build**: `src/lib/data.ts` globs `data/` with `import.meta.glob` and exposes
typed accessors. Pages call them directly; the public site does no client
data fetching.

**Editor writes**: `public/admin/*.js` → `/.netlify/functions/data` (`data.mts`, JSON)
and `upload-image.mjs` (service photos). Both have two modes:

| Mode                                     | Storage                                                      | Auth                                                                                |
| ---------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Production                               | GitHub Contents API — each write is a commit, which rebuilds | Netlify Identity JWT on writes (`context.clientContext.user`, populated by Netlify) |
| `netlify dev` (`NETLIFY_DEV === 'true'`) | working-tree `data/` / `public/images/services/`             | none                                                                                |

Local PUT bodies are byte-identical to what production would commit, so an
unwanted local save is undone with `git checkout`. See
[§12](#12-local-development).

**Save guards** — a save can't break the build, and an old editor tab can't
save:

- **Server check**: every PUT, in both modes, runs `saveErrors()` from
  `src/lib/file-checks.ts` — the same per-file checks as `check-shows`,
  `check-activities` and `check-services` (shape, occurrence ids, the
  `data-rules.ts` rules). A failure is a 422 listing the reasons, and nothing
  is written. Only the cross-file rules are left to the build: ids unique
  across files (they're timestamps, so a clash is near-impossible) and an
  audition's `productionId` existing (a production saved moments earlier
  isn't deployed yet).
- **Editor version**: `/admin/version.json` (`src/pages/admin/version.json.ts`)
  is a hash of `public/admin/`, `src/lib/` and `src/pages/admin/` — editor
  code only, so data saves don't change it. `api.js` remembers it at page
  load and fetches it again when the tab regains focus (showing a "Reload"
  banner if it changed) and before every PUT (refusing the save). If the
  file can't be fetched, nothing is blocked.

**Function reads**: `lib/activities-data.mts` and `lib/company-data.mts`
(email; activities, companies and venues) read `data/` with Node `fs` — `import.meta.glob` is Vite-only and
doesn't work in esbuild-bundled functions. The files reach the bundle via
`[functions].included_files` in `netlify.toml`, so function reads reflect the
last deploy, not live edits.

## 5. The `/admin` SPA

Editors can hand off to each other: `window.openEditor(key, intent)` (in
`index.html`) unmounts the current editor and mounts `key` with `intent` in
its context. The Activities editor's **Add production…** passes
`{ addRun: { company, year, show, organizers, returnTo } }`; the Calendar
editor's `startAddRun()` opens (or creates) that file and starts a new show.
`returnTo` carries the audition as entered so far. After the show is saved,
the Calendar editor offers to go back, passing `{ resumeActivity }`; the
Activities editor's `resumeActivity()` restores the draft, linked and titled.

Both editors ignore a new record nothing has been entered in when deciding
whether there are unsaved changes, and discard it when you move away.

**Delete** is immediate: `deleteRecordFromFile()` (`api.js`) re-reads the file
as saved, removes that one record, and writes it back, so other unsaved edits
aren't published with it. The Calendar editor first refuses to delete a show
that a saved audition's `productionId` points at. For a saved, upcoming record,
`askRemoval()` (`removal-dialog.js`) asks Notify cancellation / Delete without
notification / Keep; Notify first writes the record to `data/cancellations.json`
(`recordCancellation()`, `api.js`). The × on a saved, upcoming performance or
session row asks the same; Delete without notification appends to
`silentRemovals` (`withSilentRemoval()`, `data-rules.ts`), written by Save. Each editor exports
`hasUnsavedChanges()`; `index.html` asks before Home, switching editors, or
closing the tab would discard them.

| File                                          | Role                                                                                                     |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `index.html`                                  | login overlay, dataset hub, routing. On `localhost`, auth is skipped: full admin access.                 |
| `api.js`                                      | `apiFetch` / `apiPut` / `apiUploadImage` / `resolveUserAccess()` / `buildCompanyOptions()`               |
| `calendar.js`, `activities.js`, `services.js` | one ES module per editor, exporting `mount(container, context)` / `unmount()`                            |
| `organizer-picker.js`                         | organizer select (records filed under Other) and co-producer chips (shows only)                          |
| `genre-boxes.js`                              | the genre checkbox row (at most `MAX_GENRES`)                                                            |
| `markdown-editor.js`                          | shared rich-text toolbar and shortcuts                                                                   |
| `help.js`                                     | toolbar Help panel (after Save) (`helpButton()`) and field "?" tips (`helpTip()`); all help text is here |
| `removal-dialog.js`                           | `askRemoval()`: Notify cancellation / Delete without notification / Keep                                 |

**Auth**

- The Identity widget's `APIUrl` is pinned to
  `https://santacruz.theater/.netlify/identity`, so sign-in works from any
  deploy URL (avoids 400s on branch/preview deploys).
- `resolveUserAccess(email, companies)` checks the `admin` sentinel, then
  every `CompanyEntry.editors`, and returns the permitted datasets; the hub
  shows one tile per dataset.
- The widget also loads on `/` (`src/pages/index.astro`) to handle
  `#invite_token` / `#recovery_token` links — the personal Netlify plan can't
  customize email templates to point elsewhere.

**Editor shape** (all three): company/year selector (admins get a company
dropdown) → resizable record sidebar → record form with
Preview/Restore/Delete (Activities adds Close/Reopen) → Save PUTs the whole
file. The Calendar and Activities editors give every new performance or
session row an occurrence id, and backfill missing ones on load
([§6](#occurrence-ids--srcliboccurrence-idsts)). On Save, the Calendar editor
stamps `updatedAt` on runs changed since load, as Activities does for
activities.

**Date and time inputs**

- Date fields are native `<input type="date">` pickers, so they always hold
  `YYYY-MM-DD`. Time _input_ normalization is per-editor (`normalizeTime()`),
  and the Calendar paste panel uses `public/admin/calendar-paste.js` to parse
  and validate all lines before importing any rows. Accepted formats and
  reporting: [feature-guide §9](feature-guide.md#9-editing-conventions).
- `api.js` adds shared behavior to every date input, including ones rendered
  later (document-level listeners):
  - Cmd/Ctrl+C copies `YYYY-MM-DD`.
  - Cmd/Ctrl+V parses pasted text (`parseDateText()`).
  - Cmd/Ctrl+Z undoes the field's last changes from a per-field history
    (Chrome has no native date undo).
  - Safari only: a click anywhere on the field opens the picker, and Esc closes
    it.
- Date-field widths and the focus tint are CSS in `public/admin/index.html`.

## 6. Shared modules — `src/lib`

Pure TypeScript with no Astro or DOM dependency, so the same code runs in
pages (build and client), Netlify functions and the `/admin` editors. Each
module is listed in [§2](#2-repository-layout); this section covers the rules
and helpers that more than one place depends on.

### Serving `src/lib` modules to `/admin`

`src/pages/admin/*.js.ts` routes import a module with `?raw` and pass it to
`browserModuleResponse()` (`src/lib/browser-module.ts`), which transpiles it
with TypeScript's `transpileModule` at build. Any TypeScript syntax works;
type-only imports are dropped. A runtime import of a sibling module
(`./organizers.ts`) is rewritten to `./organizers.js`, so that module needs
its own route too (`data-rules` imports `organizers` and `venues`). Never
hand-maintain a copy under `public/admin/`.

Names imported into a `public/admin/*.js` editor must not collide with its
local declarations. Neither the tests, `astro check` nor the build catches
that, so load each editor in a browser after changing its imports.

### Validation rules

Every record-level rule lives in `src/lib/data-rules.ts`:
`runIssues(run, fileYear, refs)`, `activityIssues(activity, fileYear,
fileCompany, refs)`, `listingIssues(listing)`, each returning `{ errors,
warnings }`. `refs` is `{ companies, venues, runIds? }` — the reference lists
the record is checked against (`runIds` omitted = skip the `productionId`
check).

- **Editors** (`collectIssues()` on Save): errors block; warnings ask "Save
  anyway?" for records changed since load.
- **Check scripts** (`check-shows/activities/services.ts`): errors fail the
  build; warnings print. Their per-file checks live in
  `src/lib/file-checks.ts`, which the save function also runs
  ([§4](#4-data-flow)), so the build and saves can't disagree.

**Change a rule in `data-rules.ts` only**, then update the
[rule reference](#rule-reference) and
[feature-guide §9](feature-guide.md#whats-required).

### Organizers and venues — `src/lib/organizers.ts`, `src/lib/venues.ts`

Pure functions shared by pages, feeds, functions and `/admin`
(`/admin/organizers.js`, `/admin/venues.js`).

- `recordOrganizerIds(fileCompany, organizers)` — a record's organizer ids,
  main first. Use it everywhere a record's organizer is shown or matched;
  never read `company` directly for display ("other" is not an organizer).
- `organizerName()` / `organizerLabel()` — "A & B" / "A / B".
  `organizerEntries()`, `majors()`, `otherOrganizers()`, `allOrganizers()`
  for pickers. `organizerErrors()` is the organizer rule.
- `runPlace(run, venues)` / `sessionPlace(date, venues)` — the venue or
  one-off location as `{ name, address }`, room included.
- `public/admin/organizer-picker.js` is the editors' shared picker: the main
  organizer for records filed under Other, co-producer chips for all.
- Public pages filter on organizers — [§7](#organizer-filtering-on-public-pages).

### Missing details — `/missing-details.json`

`runGaps(run)` / `activityGaps(activity, primaryVenue)` in `data-rules.ts`
list what an upcoming production or open activity lacks: `dates`,
`tickets`, `price`, `info`, `description`, `location`, `time` (an activity date
without a start time). Production gaps and the `time` gap are
also the editor's warnings. `src/pages/missing-details.json.ts` publishes
every record with gaps at build time — `{ generated, records: [{ kind, id,
title, organizers, file, firstDate?, missing }] }` — for the external
alerting agent (not part of this repo). Change the gap rules in
`data-rules.ts` only.

### Occurrence ids — `src/lib/occurrence-ids.ts`

Every `Performance` (`perf-<epoch-ms>`) and `ActivityDate`
(`session-<epoch-ms>`) has a persisted id. It never changes when the row's
date or time is edited, and it is the identity behind calendar feed UIDs
([`ics-spec.md`](ics-spec.md)). Ids are never derived from date, time or
array position.

- `createIdGenerator(prefix)` is monotonic within one generator. If the clock
  hasn't moved past the last id issued, it uses `last + 1`, so the pattern
  generator and paste importer can create many rows at once.
- `ensurePerformanceIds()` / `ensureSessionIds()` add ids only to rows
  without one, placing `id` first in the object.
  - The editors call them on load, **before** taking snapshots, so backfilled
    ids don't mark the file dirty or bump `updatedAt` (the calendar feeds'
    `LAST-MODIFIED`). The ids are written on the next real save.
  - `scripts/migrate-occurrence-ids.ts` (`npx tsx …`) applies the same helpers
    to every data file. It never touches `updatedAt`, keeps each file's
    trailing-newline style, and is idempotent.
- `check-shows.ts` / `check-activities.ts` fail the build on a missing,
  malformed or duplicate id ([§11](#11-validation-scripts)).

### Formatting — `src/lib/audition-format.ts`

Pure functions, no Astro/DOM dependency: `fmt12`, `fmtTimeRange`,
`fmtFullDate`, `fmtShortDate`, `fmtAudDateRange`, `rolesSum`, and
**`renderMd`** — HTML-escapes, then renders bold, italic,
`[text](https://url)` links, and `-` bullet lists. The only Markdown
renderer; don't add others. **`mdToPlain`** is its plain-text counterpart
for the calendar feeds: it removes emphasis markers, keeps only a link's
text (calendar apps would show raw URLs in full), and writes bullets as
`• item`. Change the two together.

| Consumer                                                           | How it gets the module                                                         |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `events.astro`, `services.astro`, `calendar.astro` (client script) | direct import                                                                  |
| email functions (`netlify/functions/`)                             | esbuild bundle                                                                 |
| `activities.js`, `calendar.js`, `services.js` (Preview)            | `/admin/audition-format.js`, served by `src/pages/admin/audition-format.js.ts` |

### The "upcoming" rule

- `closed` → never upcoming.
- Virtual audition, or `datesByRequest` event, with no dates → upcoming.
- Otherwise → latest `dates[].date` ≥ today.

Implemented in **three places that must agree**: the `/events` client filter
(`src/pages/events.astro`), `isUpcomingActivity()` in `src/lib/data-rules.ts`
(emails and the digests' change detection), and the editor Preview.

**Today** is always the Santa Cruz date: `todayIso()` in
`src/lib/data-rules.ts` (builds, functions, emails, the editors). The
`/events`, `/productions` and `/calendar` page scripts can't import it and
compute the same date inline
(`toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })`), so
a listing is upcoming everywhere until midnight in Santa Cruz.

## 7. Display — pages, previews and emails

Every record type has one shared module for what a card shows, so the public
page, the editor Preview and the email can't drift. What each view shows is in
[feature-guide §2](feature-guide.md#2-productions) and
[§3](feature-guide.md#3-auditions--events). A change to what a card shows must
be checked in all four rendering paths:

| Path           | Productions                           | Activities                                             |
| -------------- | ------------------------------------- | ------------------------------------------------------ |
| Public page    | `productions.astro`, `calendar.astro` | `events.astro` (the `?id=` deep link is the same HTML) |
| Editor Preview | `calendar.js`                         | `openPreview()` in `activities.js`                     |
| Digest email   | `productionCard()`                    | `activityCard()`                                       |
| Welcome email  | production line                       | `activityLine()`                                       |

The email functions are in `netlify/functions/lib/email-template.mts`. The
per-session **Add to my calendar** links and **Download all dates** exist only
on the web pages; they open a dialog the Preview and emails don't have.

### Production display — `src/lib/production-view.ts`

The shared pieces of [How a production is displayed](feature-guide.md#how-a-production-is-displayed):

- **Pips**: `GENRE_COLOURS`, `PERF_TYPE_COLOURS` and `CHANGE_COLOURS` are the only colour definitions; `genrePipHtml()` / `perfTypePipHtml()` (and the email template's inline-styled equivalents) read them.
- **Record body**: `recordDetailHtml(run, { withAdd })` renders the description, performances, discounts and links. `/productions` passes `withAdd: true`; the editor Preview omits it. `PRODUCTION_VIEW_CSS` styles it (and `PILL_CSS` the pills) in both places.
- **Email**: `cutDescription()` caps a Markdown description at about 600 characters at a line break or sentence end, never inside bold, italic or a link. `fmtPerfTime()` writes "7pm" / "7:30pm".
- **Consumers**: `productions.astro`, `events.astro`, `calendar.astro` (card pills), the email template (direct imports); `calendar.js` and `activities.js` Previews (`/admin/production-view.js`, served by `src/pages/admin/production-view.js.ts`).

### Activity display — `src/lib/activity-view.ts`

Shared pieces of [How an audition or event is displayed](feature-guide.md#how-an-audition-or-event-is-displayed), following the `production-view.ts` pattern:

- **Pips**: `activityPipsHtml()` (type, Virtual, then genre for auditions) and `activityStatusPipHtml()` (Closed/Past, web and Preview only) read `ACTIVITY_COLOURS` and the genre colours in `production-view.ts`; the email template uses inline-styled equivalents. The email never shows Closed.
- **Card body**: `activityDetailHtml(activity, { organizers, withAdd, eventId, noDatesNote })` renders the expanded card for `events.astro` (`withAdd: true`) and the Activities Preview (`/admin/activity-view.js`, served by `src/pages/admin/activity-view.js.ts`). The event description comes first, full width, with no heading. Roles render as Role, Type, Age (and Voice) with each description in a full-width row beneath, so the table never exceeds its column. `ACTIVITY_VIEW_CSS` styles it in both places; `VIRTUAL_NOTE` is the one wording for a virtual submission.
- **Summary**: `activityMetaText()` and `activityRangeText()` build the collapsed card's meta line and date range, and the email's.
- **Email**: `activityCard()` and the welcome email's `activityLine()` use the pips and one link to `/events?id=`; no Register button. Cancelled is red, registration open amber, the rest blue (`activityChangeColour()`).
- **Layout**: `.detail-grid` is a two-column grid with an optional right column (roles for auditions, the organizer for events); it collapses to one column when that is absent (e.g. a virtual audition with no roles). The Preview uses the same markup and CSS.

### Organizer filtering on public pages

Cards on `/events` and `/productions` carry `data-organizers="<id> <id>…"`
(from `recordOrganizerIds()`), never the data file's company. The client
filters match on it:

- `?company=<organizer id>` keeps cards naming that organizer, for any id in
  `allOrganizers()` (the page embeds their names as `data-names` on the
  Company select). An unknown id is ignored; an organizer outside the
  dropdown gets its own option. Changing the select rewrites the address with
  `history.replaceState`.
- `/events`' Company dropdown lists every organizer with a listing.
- `/productions`' **Other** keeps cards with any organizer who isn't a major
  (`data-majors` on the select). Its address is `?company=other` (`other` is
  never an organizer id).

### `/productions` and the page bar — `src/components/PageBar.astro`

`/productions` (`src/pages/productions.astro`) lists runs that have
performances, with the full schedule: index, filter, `?id=` deep link and
`?company=`, like `/events`. It is deliberately not in `SiteNav`'s links. It is
the page link in performance events, the calendar's **All dates** link, a quiet
home-page link (`/`), and the link on email cards.

- Its script reads `?company=`, `?window=3`, `?show=all`, and `?past=1`, and
  renders the header (a single organizer's logo, built as on its `/companies`
  card, with the nothing-to-list note beside it) from data attributes on
  `.runs-page`.
- **Default list**: build output renders runs with at least one performance
  today or later in Santa Cruz local date. The page script applies the
  three-month window only when `?window=3` is present; the home-page **Upcoming
  shows** link uses this parameter. Company links show all upcoming runs.
  Past runs are added from a `<template>` when `?past=1` is active. The
  three-month window uses `runHasUpcomingWindowPerformance()` in
  `src/lib/data-rules.ts`.
- **Page bar**: the dark bar under the nav, styled like the calendar's: just
  the title (`#page-bar-title`, the page's `h1`). It also styles `.page-intro`
  (description and `.page-count`) under the bar. Pages offset their content by
  `--nav-h` + `--page-bar-h`. The page script updates the title for `?window=3`,
  `?past=1`, and company views; the `?id=` deep link hides the intro and retitles
  the bar.

## 8. Calendar feeds

Static iCalendar (RFC 5545) files, generated at build time and served by
Netlify's CDN, which handles ETag/304. There's no function and no
calendar-service API. The design and its rationale are in
[`ics-spec.md`](ics-spec.md).

| File                             | Contents                              | Use          |
| -------------------------------- | ------------------------------------- | ------------ |
| `/productions.ics`               | all performances                      | subscription |
| `/productions/selection/{n}.ics` | performances without some majors      | subscription |
| `/activities.ics`                | sessions of all auditions and events  | subscription |
| `/auditions.ics`                 | audition sessions only                | subscription |
| `/activities/{id}.ics`           | one activity's sessions ("all dates") | download     |
| `/performances/{id}.ics`         | one performance                       | download     |
| `/sessions/{id}.ics`             | one activity session                  | download     |

`{id}` is the bare epoch from the record's or occurrence's id, with the
prefix stripped. `{n}` is the sum of the left-out majors' permanent
`majorCode`s (`selectionFeedPath()`); `selectionMasks()` publishes every
combination of the codes ever assigned, so a number keeps its meaning and is
never withdrawn. A production stays in a selection feed if any of its
organizers is included, so non-majors are always in.

### Model — `src/lib/calendar-model.ts`

Pure: turns runs and activities into `CalendarEvent`s, and `buildFeeds()`
groups them into the feeds above.

- **Window**: subscriptions keep events from 12 months before the build
  onward (`HISTORY_MONTHS`). Download files aren't windowed.
- **`Feed.subscribable`**: true only for the subscriptions.
  `ics.ts` adds the refresh hints (`REFRESH-INTERVAL`, `X-PUBLISHED-TTL`)
  only to those. Download files use `<id>.copy@santacruz.theater` UIDs, so
  iOS adds them instead of opening the subscribed event.
- **Closed and undated activities**: a closed activity publishes no events.
  Its `activities/{id}.ics` exists but is empty, and it has no session
  files. Undated sessions are skipped.
- **Event fields**:
  - UID: `{occurrence id}@santacruz.theater`.
  - Times: wall-clock America/Los_Angeles. With no end time, an event
    lasts 2 hours.
  - Location: the venue code (or a session's one-off location) resolved by
    `runPlace()` / `sessionPlace()`, room included. Sessions with neither
    fall back to the main organizer's `primaryVenue`.
  - Page link: `/productions?id=` or `/events?id=`. It appears only as the
    description's last line. There's no `URL` property, which Apple would
    show as a second, duplicate link.
  - Description: plain text, via `mdToPlain`. It contains no third-party
    URLs; it ends with one short `Details & tickets: …/productions?id=` (or
    `Details: …`) line pointing at our page. The dialog's Google add-event
    link turns that line into a real link, since Google renders HTML there.

### Serializer and endpoint

- **`src/lib/ics.ts`** is a hand-written serializer. It escapes text, folds
  lines at 75 octets (never inside a UTF-8 sequence), uses CRLF and a fixed
  America/Los_Angeles `VTIMEZONE`, and orders events by start, then UID.
  - `DTSTAMP` / `LAST-MODIFIED` come from the record's `updatedAt`, or from
    a run's id timestamp if it has none. They are **never** the build time.
  - As a result, unchanged data produces byte-identical files, and calendar
    apps see no phantom changes.
- **`src/pages/[...feed].ics.ts`** is a single catch-all static endpoint that
  writes every feed. `netlify.toml` sets
  `Content-Type: text/calendar; charset=utf-8` for `/*.ics`.

### Add to my calendar — `src/components/AddToCalendar.astro`

A single native `<dialog>` per page, with three modes chosen by the trigger's
attribute.

- **Subscribe**: `data-ics-feed` + `data-ics-name`; `data-ics-choices`
  (a JSON list of `{label, feed, name}`) + `data-ics-choice-label` for a
  picker; or `data-ics-majors` (a JSON list of `{code, label, name}`) for
  a checkbox per major, all ticked, which picks the selection feed. It shows a `webcal://` link, Google's
  `calendar.google.com/calendar/r?cid=<webcal URL>` link, and a copyable
  `https` URL.
- **One event**: `data-ics-event="performances/{id}"` or
  `"sessions/{id}"`.
  - The dialog fetches that event's own `.ics` file and parses it (a small
    reader for this exact format) to show the summary, date and location.
  - It builds Google's add-event link
    (`calendar/render?action=TEMPLATE&…&ctz=America/Los_Angeles`) from the
    same file, so the event details are defined in one place: the model.
  - **Apple / Outlook** downloads the file.
- **All dates**: `data-ics-download="activities/{id}"` + `data-ics-name`.
  It lists the file's dates and offers a download only.
- **Shared behaviour**:
  - Clicks are delegated from `document`, so triggers in client-rendered
    markup (the calendar's performance cards) work.
  - URLs come from `location.origin`, so branch deploys use their own
    files.
  - Subscription names come from `FEED_NAMES` in `calendar-model.ts`.
- **Usage tracking**: each action sends a Plausible custom event. Plausible
  loads only in production builds (`BaseHead.astro`), and the call is a
  no-op where it isn't loaded.
  - `Calendar subscribe` — props `calendar` (feed name) and `app`
    (`Apple / Outlook`, `Google`, `Copy link`);
  - `Calendar add event` — props `event` (summary) and `app`;
  - `Calendar download all dates` — props `activity` and `app`.

  These measure interest, not subscribers. The feeds are static files, and
  Google and Outlook.com fetch them once on behalf of all their users, so
  subscribers can't be counted reliably. To see the events in Plausible,
  each event name must be added as a custom-event goal in the dashboard.

### Placements

- **`calendar.astro`**:
  - a bar button with the majors' checkboxes, hidden unless
    `body.drill-mode` (month / week view);
  - per-card **All dates** / **Add to my calendar** links. These need
    `PerformanceEvent.id`.
- **`events.astro`**:
  - the filter row's button, with the Include picker;
  - a per-session-row button for open activities, which the client script
    hides for past dates;
  - **Download all dates** in the links row for open activities with two
    or more dated sessions.
- **`productions.astro`**: the bar button with the majors' checkboxes (as
  on `/calendar`), and a per-performance-row button, hidden for past rows.

### Checks

- Unit tests (`tests/calendar-model.test.ts`, `tests/ics.test.ts`) run on
  fixtures and parse the output with `ical.js`, including daylight-saving
  boundaries.
- `scripts/check-feeds.ts` runs after `astro build` and checks every real
  feed in `dist/` the same way ([§11](#11-validation-scripts)).

## 9. Netlify functions

New functions use the **v2 interface** (`export default async (req: Request)
=> …` + `export const config`). `data.mts` keeps the legacy `handler` style
(it's TypeScript so it can import the shared checks); it isn't being
migrated proactively.

| Function                     | Purpose                                                      |
| ---------------------------- | ------------------------------------------------------------ |
| `data.mts`                   | data read/write — two modes, save check ([§4](#4-data-flow)) |
| `upload-image.mjs`           | service photo upload — same two modes                        |
| `fetch-page.mjs`             | page-fetch proxy (unused by current editors)                 |
| `subscribe.mts`              | subscribe + welcome email ([§10](#10-email-notifications))   |
| `preferences.mts`            | read/change a subscriber's choices; send a manage link       |
| `send-digest.mts`            | scheduled trigger for the nightly digest                     |
| `send-digest-background.mts` | the nightly digests for both lists                           |
| `lib/digest.mts`             | digest logic: snapshots, broadcasts, individual sends        |
| `lib/subscriptions.mts`      | choices ↔ tags/metadata; welcome and manage-link emails      |
| `lib/buttondown.mts`         | Buttondown API client                                        |
| `lib/email-template.mts`     | inline-styled digest, welcome and manage-link HTML           |
| `lib/activities-data.mts`    | fs-based activity loading                                    |
| `lib/shows-data.mts`         | fs-based production loading; email card shape                |
| `lib/company-data.mts`       | fs-based company/organizer and venue lists                   |
| `lib/site.mts`               | site URL; Santa Cruz "today"                                 |

## 10. Email notifications

Two lists, delivered by **Buttondown** (subscribers, unsubscribe, delivery):
**Performance updates** and **Audition & event notices**. A list is a
Buttondown tag. Subscribers are added as `type: "regular"` — no double
opt-in. The design record is `docs/notifications-spec.md`.

### Lists — `src/lib/email-lists.ts`

The one definition of the lists (id, tag, label, description), read by the
pages, functions, digests and migration. Two more pieces of subscriber
state:

- tag `performances-selected` — on Performance updates subscribers who left
  out any majors; they get individual copies instead of the broadcast.
- metadata `excluded_majors` — those majors' company ids, comma-separated.

`tagsFor()` / `listsFromTags()` convert between lists and tags. Tags the
system doesn't manage (`MANAGED_TAGS`) are kept when choices change.

### Change detection — `src/lib/notice-rules.ts`

Pure functions, unit-tested (`tests/notice-rules.test.ts`). Each record gets
a **print** of its significant fields:

| List               | Print                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------- |
| Productions        | upcoming performances (id → date time), venue code + room, whether a tickets link exists |
| Auditions & events | upcoming sessions (id → date time), each session's place, closed, registration link      |

`classify()` compares tonight's prints with the snapshot of what was last
emailed:

- **New**: listable now (upcoming; for activities, `isUpcomingActivity()`)
  and not listable or unknown before — so a production saved before its
  dates is announced when its dates arrive.
- **Changed**, by occurrence id: venue or location changed, tickets link
  appeared ("Tickets now on sale"), registration link appeared ("Registration
  open"), reopened, and dates:

  |                                  | Productions                                                                                 | Auditions & events    |
  | -------------------------------- | ------------------------------------------------------------------------------------------- | --------------------- |
  | Added                            | "N dates added"                                                                             | "N sessions modified" |
  | Removed, not in `silentRemovals` | "N dates cancelled"                                                                         | "N sessions modified" |
  | Time changed only                | silent — the card shows no times                                                            | "N sessions modified" |
  | Date changed                     | "Dates changed" if the first or last upcoming date changed and no add/cancel pip reports it | "N sessions modified" |

  For activities, `activityChangeLabels()` merges all session changes into one
  pip, N being the total of added, cancelled and changed sessions.

  Ids in the record's `silentRemovals` are skipped (including for "Cancelled"),
  and a production's old range excludes them.

- **Cancelled**: a record that was listable and has lost all its remaining
  dates, labelled "Cancelled" (`all: true` on the removal). Its card is the
  red pip, title and organizer only, with no link. A record deleted with
  Notify cancellation comes from `data/cancellations.json`
  ([§3](#silent-removals-and-cancellations)). When dates are added back it is
  announced as new. An activity that closes sends nothing.
- **Session rows**: an activity card with session changes lists the affected
  sessions under **Added**, **Cancelled** (date and time, struck through) and
  **Updated** (as they now stand), up to 3 each. Other cards list all sessions.
- A past date dropping off, and every other field (description, price,
  contact, wording), never sends email. `createdAt` / `updatedAt` aren't
  used.

### Data access — `lib/activities-data.mts`, `lib/shows-data.mts`, `lib/company-data.mts`

The only places functions read data (via `fs` — [§4](#4-data-flow)).
`loadAllActivities()` resolves titles, organizer names and places;
`isUpcoming()` is `isUpcomingActivity()` from `src/lib/data-rules.ts`.
`loadRuns()` reads every shows file; `digestProduction()` shapes a run for an
email card or welcome row — the fields in the feature guide's [How a
production is displayed](feature-guide.md#how-a-production-is-displayed),
over upcoming performances only; `includesProduction()` keeps a
production for a subscriber when any of its organizers isn't excluded (as
the selection feeds). Don't duplicate these or reintroduce GitHub API reads.

### Buttondown client — `lib/buttondown.mts`

Subscribers (create — `null` when the address exists — get, update, list by
tag), tag ids by name (email filters take ids, not names), create email,
send an email to one subscriber. Creating or updating a subscriber first
creates any of its tags that don't exist yet, with a colour — Buttondown
requires one, and a tag it auto-creates from an unseen name on a subscriber
is colourless and missing from the dashboard's tag list. Buttondown documents only one per-endpoint
limit (creating subscribers, 100 an hour) and no rate-limit headers; a 429
is retried after a pause.

### Subscribe — `subscribe.mts`

- Accepts `{ email, lists, excluded }`; `lists` defaults to
  `["auditions-events"]`.
- New address: creates the subscriber with its tags and metadata, then
  `context.waitUntil()` sends the **welcome email** (`sendWelcome()` in
  `lib/subscriptions.mts`) — one email with a section per list chosen:
  upcoming productions as a compact list of rows (less any excluded majors), and
  upcoming auditions and events as cards. Result pings
  `SUBSCRIBE_HEALTHCHECK_URL` (or `/fail`).
- Existing address (subscribed or not): emails it a link to its choices.
- The reply is the same in both cases, so it never says whether an address
  is subscribed.

One-off emails are created with `status: "transactional"` and sent with
`POST /v1/subscribers/{id}/emails/{email_id}`.

### Preferences — `preferences.mts`

Backs `/subscribe/manage`. The subscriber id (`?s=`) is the bearer token —
the same one Buttondown's unsubscribe link carries.

- `GET ?s=` → `{ email, lists, excluded }` (no lists when unsubscribed).
- `POST { action: "update", s, lists, excluded }` — `lists` must not be
  empty; resubscribes an unsubscribed address.
- `POST { action: "unsubscribe", s }`.
- `POST { action: "send-link", email }` — emails the address its link if
  it's on file; same reply either way.

### Nightly digest — `send-digest.mts` → `send-digest-background.mts`

`send-digest.mts` is scheduled (`0 2 * * *`, 02:00 UTC — the previous
evening in Santa Cruz) and only POSTs to `send-digest-background` with the
`DIGEST_SECRET` header: scheduled functions are limited to 30 seconds. The
background function (15 minutes; Netlify retries twice on error) runs
`runDigest()` in `lib/digest.mts`. "Today" is the Santa Cruz date
(`todayIso()`, [§6](#the-upcoming-rule)).

For each list:

1. Read `snapshot/<list>` from Blob store `email-digests`. **Missing** →
   save tonight's prints and send nothing (no burst at go-live).
2. Classify against it. Nothing new or changed → save the snapshot.
3. **Audition & event notices**: one broadcast to the `auditions-events`
   tag. Sections: New auditions, New events, Updates.
4. **Performance updates**: one broadcast to `performances` and not
   `performances-selected`. Then each `performances-selected` subscriber is
   grouped by their exclusions; each group with anything left gets one
   created email, sent to each member individually. Sections: New
   productions, Updates; "1 date added" shows only the added dates; "Tickets
   on sale" adds a Get tickets button.
5. Save the snapshot.

**Retries**: `run/<date>` records each list's broadcast id, each group's
email id, the subscribers sent to (saved after each send), and `done`. A
retry skips all of them; at worst it repeats the one individual send whose
save failed. The snapshot is saved only once a list's sends are complete.

**Footer**: "Change your choices" (`/subscribe/manage?s={{ subscriber.id }}`)
and "Unsubscribe from everything" (`{{ unsubscribe_url }}`) — Buttondown
template variables, filled per recipient. A copy leaving out majors names
them.

`EMAIL_DIGEST_DRY_RUN=true` sends nothing. It logs what would be sent and
who to (individual copies list up to 20 addresses), and saves each broadcast
as a Buttondown **draft** with its real filters, so the audience can be
checked in Buttondown before anything goes out. It saves no run record and
no snapshot updates, but it does seed a missing snapshot (seeding sends
nothing). `DIGEST_HEALTHCHECK_URL` is pinged after each successful run.

**Deploys** (`lib/site.mts`, from the function's `context.deploy.context`):

- Blobs are site-wide, so only production uses the `email-digests` store;
  every other deploy gets its own (`email-digests-branch-deploy` for the
  `dev` deploy). Testing never touches production's snapshots.
- Email links use `https://santacruz.theater` on production and the
  request's own origin elsewhere, so emails sent from the `dev` deploy link
  back to it. `subscribe` and `preferences` do the same.
- The log's first line names the store and link address.
- Buttondown is shared, though: a non-dry run on any deploy sends to real
  subscribers on the list's tag. Keep `EMAIL_DIGEST_DRY_RUN=true` on the
  `dev` deploy except for a deliberate test (and before step 2 of Go-live
  only test addresses carry the new tags).

**Why Blob credentials are explicit**: `getStore()` is given
`NETLIFY_SITE_ID` + `NETLIFY_TOKEN` rather than relying on injected context.

### Go-live

1. Set `DIGEST_SECRET` (any long random string).
2. Tag existing subscribers with `scripts/migrate-subscribers.ts` (needs
   `BUTTONDOWN_API_KEY`). On its own it reports; with `--apply` it tags
   everyone not on a list `auditions-events`. Safe to re-run.
3. Run the background function once by hand (below) to seed both
   snapshots.

**Buttondown settings** (in its dashboard, not in code): the plan must
include tags — on one without them, the API accepts tag names on
subscribers but silently drops them. **Portal** is off, so Buttondown's
footer doesn't add its own subscription-management page link alongside our
"Change your choices"; any other Buttondown footer element is hidden with
custom CSS under Settings → Email.

### Testing the digest

```bash
# Run it now (dry run if EMAIL_DIGEST_DRY_RUN=true on that deploy)
curl -X POST -H "x-digest-secret: $DIGEST_SECRET" \
  https://santacruz.theater/.netlify/functions/send-digest-background

# Inspect / reset stored state (the dev deploy's store: email-digests-branch-deploy)
netlify blobs:list email-digests
netlify blobs:get email-digests snapshot/performances
netlify blobs:delete email-digests snapshot/performances   # next run re-seeds, sends nothing
netlify blobs:delete email-digests run/2026-10-20          # let today's run send again

# Logs
netlify functions:log send-digest-background --live
```

Healthcheck: 24h period, ~2h grace. It pings on every successful run, so a
missing ping always means a problem.

| Symptom                           | Likely cause                                         |
| --------------------------------- | ---------------------------------------------------- |
| `missing or wrong secret` in logs | `DIGEST_SECRET` not set, or differs between deploys  |
| `MissingBlobsEnvironmentError`    | `NETLIFY_SITE_ID` / `NETLIFY_TOKEN` not set          |
| `missing BUTTONDOWN_API_KEY`      | key not set or not yet deployed                      |
| Buttondown 401                    | API key invalid/revoked                              |
| Buttondown 429 after retries      | rate limited; the next run resumes from `run/<date>` |
| No healthcheck ping on success    | `DIGEST_HEALTHCHECK_URL` not set                     |
| Same notices in two digests       | snapshot write failed after sending — check logs     |

## 11. Validation scripts

`npm run check` (first step of `npm run build`) runs:

- `check-json.ts` — JSON syntax.
- `check-reference.ts` — the companies/organizers and venue lists (below).
- `check-shows.ts`, `check-activities.ts`, `check-services.ts` — the shared
  rules below plus structural checks. `check-activities.ts` also lists
  one-off session locations as warnings with their activity and session identifiers.
  `check-shows.ts` also checks `data/cancellations.json` (`cancellationsFileCheck()`).
- `check-markdown.ts` — `renderMd` regression cases.
- `check-emails.ts` — renders every email from the live data
  (`email-samples.ts`: all upcoming records as new, update cards carrying each
  change kind, and synthetic edge cases — long title, long description, 30 dates,
  empty welcome). It fails on leftover values ("undefined", "NaN"), `<style>` or
  `<script>`, unbalanced tags, a body not capped at 580px, a link that isn't
  absolute or a Buttondown token, an unknown `{{ }}` token, or a size over
  ~100 KB (Gmail clips it). It doesn't check how an email looks:
  `npx tsx scripts/email-samples.ts <dir>` writes each as an HTML file to open
  at 580px.
- `vitest run` — unit tests in `tests/`. They run against fixture data in
  `tests/fixtures/`, never live `data/`, so an editor save can't break them.

All checks run even if an earlier check fails; any failure makes the command fail.
Malformed records can prevent checks that depend on their structure.

After `astro build`, `npm run build` also runs `check-feeds.ts`. It parses
every generated `dist/**/*.ics` with `ical.js` and fails on:

- a parse error;
- a line over 75 octets, or a line ending that isn't CRLF;
- a missing required property;
- a duplicate UID within a feed;
- an event that ends before it starts.

This validates real data on every deploy, which the fixture-based tests
can't.

Last, `warn-home-cards.ts` estimates how many lines each home-page card
description wraps to on a narrow (~320px) phone, from its character count (a
`<br>` starts a new line), and prints a warning if one could exceed 5. Cards
grow to fit their text, so this only flags cards getting tall; it never fails
the build.

Errors fail the build; warnings print.

### Rule reference

**Shared rules** (`src/lib/data-rules.ts`), identical in editor and build.
_Error_: blocks Save / fails build. _Warning_: "Save anyway?" (changed
records only) / printed. The one exception is `sameDayWarnings()`: an editor-only
warning, so the build doesn't repeat it for every legitimate matinee and evening
pair.

| Record          | Rule                                                                                                                                                                                                    | Level   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Run or activity | more than one performance or session on a day (editors only; not for finished records) — lists the day and times                                                                                        | warning |
| Run             | `show` non-blank                                                                                                                                                                                        | error   |
| Run             | `showAbv` non-blank, ≤ 20 chars (`SHOW_ABV_MAX`)                                                                                                                                                        | error   |
| Run             | `venue` non-blank and a listed venue code                                                                                                                                                               | error   |
| Both            | organizers listed exist (not sentinels), no repeats; `other` records name ≥ 1, main `filedUnderOther`; own-file records don't repeat their company; auditions/events name at most one, only under Other | error   |
| Run             | each performance: real `YYYY-MM-DD` within file year ± 1; `time` `HH:MM` 00:00–23:59                                                                                                                    | error   |
| Run             | earliest performance in the file's year                                                                                                                                                                 | error   |
| Run             | `price`, `infoUrl`, `description` non-blank; a tickets link (run or performance)                                                                                                                        | warning |
| Run             | at least one performance                                                                                                                                                                                | warning |
| Activity        | `title` non-blank, unless an audition with a `productionId` (which must not store one, nor `genre`, `openingDate` or `productionUrl`)                                                                   | error   |
| Activity        | at least one date, unless audition + `virtualSubmission` or event + `datesByRequest`                                                                                                                    | error   |
| Activity        | each date row: `date` as above; `startTime` valid if present; `endTime` valid if present, and only with a `startTime`                                                                                   | error   |
| Activity        | each date row's `venue`, if set, is a listed venue code                                                                                                                                                 | error   |
| Activity        | earliest date in the file's year                                                                                                                                                                        | error   |
| Activity        | every date row has a `startTime` (blank → warning; also the `time` gap)                                                                                                                                 | warning |
| Audition        | `rehearsalStart` / `openingDate` real `YYYY-MM-DD` if present                                                                                                                                           | error   |
| Audition        | `productionId`, if set, is an existing run id                                                                                                                                                           | error   |
| Audition        | has a `productionId` (a season-wide audition may not)                                                                                                                                                   | warning |
| Event           | one of `contact.email`, `contact.phone`, `noticeUrl`, `registerUrl`, or a named organizer's `website`                                                                                                   | error   |
| Listing         | `name` non-blank                                                                                                                                                                                        | error   |
| Listing         | at least one category                                                                                                                                                                                   | error   |
| Listing         | `contact.tel` or `contact.email`                                                                                                                                                                        | error   |

- The editor drops blank activity date rows (no date, no start time) before
  checking, matching what it saves.
- **Historic runs** (last performance before today, via `todayIso()`) skip
  warnings — in `runIssues()` and `check-shows.ts`'s ordering
  warning. Errors still apply. A run with no performances isn't historic.

**Structural checks** (scripts only; editors guarantee these by
construction):

- `check-reference.ts` — venue codes unique, names present; company ids
  kebab-case and unique; `admin` first, `other` last; `abvName` present (≤ 12
  warning); `primaryVenue` a listed code; sentinels aren't majors, Other or
  on `/companies`; `filedUnderOther` organizers have no data files or
  editors and aren't majors; `majorCode` a unique power of two; majors have
  a `majorCode` and hex `colour`; only majors have a `colour`.
- `check-shows.ts` — field types; `company` is a known id and matches the
  file's; `organizers` an array of strings; genres valid, ≤ 2
  (`MAX_GENRES`, after legacy coercion); `perfType` valid; run ids unique
  across files; performance `id` is `perf-<timestamp>` and unique across
  files; `updatedAt` ISO 8601 if present. Warns on out-of-order performances (not for historic runs).
- `check-activities.ts` — field types; `id` format; session `id` is
  `session-<timestamp>` and unique across files; a session has a `venue` or
  a one-off `location`, not both; `type` valid; genres, role `type`/`gender`
  valid; booleans; ISO 8601 timestamps; no audition-only fields on events or
  vice versa; no leftover `organizerName` / `organizerUrl`.
- `check-services.ts` — field types; `id` format and uniqueness; every
  category is a known subcategory id; `active` boolean; ISO 8601 timestamps;
  no `_`-prefixed fields.

## 12. Local development

- `npm run dev` = `netlify dev` (localhost:8888): Astro plus real functions,
  so `/admin` works fully offline.
- For browser input tests, use the Netlify URL printed at startup and verify
  that it serves this workspace. Check for port conflicts before starting it.
  The local editor bypasses sign-in; Save writes to local `data/`. Use unsaved
  changes and discard them after testing. Close test tabs and stop servers
  started for the test.
- `npx astro dev` gives a lighter server without functions — the editor
  can't load or save there.
- Under `netlify dev`, `data.mts` / `upload-image.mjs` use local-filesystem
  mode ([§4](#4-data-flow)).
- `astro.config.mjs` has one Vite plugin: redirect `/admin` → `/admin/`.
  Without it the dev server serves `index.html` at `/admin`, breaking the
  SPA's relative `import './api.js'`. (Production's pretty-URL redirect
  already does this.)
- To test the real deployed path (Identity login, commits, rebuild), push a
  branch and use its branch-deploy URL.

## 13. Environment variables

Set in Netlify → Site configuration → Environment variables.

| Variable                    | Req. | Used by                        | Purpose                                                |
| --------------------------- | ---- | ------------------------------ | ------------------------------------------------------ |
| `GITHUB_TOKEN`              | yes  | `data.mts`, `upload-image.mjs` | fine-grained PAT, Contents read/write                  |
| `GITHUB_OWNER`              | yes  | same                           | repo owner                                             |
| `GITHUB_REPO`               | yes  | same                           | repo name                                              |
| `GITHUB_BRANCH`             | no   | same                           | commit branch (default `main`)                         |
| `BUTTONDOWN_API_KEY`        | yes  | email functions                | Buttondown API key                                     |
| `DIGEST_SECRET`             | yes  | `send-digest*.mts`             | shared secret: trigger → background digest             |
| `NETLIFY_SITE_ID`           | yes  | `send-digest-background.mts`   | Blobs access                                           |
| `NETLIFY_TOKEN`             | yes  | `send-digest-background.mts`   | Blobs access                                           |
| `EMAIL_DIGEST_DRY_RUN`      | no   | `send-digest-background.mts`   | `true` → log and save drafts; send nothing             |
| `DIGEST_HEALTHCHECK_URL`    | no   | `send-digest-background.mts`   | pinged on every successful run                         |
| `SUBSCRIBE_HEALTHCHECK_URL` | no   | `subscribe.mts`                | welcome email: base URL on success, `/fail` on failure |

## 14. Build, deploy & branch workflow

- **Build**: Netlify runs `npm run build` (`npm run check` + `astro build` +
  `check-feeds.ts`) on every push to `main`. `netlify.toml` also sets `included_files` (§4)
  and headers.
- **Branches**: fixes and small enhancements branch from and merge to
  `main`; major features from and to `dev`. No PRs; never commit directly to
  `main` or `dev`; confirm the branch before committing.
- **Live edits land on `main`** — `data.mts` commits straight to
  production.
- **`npm run sync`** (`sync-branches.sh`): fast-forward local `main` and
  `dev` to origin, merge `main` into `dev`, push. Run at the start of a
  feature branch.
- **`npm run release`** (`release.sh`): sync, merge `dev` → `main`, push
  (deploys), back-merge into `dev`. Lists the commits and prompts first
  (`-- -y` skips the prompt).
- **Data-file conflicts** between `main` and `dev` (separate `/admin` edits)
  surface as merge conflicts. Keep the side with the newer `updatedAt`, or
  merge both by hand if both are real edits.

## 15. Design notes

### Colour system

Base tokens are CSS custom properties in `:root` of
`src/components/calendar.astro` (no separate token file): `--bg` `#f7f4ef`
(page), `--surface` `#ffffff` (cards/panels), `--ink` `#1a1612` (header,
primary text), `--ink-muted` `#6b6259` (secondary text), `--border`
`#e0d9d0`.

**Company colours come from the data**: each major's `colour` in
`sc-theater-companies.json` (SCS `#ce8481` rose, AT `#7b8bc4` blue, MCT
`#71c75f` green, Renegade `#5dadbe` teal — SCS and AT near-complementary for
small-size contrast). Everyone else is grey, `#b9b0a4` (`OTHER_COLOUR` in the
calendar script). They mark the year view's day squares, the drill-down
entries' left edge, the hover-panel dots, the card badge and the legend.
Nothing else is coloured by company.

**Making a company a major**: set `major`, the next free `majorCode` and a
`colour` on its entry (`check-reference.ts` checks them). Pick an unused
hue — ~60° (amber), ~270° (purple), ~305° (orchid) are free.

### Home page spacing — `src/pages/index.astro`

Spare vertical space on desktop/tablet splits **3:2:1** across three flex
spacers: above the hero, hero-to-cards (16px floor), and below the cards.
Set by the `flex` values on `.page-content::before`, `.hero-cards-gap`, and
`.page-content::after`. Below 600px they collapse to zero and fixed padding
takes over.
