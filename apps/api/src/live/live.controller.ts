import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import {
  DESKTOP_USER_AGENT_MARK,
  LIVE_LIMITS,
  LIVE_ZOOM_LINK_MAX,
  type LiveClient,
  type ZoomLinkInfo,
  LIVE_FORMATS,
  LIVE_REGISTRATION_MODES,
  type LiveRegistrationField,
  type LiveRegistrationInfo,
  type LiveRegistrationMode,
  type LiveRegistrationsReport,
  type LiveActiveQuiz,
  type LiveAttendanceReport,
  type LiveClassList,
  type LiveClassroom,
  type LiveClassroomState,
  type LiveClassSummary,
  type LiveFormat,
  type LiveJoin,
  type LiveQuizChoices,
  type LiveQuizPaper,
  type LiveQuizResults,
  type QuizResult,
} from '@obgyn/types';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { type Response } from 'express';
import { type AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuditService } from '../audit/audit.service';
import { csvLine, startCsv } from '../common/csv';
import { QuizSubmitDto } from '../learning/dto';
import { LiveService } from './live.service';

/**
 * Which app a request comes from: the mobile app sends x-gifs-client (android / ios); the
 * desktop app adds GIFSDesktop/<version> to its user agent; anything else is the website.
 * (A deterrent like the capture shield: a determined user could fake it, see docs/ZOOM-SETUP.md.)
 */
export function liveClientOf(clientHeader: string | undefined, userAgent: string | undefined): LiveClient {
  const app = clientHeader?.trim().toLowerCase();
  if (app === 'android' || app === 'ios') return app;
  if (userAgent?.includes(DESKTOP_USER_AGENT_MARK)) return 'desktop';
  return 'web';
}

const uuid = new ParseUUIDPipe();

export class LiveClassDto {
  @IsString() @MinLength(1) @MaxLength(LIVE_LIMITS.titleMax) title: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(LIVE_LIMITS.descriptionMax) description?: string | null;
  /** ISO 8601 with offset, e.g. 2026-12-01T10:00:00+05:30. */
  @IsISO8601({ strict: true }) startsAt: string;
  @IsInt() @Min(LIVE_LIMITS.durationMinMin) @Max(LIVE_LIMITS.durationMinMax) durationMin: number;
  /** The Zoom meeting/webinar link the instructor created in Zoom (required with real Zoom). */
  @IsOptional() @IsString() @MaxLength(LIVE_ZOOM_LINK_MAX) zoomLink?: string;
  /** Development mock only: MEETING (default) or WEBINAR. With Zoom, the pasted meeting decides. */
  @IsOptional() @IsIn(LIVE_FORMATS) format?: LiveFormat;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() lessonId?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(100) completionPercent?: number;
  @IsOptional() @IsIn(LIVE_REGISTRATION_MODES) registrationMode?: LiveRegistrationMode;
  /** Validated in the service with the shared zod schema (LiveRegistrationFieldsSchema). */
  @IsOptional() @IsArray() @ArrayMaxSize(LIVE_LIMITS.registrationFieldsMax) registrationFields?: LiveRegistrationField[];
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() @Min(1) @Max(LIVE_LIMITS.registrationCapacityMax) registrationCapacity?: number | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsISO8601({ strict: true }) registrationClosesAt?: string | null;
}

export class StartLiveClassDto {
  /** Open the class even though Zoom couldn't say whether the meeting has started. */
  @IsOptional() @IsBoolean() force?: boolean;
}

export class ZoomLinkCheckDto {
  @IsString() @MinLength(1) @MaxLength(LIVE_ZOOM_LINK_MAX) zoomLink: string;
}

export class UpdateLiveClassDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(LIVE_LIMITS.titleMax) title?: string;
  /** A new Zoom link (read from Zoom again; must be the same type: meeting or webinar). */
  @IsOptional() @IsString() @MaxLength(LIVE_ZOOM_LINK_MAX) zoomLink?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(LIVE_LIMITS.descriptionMax) description?: string | null;
  @IsOptional() @IsISO8601({ strict: true }) startsAt?: string;
  @IsOptional() @IsInt() @Min(LIVE_LIMITS.durationMinMin) @Max(LIVE_LIMITS.durationMinMax) durationMin?: number;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() lessonId?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(100) completionPercent?: number;
  @IsOptional() @IsIn(LIVE_REGISTRATION_MODES) registrationMode?: LiveRegistrationMode;
  /** Validated in the service with the shared zod schema (LiveRegistrationFieldsSchema). */
  @IsOptional() @IsArray() @ArrayMaxSize(LIVE_LIMITS.registrationFieldsMax) registrationFields?: LiveRegistrationField[];
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() @Min(1) @Max(LIVE_LIMITS.registrationCapacityMax) registrationCapacity?: number | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsISO8601({ strict: true }) registrationClosesAt?: string | null;
}

export class RegisterDto {
  /** Answers to the class's registration questions, keyed by field key. */
  @IsObject() answers: Record<string, unknown>;
}

export class CancelDto {
  @IsOptional() @IsString() @MaxLength(LIVE_LIMITS.cancelReasonMax) reason?: string;
}

export class QuestionDto {
  @IsString() @MinLength(1) @MaxLength(LIVE_LIMITS.questionMax) text: string;
}

export class AnswerDto {
  @IsString() @MinLength(1) @MaxLength(LIVE_LIMITS.answerMax) answer: string;
}

export class HideDto {
  @IsBoolean() hidden: boolean;
}

export class HeartbeatDto {
  @IsBoolean() inMeeting: boolean;
}

export class MockEventDto {
  @IsIn(['joined', 'left']) event: 'joined' | 'left';
}

export class LaunchQuizDto {
  @IsUUID() lessonId: string;
  @IsInt() @Min(LIVE_LIMITS.quizSecondsMin) @Max(LIVE_LIMITS.quizSecondsMax) durationSec: number;
}

export class StateQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) since?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(30_000) wait?: number;
}

/**
 * Live classes. Instructor routes need the course role named on each; classroom routes
 * (`learn/…`) accept course staff and enrolled learners. Polling and heartbeat routes skip
 * the per-IP rate limit: a whole class may sit behind one college IP address.
 */
@ApiTags('live')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class LiveController {
  constructor(
    private readonly live: LiveService,
    private readonly audit: AuditService,
  ) {}

  // ---- Instructor -------------------------------------------------------------------------

  @Get('instructor/live-classes')
  @ApiOperation({ summary: 'Upcoming and recent live classes in every course I teach' })
  staffList(@CurrentUser() user: AuthUser): Promise<LiveClassList> {
    return this.live.listForStaff(user);
  }

  @Get('instructor/courses/:id/live-classes')
  @ApiOperation({ summary: "A course's live classes (course team)" })
  courseList(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<LiveClassList> {
    return this.live.listForCourse(user, id);
  }

  @Post('instructor/courses/:id/live-classes/zoom-link')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @ApiOperation({ summary: 'Check a pasted Zoom link (read only): meeting or webinar, title, time, owning account' })
  checkZoomLink(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: ZoomLinkCheckDto): Promise<ZoomLinkInfo> {
    return this.live.checkLink(user, id, dto.zoomLink);
  }

  @Post('instructor/courses/:id/live-classes')
  @ApiOperation({ summary: 'Schedule a live class on a Zoom meeting/webinar created in Zoom (pasted link, read only); notifies enrolled learners' })
  create(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: LiveClassDto): Promise<LiveClassSummary> {
    return this.live.create(user, id, dto);
  }

  @Patch('instructor/live-classes/:id')
  @ApiOperation({ summary: 'Edit or reschedule a live class (keeps or moves its Zoom host; learners are told when the time changes)' })
  update(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: UpdateLiveClassDto): Promise<LiveClassSummary> {
    return this.live.update(user, id, dto);
  }

  @Post('instructor/live-classes/:id/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel a scheduled class (deletes the Zoom meeting; learners are told)' })
  cancel(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: CancelDto): Promise<LiveClassSummary> {
    return this.live.cancel(user, id, dto.reason);
  }

  @Post('instructor/live-classes/:id/start')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Open the class so learners can join',
    description:
      'Pasted Zoom link: the instructor starts the meeting in their Zoom app first; the class opens only once Zoom reports it started ' +
      '(409 ZOOM_MEETING_NOT_STARTED / ZOOM_MEETING_GONE; ZOOM_STATUS_UNKNOWN unless force). Read only: the meeting is never changed.',
  })
  start(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() body: StartLiveClassDto = {}): Promise<LiveClassSummary> {
    return this.live.start(user, id, { force: body?.force === true });
  }

  @Post('instructor/live-classes/:id/end')
  @HttpCode(200)
  @ApiOperation({ summary: 'End the class for everyone; attendance is settled and lessons completed' })
  end(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<LiveClassSummary> {
    return this.live.end(user, id);
  }

  @Get('instructor/live-classes/:id/attendance')
  @ApiOperation({ summary: 'Attendance and live quiz scores for every enrolled learner' })
  attendance(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<LiveAttendanceReport> {
    return this.live.attendanceReport(user, id);
  }

  /**
   * `attendance/export` is the route the web app uses: its API proxy only passes plain path
   * segments, so `attendance.csv` (kept for direct API clients) was unreachable from the site.
   */
  @Get(['instructor/live-classes/:id/attendance/export', 'instructor/live-classes/:id/attendance.csv'])
  @ApiOperation({ summary: 'Attendance as CSV (staff export, audit-logged)' })
  async attendanceCsv(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Res() res: Response): Promise<void> {
    const report = await this.live.attendanceReport(user, id);
    const header = ['Learner', 'First joined (UTC)', 'Last left (UTC)', 'Minutes attended', 'Attendance %', ...report.quizzes.map((q) => `Quiz: ${q.title} %`)];
    const rows = report.rows.map((r) => [
      r.displayName,
      r.firstJoinAt ?? '',
      r.lastLeaveAt ?? '',
      String(Math.round(r.durationSec / 60)),
      String(r.percent),
      ...r.quizScores.map((s) => (s === null ? '' : String(s))),
    ]);
    await this.audit.log({ actorId: user.userId, action: 'live.attendance.export', resource: 'live_class', resourceId: id });
    startCsv(res, `live-class-attendance-${id.slice(0, 8)}.csv`, header);
    for (const row of rows) res.write(csvLine(row));
    res.end();
  }

  @Get('instructor/live-classes/:id/quizzes')
  @ApiOperation({ summary: "The course's quizzes that can be launched live, and its chapters" })
  quizChoices(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<LiveQuizChoices> {
    return this.live.quizChoices(user, id);
  }

  @Post('instructor/live-classes/:id/quiz-launches')
  @ApiOperation({ summary: 'Launch a quiz now: every learner in the class gets a Start Quiz prompt' })
  launch(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: LaunchQuizDto): Promise<LiveActiveQuiz> {
    return this.live.launchQuiz(user, id, dto);
  }

  @Post('instructor/quiz-launches/:id/close')
  @HttpCode(204)
  @ApiOperation({ summary: 'Close a running live quiz early' })
  closeQuiz(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<void> {
    return this.live.closeQuiz(user, id);
  }

  @Get('instructor/quiz-launches/:id/results')
  @ApiOperation({ summary: 'Scores submitted for one live quiz' })
  quizResults(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<LiveQuizResults> {
    return this.live.quizResults(user, id);
  }

  @Post('instructor/live-questions/:id/answer')
  @HttpCode(204)
  @ApiOperation({ summary: "Answer (or edit the answer to) a learner's question" })
  answer(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: AnswerDto): Promise<void> {
    return this.live.answer(user, id, dto.answer);
  }

  @Post('instructor/live-questions/:id/hide')
  @HttpCode(204)
  @ApiOperation({ summary: 'Hide or show a question for the class' })
  hide(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: HideDto): Promise<void> {
    return this.live.hide(user, id, dto.hidden);
  }

  // ---- Registration (LMS-13) -----------------------------------------------------------------

  @Get('instructor/live-classes/:id/registrations')
  @ApiOperation({ summary: 'Registrants of a class and their answers (emails masked)' })
  registrations(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<LiveRegistrationsReport> {
    return this.live.registrations(user, id);
  }

  @Get('instructor/live-classes/:id/registrations/export')
  @ApiOperation({ summary: 'Registrants as CSV (staff export, audit-logged)' })
  async registrationsCsv(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Res() res: Response): Promise<void> {
    const report = await this.live.registrations(user, id);
    const header = ['Name', 'Email (masked)', 'Enrolled in course', 'Registered at (UTC)', ...report.fields.map((f) => f.label)];
    await this.audit.log({ actorId: user.userId, action: 'live.registrations.export', resource: 'live_class', resourceId: id });
    startCsv(res, `live-class-registrations-${id.slice(0, 8)}.csv`, header);
    for (const r of report.rows) {
      res.write(csvLine([r.displayName, r.email ?? '', r.enrolled ? 'Yes' : 'No', r.registeredAt, ...report.fields.map((f) => r.answers[f.key] ?? '')]));
    }
    res.end();
  }

  @Get('learn/live-classes/:id/registration')
  @ApiOperation({ summary: 'Registration form of a class, my registration and whether I can register' })
  registrationInfo(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<LiveRegistrationInfo> {
    return this.live.registrationInfo(user, id);
  }

  @Put('learn/live-classes/:id/registration')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiOperation({ summary: 'Register for a class, or update my answers' })
  register(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: RegisterDto): Promise<LiveRegistrationInfo> {
    return this.live.register(user, id, dto.answers);
  }

  @Delete('learn/live-classes/:id/registration')
  @HttpCode(204)
  @ApiOperation({ summary: 'Cancel my registration (before the class starts)' })
  async unregister(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<void> {
    await this.live.unregister(user, id);
  }

  // ---- Classroom (staff and enrolled learners) ------------------------------------------------

  @Get('learn/live-classes')
  @ApiOperation({ summary: 'My live classes (enrolled courses): upcoming, live and recent' })
  mine(@CurrentUser() user: AuthUser): Promise<LiveClassList> {
    return this.live.listForLearner(user);
  }

  @Get('learn/lessons/:id/live-classes')
  @ApiOperation({ summary: 'Live classes linked to a LIVE_CLASS lesson' })
  forLesson(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<LiveClassList> {
    return this.live.listForLesson(user, id);
  }

  @Get('learn/live-classes/:id')
  @ApiOperation({ summary: 'Open the classroom: class details, my role and watermark' })
  classroom(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @Headers('x-gifs-client') app?: string,
    @Headers('user-agent') userAgent?: string,
  ): Promise<LiveClassroom> {
    return this.live.classroom(user, id, liveClientOf(app, userAgent));
  }

  @Post('learn/live-classes/:id/join')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @ApiOperation({ summary: 'Join payload for the in-app meeting. Learners: desktop and Android apps only (LIVE_LEARNER_CLIENTS)' })
  join(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @Headers('x-gifs-client') app?: string,
    @Headers('user-agent') userAgent?: string,
  ): Promise<LiveJoin> {
    return this.live.join(user, id, liveClientOf(app, userAgent));
  }

  @SkipThrottle()
  @Get('learn/live-classes/:id/state')
  @ApiOperation({ summary: 'Classroom state (long poll: waits up to `wait` ms for a version newer than `since`)' })
  state(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Query() query: StateQuery): Promise<LiveClassroomState> {
    return this.live.state(user, id, query.since ?? null, query.wait ?? 0);
  }

  @SkipThrottle()
  @Post('learn/live-classes/:id/heartbeat')
  @HttpCode(200)
  @ApiOperation({ summary: 'Classroom tab heartbeat (attendance while in the meeting)' })
  heartbeat(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: HeartbeatDto): Promise<{ status: string; version: number }> {
    return this.live.heartbeat(user, id, dto.inMeeting);
  }

  @SkipThrottle()
  @Post('learn/live-classes/:id/leave')
  @HttpCode(204)
  @ApiOperation({ summary: 'I left the meeting or closed the classroom' })
  leave(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<void> {
    return this.live.leave(user, id);
  }

  @Post('learn/live-classes/:id/mock-event')
  @HttpCode(204)
  @ApiOperation({ summary: 'Development mock meeting only: report join/leave like a Zoom webhook' })
  mockEvent(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: MockEventDto): Promise<void> {
    return this.live.mockMeetingEvent(user, id, dto.event);
  }

  @Post('learn/live-classes/:id/questions')
  @HttpCode(204)
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiOperation({ summary: 'Ask a question in the class' })
  ask(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: QuestionDto): Promise<void> {
    return this.live.ask(user, id, dto.text);
  }

  @Patch('learn/live-questions/:id')
  @HttpCode(204)
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiOperation({ summary: 'Edit my own question or message (until the class ends)' })
  editQuestion(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: QuestionDto): Promise<void> {
    return this.live.editQuestion(user, id, dto.text);
  }

  @Get('learn/quiz-launches/:id')
  @ApiOperation({ summary: 'A live quiz (the quiz tab): questions without answers, my result' })
  paper(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<LiveQuizPaper> {
    return this.live.quizPaper(user, id);
  }

  @Post('learn/quiz-launches/:id/submit')
  @HttpCode(200)
  @ApiOperation({ summary: 'Submit my answers to a live quiz (once; also called by the timer)' })
  submit(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: QuizSubmitDto): Promise<QuizResult> {
    return this.live.submitQuiz(user, id, dto.answers);
  }
}

/** Public: open live classes (anyone may register) listed on a course page. */
@ApiTags('live')
@Controller()
export class PublicLiveController {
  constructor(private readonly live: LiveService) {}

  @Get('courses/:slug/live-classes')
  @ApiOperation({ summary: 'Upcoming OPEN live classes of a published course' })
  openClasses(@Param('slug') slug: string): Promise<LiveClassList> {
    return this.live.openClassesForCourse(slug.slice(0, 200));
  }
}
