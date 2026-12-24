# 08 — API

The API is NestJS with OpenAPI annotations. With `SWAGGER_ENABLED=true` the full, always-current
reference is served at `http://localhost:4000/docs`. This file documents contracts that need more
explanation than the generated reference gives.

Browsers never call the API directly: the web app's BFF forwards `/api/proxy/<path>` to
`<API_URL>/<path>` with the user's access token (see `02-ARCHITECTURE.md`).

## Bulk course import

`POST /instructor/courses/import[?dryRun=true]` (roles: FACULTY, ADMIN)

Creates or updates **draft** courses from an Excel workbook. The web app reads the workbook
(sheets `Courses`, `Curriculum`, `Questions`; template at
`apps/web/public/templates/course-import-template.xlsx`, filled-in example `course-import-example.xlsx`) and parses it with
`parseCourseWorkbook()` from `@obgyn/types`. It accepts `.xlsx`, `.xlsm`, `.xltx` and `.xltm` workbooks, or one CSV per sheet (the sheet is recognised by its file name or header row). `.xls`, `.xlsb` and `.ods` must be saved as `.xlsx` first. It posts the result, a `CourseImport`
(`packages/types/src/course-import.ts`). The API validates it again with `CourseImportSchema`.

**Request body (`CourseImport`, abridged)**

```jsonc
{
  "courses": [
    {
      "key": "fm01",                      // course_key, lower-cased
      "row": 2,                           // spreadsheet row, used in error messages
      "category": "fetal-medicine",       // slug or unique name of an existing category
      "instructorEmail": null,            // admins only; null = the caller owns it
      "thumbnailUrl": null,               // https image, downloaded once by the API
      "details": { "title": "…", "shortDescription": "…", "description": "…", "level": "INTERMEDIATE",
                   "language": "en", "tags": [], "learnings": [], "requirements": [],
                   "sequentialAccess": false, "metaTitle": null, "metaDescription": null, "metaKeywords": null },
      "pricing": { "isFree": false, "pricePaise": 2500000, "discountPricePaise": null,
                   "certificateEnabled": true, "certificateFeePaise": null },
      "chapters": [
        { "key": "ft", "row": 2, "title": "First trimester", "description": null,
          "lessons": [ { "key": "fm01-l01", "row": 2, "title": "…", "description": null, "kind": "VIDEO",
                         "isPreview": true, "skippable": false, "passPercent": null, "instructions": null,
                         "points": null, "submissionKinds": [] } ] }
      ],
      "questions": [
        { "row": 2, "quizLessonKey": "fm01-q01",
          "question": { "topic": "First trimester", "text": "…", "explanation": null,
                        "options": [ { "text": "…", "isCorrect": true }, { "text": "…", "isCorrect": false } ] } }
      ]
    }
  ]
}
```

**200: what was done, or with `dryRun=true` what would be done (nothing is written or downloaded)**

```jsonc
{
  "dryRun": false,
  "courses": [
    { "key": "fm01", "title": "…", "action": "created",   // or "updated"
      "id": "uuid",                                        // null in a dry run for a new course
      "ownerName": "…",
      "chapters":  { "added": 2, "updated": 0, "removed": 0 },
      "lessons":   { "added": 5, "updated": 0, "removed": 0 },
      "questions": { "added": 3, "updated": 0, "removed": 0 },
      "thumbnail": false }
  ]
}
```

`removed` counts chapters and lessons moved to the curriculum trash, and imported questions that
were deleted.

**422: the workbook can't be imported, and nothing was written**

```json
{ "code": "IMPORT_INVALID",
  "errors": [ { "sheet": "Courses", "row": 3, "column": "category", "message": "Unknown category “ultrasound”. …" } ] }
```

`sheet`, `row` and `column` are `null` for problems with the whole file (e.g. too many lessons).

**Other responses:** 400 for a malformed `dryRun` query or non-JSON body, 403 for learners, and
413 when the body is over 8 MB. This route alone has the larger limit; the rest of the API
keeps the 100 KB default.

**Rules**

- **All or nothing.** Every course in the file is written in one transaction. Any error writes nothing.
- **Limits.** At most 50 courses, 2,000 lessons and 5,000 questions per file, and at most 1,000
  questions per course.
- **Always DRAFT.** Imported courses still go through review.
- **Owners.** Faculty always import for themselves. Admins may set `instructorEmail` to a
  FACULTY or ADMIN account.
- **Re-uploading the same `course_key`** (per owner) updates that course while it is a DRAFT;
  any other status is an error. Lessons are matched by `lesson_key`, chapters by `chapter_key`
  or the lower-cased title, and imported questions by their text. Imported lessons and now-empty
  imported chapters that are no longer in the file go to the trash; imported questions that are
  no longer in it are deleted. Media files, exam settings, the entrance test, the certificate
  template and everything made in the editor are kept.
- **PC-PNDT.** Every text field is screened. A match is refused and audited as
  `compliance.pcpndt_blocked`.
- **Audit.** Each imported course writes one `course.imported` entry, with the counts and whether
  the course was created or updated.

## Imported drafts (admin)

`GET /admin/courses/imported?page=1&pageSize=10` (role: ADMIN)

Bulk-imported courses that are still drafts, whoever owns them, most recently updated first:
`AdminImportedCourses` in `packages/types/src/instructor.ts`. A page past the end returns the last page.

## Live class messages and learner notifications

- `PATCH /learn/live-questions/:id` `{ text }` → 204. Edits the caller's own Q&A message until the
  class ends. 403 for someone else's message, 409 `CLASS_CLOSED`, 400 `PCPNDT_BLOCKED`. Audited as
  `live.question.edit`.
- `questions[].fromHost` in the classroom state is true for messages from the course team.
- While a class is live, a course-team question or a quiz launch sends each learner an in-app
  notification: kind `LIVE_CLASS_STARTED` with `data.event` = `QUESTION_ASKED` or `QUIZ_LAUNCHED`,
  plus `liveClassId`, `refId`, `text` and, for a quiz, `closesAt`.

## Certificates (learner)

- `POST /learn/courses/:slug/certificate` → `{ serial }`. A certificate already issued is returned as is.
  Refusals: 400 `NO_CERTIFICATE` (certificates are off for the course), 403 `NOT_ENROLLED`,
  409 `COURSE_INCOMPLETE`, 409 `SCORE_TOO_LOW` with `percent` and `abovePercent`, 402 `CERTIFICATE_FEE`.
- **Course score.** The average of the learner's best score in every quiz and imaging case; one that was
  skipped or not attempted counts as 0. It must be above 50% (`CERTIFICATE_SCORE_ABOVE_PERCENT` in
  `packages/types/src/learning.ts`; exactly 50% isn't enough). A course with nothing scored needs no score.
- `GET /learn/courses/:slug` returns it as `certificateScore` `{ percent, abovePercent, met }` when
  certificates are on.
