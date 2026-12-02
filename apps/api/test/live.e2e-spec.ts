import { type CanActivate, type ExecutionContext, type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { AuditService } from '../src/audit/audit.service';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { LiveController, PublicLiveController } from '../src/live/live.controller';
import { LiveService } from '../src/live/live.service';
import { ZoomWebhookController } from '../src/live/zoom-webhook.controller';
import { ZoomClient } from '../src/live/zoom.client';
import { fakeConfig } from '../src/test-utils';

const user = { userId: '6f1c2a3b-0000-4000-8000-000000000001', sessionId: '6f1c2a3b-0000-4000-8000-000000000002', role: 'FACULTY' };
const COURSE = '6f1c2a3b-0000-4000-8000-0000000000c1';
const CLASS = '6f1c2a3b-0000-4000-8000-0000000000a1';
const SECRET = 'zoom-webhook-secret';

/** HTTP layer of live classes: validation, routes and Zoom webhook signatures (service stubbed). */
describe('Live classes API (e2e)', () => {
  let app: INestApplication;
  const live = {
    create: jest.fn().mockResolvedValue({ id: CLASS }),
    state: jest.fn().mockResolvedValue({ version: 3 }),
    ask: jest.fn().mockResolvedValue(undefined),
    launchQuiz: jest.fn().mockResolvedValue({ launchId: 'x' }),
    submitQuiz: jest.fn().mockResolvedValue({ scorePercent: 100 }),
    heartbeat: jest.fn().mockResolvedValue({ status: 'LIVE', version: 3 }),
    handleZoomEvent: jest.fn().mockResolvedValue(undefined),
    register: jest.fn().mockResolvedValue({ block: null }),
    unregister: jest.fn().mockResolvedValue(undefined),
    registrationInfo: jest.fn().mockResolvedValue({ block: null }),
    openClassesForCourse: jest.fn().mockResolvedValue({ items: [] }),
    registrations: jest.fn().mockResolvedValue({
      fields: [{ key: 'hospital', label: 'Hospital', helpText: null, type: 'TEXT', options: [], required: true }],
      rows: [{ displayName: 'Asha', email: 'as***@x.in', enrolled: false, registeredAt: '2026-12-01T10:00:00.000Z', answers: { hospital: '=cmd()' } }],
    }),
    attendanceReport: jest.fn().mockResolvedValue({
      quizzes: [{ launchId: 'l1', title: 'Quiz', launchedAt: new Date().toISOString() }],
      rows: [{ displayName: '=HYPERLINK("x")', firstJoinAt: null, lastLeaveAt: null, durationSec: 600, percent: 50, quizScores: [80] }],
    }),
  };
  const asUser: CanActivate = {
    canActivate(context: ExecutionContext) {
      context.switchToHttp().getRequest().user = user;
      return true;
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [LiveController, PublicLiveController, ZoomWebhookController],
      providers: [
        { provide: LiveService, useValue: live },
        { provide: AuditService, useValue: { log: jest.fn().mockResolvedValue(undefined) } },
        { provide: ZoomClient, useValue: new ZoomClient(fakeConfig({ ZOOM_WEBHOOK_SECRET_TOKEN: SECRET })) },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(asUser)
      .compile();
    // rawBody, as in main.ts: webhook signatures cover the exact bytes received.
    app = moduleRef.createNestApplication({ rawBody: true });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(() => app?.close());
  beforeEach(() => jest.clearAllMocks());

  it('validates the schedule form before calling the service', async () => {
    const server = app.getHttpServer();
    await request(server).post(`/instructor/courses/${COURSE}/live-classes`).send({ title: '', startsAt: 'tomorrow', durationMin: 2 }).expect(400);
    await request(server)
      .post(`/instructor/courses/${COURSE}/live-classes`)
      .send({ title: 'CTG', startsAt: '2026-12-01T10:00:00+05:30', durationMin: 60, zoomPassword: 'x' })
      .expect(400); // unknown fields are refused
    expect(live.create).not.toHaveBeenCalled();
    await request(server).post(`/instructor/courses/${COURSE}/live-classes`).send({ title: 'CTG', startsAt: '2026-12-01T10:00:00+05:30', durationMin: 60 }).expect(201);
    expect(live.create).toHaveBeenCalledWith(user, COURSE, expect.objectContaining({ title: 'CTG', durationMin: 60 }));
  });

  it('passes the long-poll cursor as numbers', async () => {
    await request(app.getHttpServer()).get(`/learn/live-classes/${CLASS}/state?since=2&wait=25000`).expect(200);
    expect(live.state).toHaveBeenCalledWith(user, CLASS, 2, 25000);
    await request(app.getHttpServer()).get(`/learn/live-classes/${CLASS}/state?wait=999999`).expect(400);
  });

  it('limits question length and quiz duration', async () => {
    const server = app.getHttpServer();
    await request(server).post(`/learn/live-classes/${CLASS}/questions`).send({ text: 'x'.repeat(1001) }).expect(400);
    await request(server).post(`/learn/live-classes/${CLASS}/questions`).send({ text: 'Why?' }).expect(204);
    await request(server).post(`/instructor/live-classes/${CLASS}/quiz-launches`).send({ lessonId: COURSE, durationSec: 5 }).expect(400);
    await request(server).post(`/instructor/live-classes/${CLASS}/quiz-launches`).send({ lessonId: COURSE, durationSec: 300 }).expect(201);
    await request(server).post(`/learn/live-classes/${CLASS}/heartbeat`).send({}).expect(400);
    await request(server).post(`/learn/live-classes/${CLASS}/heartbeat`).send({ inMeeting: true }).expect(200);
  });

  it('exports attendance as CSV with formula injection neutralised', async () => {
    const res = await request(app.getHttpServer()).get(`/instructor/live-classes/${CLASS}/attendance.csv`).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text).toContain(`"'=HYPERLINK(""x"")","","","10","50","80"`);
  });

  it('serves the attendance CSV on the proxy-safe route too', async () => {
    const res = await request(app.getHttpServer()).get(`/instructor/live-classes/${CLASS}/attendance/export`).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
  });

  describe('Registration (LMS-13)', () => {
    it('accepts registration settings on the schedule form and refuses bad ones', async () => {
      const server = app.getHttpServer();
      const base = { title: 'Webinar', startsAt: '2026-12-01T10:00:00+05:30', durationMin: 60 };
      await request(server).post(`/instructor/courses/${COURSE}/live-classes`).send({ ...base, registrationMode: 'MAYBE' }).expect(400);
      await request(server).post(`/instructor/courses/${COURSE}/live-classes`).send({ ...base, registrationCapacity: 0 }).expect(400);
      await request(server).post(`/instructor/courses/${COURSE}/live-classes`).send({ ...base, registrationClosesAt: 'soon' }).expect(400);
      expect(live.create).not.toHaveBeenCalled();
      const fields = [{ key: 'hospital', label: 'Hospital', type: 'TEXT', required: true }];
      await request(server)
        .post(`/instructor/courses/${COURSE}/live-classes`)
        .send({ ...base, registrationMode: 'OPEN', registrationCapacity: 50, registrationClosesAt: null, registrationFields: fields })
        .expect(201);
      expect(live.create).toHaveBeenCalledWith(user, COURSE, expect.objectContaining({ registrationMode: 'OPEN', registrationCapacity: 50, registrationFields: fields }));
    });

    it('registers, updates and cancels through the learner routes', async () => {
      const server = app.getHttpServer();
      await request(server).put(`/learn/live-classes/${CLASS}/registration`).send({}).expect(400);
      await request(server).put(`/learn/live-classes/${CLASS}/registration`).send({ answers: { hospital: 'KIMS' } }).expect(200);
      expect(live.register).toHaveBeenCalledWith(user, CLASS, { hospital: 'KIMS' });
      await request(server).get(`/learn/live-classes/${CLASS}/registration`).expect(200);
      await request(server).delete(`/learn/live-classes/${CLASS}/registration`).expect(204);
      expect(live.unregister).toHaveBeenCalledWith(user, CLASS);
      await request(server).put(`/learn/live-classes/not-a-uuid/registration`).send({ answers: {} }).expect(400);
    });

    it('exports registrations as CSV with formula injection neutralised', async () => {
      const res = await request(app.getHttpServer()).get(`/instructor/live-classes/${CLASS}/registrations/export`).expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.text).toContain('Hospital');
      expect(res.text).toContain(`"'=cmd()"`);
    });

    it('lists a course\'s open classes publicly', async () => {
      await request(app.getHttpServer()).get('/courses/fetal-medicine/live-classes').expect(200);
      expect(live.openClassesForCourse).toHaveBeenCalledWith('fetal-medicine');
    });
  });

  describe('Zoom webhook', () => {
    const sign = (body: string, ts = String(Math.floor(Date.now() / 1000))) => ({
      'x-zm-request-timestamp': ts,
      'x-zm-signature': `v0=${createHmac('sha256', SECRET).update(`v0:${ts}:${body}`).digest('hex')}`,
      'content-type': 'application/json',
    });

    it('refuses unsigned or wrongly signed events', async () => {
      const body = JSON.stringify({ event: 'meeting.ended', payload: { object: { id: 1 } } });
      await request(app.getHttpServer()).post('/zoom/webhook').set('content-type', 'application/json').send(body).expect(401);
      await request(app.getHttpServer()).post('/zoom/webhook').set({ ...sign(body), 'x-zm-signature': 'v0=00' }).send(body).expect(401);
      expect(live.handleZoomEvent).not.toHaveBeenCalled();
    });

    it('answers the endpoint validation challenge', async () => {
      const body = JSON.stringify({ event: 'endpoint.url_validation', payload: { plainToken: 'abc' } });
      const res = await request(app.getHttpServer()).post('/zoom/webhook').set(sign(body)).send(body).expect(200);
      expect(res.body).toEqual({ plainToken: 'abc', encryptedToken: createHmac('sha256', SECRET).update('abc').digest('hex') });
    });

    it('hands signed events to the service and acknowledges even if one fails', async () => {
      const body = JSON.stringify({ event: 'meeting.participant_joined', payload: { object: { id: 5, participant: { customer_key: user.userId } } } });
      await request(app.getHttpServer()).post('/zoom/webhook').set(sign(body)).send(body).expect(200);
      expect(live.handleZoomEvent).toHaveBeenCalledWith('meeting.participant_joined', expect.objectContaining({ object: expect.any(Object) }));
      live.handleZoomEvent.mockRejectedValueOnce(new Error('db down'));
      await request(app.getHttpServer()).post('/zoom/webhook').set(sign(body)).send(body).expect(200);
    });
  });
});
