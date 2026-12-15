import { Body, Controller, DefaultValuePipe, HttpCode, ParseBoolPipe, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiQuery,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { COURSE_IMPORT_LIMITS, type CourseImportResult } from '@obgyn/types';
import { type INestApplication } from '@nestjs/common';
import { type AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { largeJsonBody } from '../common/large-json-body';
import { CourseImportService } from './course-import.service';

export const COURSE_IMPORT_PATH = '/instructor/courses/import';

/**
 * The import body can be far bigger than the API's 100 KB JSON default. Call before
 * the app initialises (main.ts, e2e tests) so this route alone gets the higher limit.
 */
export function useCourseImportBodyLimit(app: INestApplication): void {
  app.use(COURSE_IMPORT_PATH, largeJsonBody(COURSE_IMPORT_LIMITS.bodyBytes));
}

const counts = {
  type: 'object',
  properties: { added: { type: 'integer' }, updated: { type: 'integer' }, removed: { type: 'integer' } },
};
const cellError = {
  type: 'object',
  properties: {
    sheet: { type: 'string', enum: ['Courses', 'Curriculum', 'Questions'], nullable: true },
    row: { type: 'integer', nullable: true, description: 'Excel row number (header = 1)' },
    column: { type: 'string', nullable: true, example: 'price_inr' },
    message: { type: 'string' },
  },
};

@ApiTags('instructor')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('FACULTY', 'ADMIN')
@Controller('instructor')
export class CourseImportController {
  constructor(private readonly courseImport: CourseImportService) {}

  @Post('courses/import')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Create or update draft courses from a parsed Excel workbook',
    description: [
      'The web app parses the workbook (Courses, Curriculum, Questions) with `parseCourseWorkbook` from @obgyn/types',
      'and posts the result; it is validated again here with `CourseImportSchema`.',
      'All courses are written in one transaction: if any course has an error, nothing is written.',
      'Courses are always DRAFT. A course_key the owner already used updates that course while it is a DRAFT;',
      'imported lessons and chapters no longer in the workbook go to the curriculum trash.',
      'instructor_email is for admins only. Categories must exist. thumbnail_url is downloaded once and stored.',
      `Limits: ${COURSE_IMPORT_LIMITS.courses} courses, ${COURSE_IMPORT_LIMITS.lessons} lessons, ${COURSE_IMPORT_LIMITS.questions} questions,`,
      `${COURSE_IMPORT_LIMITS.bodyBytes / 1024 / 1024} MB body.`,
    ].join(' '),
  })
  @ApiQuery({ name: 'dryRun', required: false, type: Boolean, description: 'Check everything and report what would change, without writing or downloading anything' })
  @ApiBody({
    description: 'CourseImport (packages/types/src/course-import.ts)',
    schema: {
      type: 'object',
      required: ['courses'],
      properties: { courses: { type: 'array', maxItems: COURSE_IMPORT_LIMITS.courses, items: { type: 'object' } } },
    },
  })
  @ApiOkResponse({
    description: 'What was done (or, in a dry run, what would be done) per course',
    schema: {
      type: 'object',
      properties: {
        dryRun: { type: 'boolean' },
        courses: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              key: { type: 'string' },
              title: { type: 'string' },
              action: { type: 'string', enum: ['created', 'updated'] },
              id: { type: 'string', format: 'uuid', nullable: true },
              ownerName: { type: 'string' },
              chapters: counts,
              lessons: counts,
              questions: counts,
              thumbnail: { type: 'boolean' },
            },
          },
        },
      },
    },
  })
  @ApiUnprocessableEntityResponse({
    description: 'The workbook has errors; nothing was written',
    schema: { type: 'object', properties: { code: { type: 'string', example: 'IMPORT_INVALID' }, errors: { type: 'array', items: cellError } } },
  })
  @ApiForbiddenResponse({ description: 'Learners cannot import courses' })
  @ApiPayloadTooLargeResponse({ description: `Body over ${COURSE_IMPORT_LIMITS.bodyBytes / 1024 / 1024} MB` })
  import(
    @CurrentUser() user: AuthUser,
    @Body() body: unknown,
    @Query('dryRun', new DefaultValuePipe(false), ParseBoolPipe) dryRun: boolean,
  ): Promise<CourseImportResult> {
    return this.courseImport.import(user, body, dryRun);
  }
}
