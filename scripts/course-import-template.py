"""Builds the bulk course import workbooks in apps/web/public/templates/:

- course-import-template.xlsx: empty sheets (headers, dropdowns, Instructions) to fill in.
- course-import-example.xlsx: the same, with two example courses filled in, to look at
  or to try the import with.

Run after changing the import columns (packages/types/src/course-import.ts):

    python -m venv .venv && .venv/bin/pip install openpyxl==3.1.5   # once
    .venv/bin/python scripts/course-import-template.py

apps/web/src/components/instructor/course-import.test.ts reads the file back and
fails if their headers differ from COURSE_IMPORT_COLUMNS, the template has rows, or the
example rows don't parse, so the files can't silently drift from the parser.

Example content is generic teaching material: no patient data and nothing about
fetal sex (PC-PNDT, CLAUDE.md rule 1).
"""

from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

OUT_DIR = Path(__file__).resolve().parent.parent / "apps/web/public/templates"
LAST_ROW = 2000

REQUIRED_FILL = PatternFill("solid", fgColor="FDE7C7")
HEADER_FILL = PatternFill("solid", fgColor="E3EEF9")
BOLD = Font(bold=True)
WRAP = Alignment(wrap_text=True, vertical="top")

# (column, required, accepted values, notes) per sheet, in COURSE_IMPORT_COLUMNS order.
COURSES = [
    ("course_key", True, "Letters, digits, . _ - (max 40)", "Your own short ID, e.g. FM01. Re-uploading the same key updates that course while it is a draft."),
    ("title", True, "5–120 characters", ""),
    ("short_description", False, "Up to 300 characters", "At least 20 characters before the course can be submitted for review."),
    ("description", False, "Up to 20,000 characters", ""),
    ("category", True, "Category slug or name", "Must already exist (Admin → Categories). Not created by the import."),
    ("level", False, "BEGINNER, INTERMEDIATE, ADVANCED", "Default BEGINNER."),
    ("language", False, "Language code, e.g. en", "Default en."),
    ("tags", False, "List", "Separate items with ; or | or a new line in the cell."),
    ("learnings", False, "List", "What learners will learn. At least one before submitting for review."),
    ("requirements", False, "List", ""),
    ("sequential", False, "yes / no", "Learners must finish lessons in order. Default no."),
    ("is_free", False, "yes / no", "Blank: free when there is no price."),
    ("price_inr", False, "Rupees, e.g. 4999", "Paid courses cost at least ₹1."),
    ("discount_price_inr", False, "Rupees", "Lower than price_inr."),
    ("certificate", False, "yes / no", "Default no."),
    ("certificate_fee_inr", False, "Rupees", "Free courses with a certificate only."),
    ("thumbnail_url", False, "https:// link to a JPEG, PNG or WebP", "Downloaded once and stored. Use the image's direct link, not a sharing page."),
    ("instructor_email", False, "Email", "Admins only: the instructor who will own the course. Leave empty to own it yourself."),
    ("meta_title", False, "Up to 70 characters", "Search engines."),
    ("meta_description", False, "Up to 160 characters", ""),
    ("meta_keywords", False, "Up to 200 characters", ""),
]
CURRICULUM = [
    ("course_key", True, "A course_key from the Courses sheet", ""),
    ("chapter_key", False, "Letters, digits, . _ - (max 40)", "Optional. Lets you rename a chapter on re-upload. Without it the chapter title is its key."),
    ("chapter", True, "Up to 150 characters", "Leave empty on the following rows to keep adding lessons to the chapter above."),
    ("chapter_description", False, "Up to 1,000 characters", "Once per chapter is enough."),
    ("lesson_key", True, "Letters, digits, . _ - (max 40)", "Unique within the course. Re-uploading updates the lesson and keeps its uploaded file."),
    ("lesson_title", True, "Up to 150 characters", ""),
    ("kind", True, "VIDEO, PDF, QUIZ, ASSIGNMENT, IMAGING", "Videos, PDFs and imaging cases get their files in the course editor after the import."),
    ("lesson_description", False, "Up to 2,000 characters", ""),
    ("preview", False, "yes / no", "Free preview for signed-in visitors."),
    ("skippable", False, "yes / no", "QUIZ, ASSIGNMENT, IMAGING: learners may skip it."),
    ("pass_percent", False, "0–100", "QUIZ and IMAGING."),
    ("instructions", False, "Up to 10,000 characters", "ASSIGNMENT: required before review."),
    ("points", False, "0–1000", "ASSIGNMENT."),
    ("submission_kinds", False, "IMAGE, PDF or IMAGE; PDF", "ASSIGNMENT: what learners may attach."),
]
QUESTIONS = [
    ("course_key", True, "A course_key from the Courses sheet", ""),
    ("quiz_lesson", False, "A QUIZ lesson_key", "Also adds the question to that quiz. Empty: question bank only."),
    ("topic", False, "Up to 80 characters", "Created if the course doesn't have it yet."),
    ("question", True, "Up to 1,000 characters", "Re-uploading the same question text updates it."),
    *[(f"option_{l}", l in "ab", "Up to 500 characters", "At least option_a and option_b." if l == "a" else "") for l in "abcdefgh"],
    ("correct", True, "Letters, e.g. B or A, C", "Numbers work too (2 = option_b)."),
    ("explanation", False, "Up to 2,000 characters", ""),
]

COURSE_ROWS = [
    ["FM01", "Certificate Course in Fetal Medicine", "First-trimester screening to anomaly scans, step by step.",
     "A twelve-week course for OBG residents and sonologists.", "fetal-medicine", "INTERMEDIATE", "en",
     "NT; anomaly scan; Doppler", "Measure nuchal translucency correctly; Recognise major structural anomalies",
     "MBBS; Basic obstetric ultrasound", "yes", "no", 25000, 19999, "yes", None, None, None,
     "Fetal Medicine Certificate Course", "Learn first-trimester screening and the anomaly scan.", None],
    ["USB1", "Basics of Obstetric Ultrasound", "Probe handling, standard planes and fetal biometry for beginners.",
     None, "Fetal Medicine", "BEGINNER", "en", "biometry", "Obtain the standard biometry planes", None,
     "no", "yes", None, None, "yes", 499, None, None, None, None, None],
]
CURRICULUM_ROWS = [
    ["FM01", "ft", "First trimester", "Dating and screening", "fm01-l01", "Nuchal translucency: technique", "VIDEO", None, "yes", None, None, None, None, None],
    ["FM01", None, None, None, "fm01-l02", "CRL and dating", "PDF", "Reading with worked examples", None, None, None, None, None, None],
    ["FM01", None, None, None, "fm01-q01", "First-trimester quiz", "QUIZ", None, None, "no", 60, None, None, None],
    ["FM01", "st", "Second trimester", None, "fm01-l03", "The anomaly scan", "VIDEO", None, None, None, None, None, None, None],
    ["FM01", None, None, None, "fm01-a01", "Logbook: ten anomaly scans", "ASSIGNMENT", None, None, "no", None,
     "Upload ten de-identified anomaly-scan images with your measurements.", 10, "IMAGE; PDF"],
    ["USB1", None, "Getting started", None, "usb1-l01", "Probe handling", "VIDEO", None, "yes", None, None, None, None, None],
    ["USB1", None, None, None, "usb1-l02", "Standard planes", "PDF", None, None, None, None, None, None, None],
]
QUESTION_ROWS = [
    ["FM01", "fm01-q01", "First trimester", "Nuchal translucency is measured when the CRL is:", "45–84 mm", "20–40 mm", "85–100 mm",
     None, None, None, None, None, "A", "ISUOG first-trimester guideline."],
    ["FM01", "fm01-q01", "First trimester", "Which are first-trimester screening markers?", "Nuchal translucency", "Nasal bone", "Femur length",
     None, None, None, None, None, "A, B", None],
    ["FM01", None, "Second trimester", "The routine anomaly scan is usually performed at:", "18–22 weeks", "11–14 weeks", "28–32 weeks",
     None, None, None, None, None, "A", "Question bank only: not in a quiz yet."],
]

YES_NO = '"yes,no"'
LISTS = {
    "level": '"BEGINNER,INTERMEDIATE,ADVANCED"',
    "kind": '"VIDEO,PDF,QUIZ,ASSIGNMENT,IMAGING"',
    "submission_kinds": '"IMAGE,PDF,IMAGE; PDF"',
    **{name: YES_NO for name in ("sequential", "is_free", "certificate", "preview", "skippable")},
}
WIDE = {"title", "short_description", "description", "learnings", "requirements", "lesson_title", "lesson_description",
        "instructions", "question", "explanation", "chapter", "thumbnail_url", "meta_description"}


def data_sheet(wb: Workbook, name: str, columns, rows) -> None:
    ws = wb.create_sheet(name)
    for c, (column, required, *_rest) in enumerate(columns, start=1):
        cell = ws.cell(row=1, column=c, value=column)
        cell.font = BOLD
        cell.fill = REQUIRED_FILL if required else HEADER_FILL
        ws.column_dimensions[get_column_letter(c)].width = 34 if column in WIDE else 16
    for r, values in enumerate(rows, start=2):
        for c, value in enumerate(values, start=1):
            ws.cell(row=r, column=c, value=value).alignment = WRAP
    ws.freeze_panes = "A2"
    for c, (column, *_rest) in enumerate(columns, start=1):
        if column not in LISTS:
            continue
        letter = get_column_letter(c)
        dv = DataValidation(type="list", formula1=LISTS[column], allow_blank=True, showDropDown=False)
        dv.error = f"Choose a value from the list for {column}."
        dv.errorTitle = column
        dv.showErrorMessage = True
        dv.add(f"{letter}2:{letter}{LAST_ROW}")
        ws.add_data_validation(dv)
    for c, (column, *_rest) in enumerate(columns, start=1):
        if column.endswith("_inr") or column in ("pass_percent", "points"):
            letter = get_column_letter(c)
            dv = DataValidation(type="decimal", operator="greaterThanOrEqual", formula1="0", allow_blank=True)
            dv.error = "Enter a number (no ₹ sign needed)."
            dv.showErrorMessage = True
            dv.add(f"{letter}2:{letter}{LAST_ROW}")
            ws.add_data_validation(dv)


def instructions(wb: Workbook) -> None:
    ws = wb.active
    ws.title = "Instructions"
    ws.column_dimensions["A"].width = 24
    ws.column_dimensions["B"].width = 11
    ws.column_dimensions["C"].width = 38
    ws.column_dimensions["D"].width = 80
    lines = [
        ("Bulk course import", BOLD),
        ("1. Fill in the Courses sheet (one row per course), the Curriculum sheet (one row per lesson, in order) and, optionally, the Questions sheet.", None),
        ("2. Orange headers are required columns, blue ones optional (details in the tables below). Keep the header row and the sheet names as they are.", None),
        ("   To see a filled-in example, download the example file from the same Import from Excel window.", None),
        ("3. Upload the file in Instructor → Courses → Import from Excel. You see every problem and what will change before anything is saved.", None),
        ("   File types: Excel .xlsx (also .xlsm, .xltx, .xltm). From Google Sheets, LibreOffice or old Excel (.xls, .ods), save or download as .xlsx first. Or save each of the three sheets as its own .csv and upload them together.", None),
        ("4. Courses are created as drafts. Open each one to upload videos, PDFs and imaging cases, check it, and submit it for review.", None),
        ("Re-uploading: a course_key you used before updates that course while it is still a draft. The sheet replaces the course details, pricing, and the chapters,", None),
        ("lessons and questions it created. Lessons and chapters no longer in the sheet go to the course's trash (restorable for 30 days). Uploaded files, exam", None),
        ("settings, the entrance test, the certificate design and anything added in the course editor are kept.", None),
        ("Limits per file: 50 courses, 2,000 lessons, 5,000 questions, 5 MB.", None),
        ("PC-PNDT: content about determining or disclosing fetal sex is not allowed anywhere in the file; such rows are refused.", BOLD),
        ("Never put patient names, IDs or other identifying details in this file.", BOLD),
        ("", None),
    ]
    for text, font in lines:
        ws.append([text])
        if font:
            ws.cell(row=ws.max_row, column=1).font = font
    for sheet, columns in (("Courses", COURSES), ("Curriculum", CURRICULUM), ("Questions", QUESTIONS)):
        ws.append([])
        ws.append([f"{sheet} sheet"])
        ws.cell(row=ws.max_row, column=1).font = BOLD
        ws.append(["Column", "Required", "Accepted values", "Notes"])
        for c in range(1, 5):
            ws.cell(row=ws.max_row, column=c).font = BOLD
            ws.cell(row=ws.max_row, column=c).fill = HEADER_FILL
        for column, required, accepted, notes in columns:
            ws.append([column, "yes" if required else "", accepted, notes])
            for c in range(1, 5):
                ws.cell(row=ws.max_row, column=c).alignment = WRAP


def workbook(with_examples: bool) -> Workbook:
    wb = Workbook()
    instructions(wb)
    data_sheet(wb, "Courses", COURSES, COURSE_ROWS if with_examples else [])
    data_sheet(wb, "Curriculum", CURRICULUM, CURRICULUM_ROWS if with_examples else [])
    data_sheet(wb, "Questions", QUESTIONS, QUESTION_ROWS if with_examples else [])
    return wb


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for name, with_examples in (("course-import-template.xlsx", False), ("course-import-example.xlsx", True)):
        out = OUT_DIR / name
        workbook(with_examples).save(out)
        print(f"Wrote {out}")


if __name__ == "__main__":
    main()
