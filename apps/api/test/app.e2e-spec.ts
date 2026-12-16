import { ForbiddenException, type INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import path from 'node:path';
import { Readable } from 'node:stream';
import request from 'supertest';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { HealthController } from '../src/health/health.controller';
import { MediaController } from '../src/media/media.controller';
import { MediaService } from '../src/media/media.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { StorageReadError, StorageService } from '../src/storage/storage.service';

/**
 * HTTP-level tests that need no database: Prisma and the media service are
 * stubbed. Full DB-backed e2e tests run against the docker-compose Postgres.
 */
describe('API (e2e)', () => {
  let app: INestApplication;
  const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]), session: { findUnique: jest.fn() } };
  const media = { issueUrl: jest.fn(), resolveStream: jest.fn() };
  const storage = { openObject: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController, MediaController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: MediaService, useValue: media },
        { provide: StorageService, useValue: storage },
        { provide: JwtService, useValue: new JwtService({ secret: 'x'.repeat(32) }) },
        JwtAuthGuard,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(() => app.close());

  it('GET /health is live', () =>
    request(app.getHttpServer()).get('/health').expect(200, { status: 'ok' }));

  it('GET /health/ready reports DB failure as 503', async () => {
    prisma.$queryRaw.mockRejectedValueOnce(new Error('down'));
    await request(app.getHttpServer()).get('/health/ready').expect(503);
  });

  it('GET /media/:id/url requires a bearer token', () =>
    request(app.getHttpServer())
      .get('/media/6f1c2a3b-0000-4000-8000-000000000001/url')
      .expect(401));

  it('GET /media/s/:token refuses a bad token before touching storage', async () => {
    media.resolveStream.mockRejectedValueOnce(new ForbiddenException());
    await request(app.getHttpServer()).get('/media/s/garbage').expect(403);
    expect(media.resolveStream).toHaveBeenCalledWith('garbage');
  });

  it('GET /media/s/:token streams object storage through the API (production)', async () => {
    media.resolveStream.mockResolvedValueOnce({ target: { type: 'object', key: 'uploads/u/a.mp4' }, mimeType: 'video/mp4' });
    storage.openObject.mockResolvedValueOnce({
      body: Readable.from([Buffer.from('0123456789')]),
      status: 206,
      contentLength: 10,
      contentRange: 'bytes 0-9/100',
    });
    const res = await request(app.getHttpServer()).get('/media/s/token').set('Range', 'bytes=0-9').expect(206);
    expect(storage.openObject).toHaveBeenCalledWith('uploads/u/a.mp4', 'bytes=0-9');
    expect(res.headers.location).toBeUndefined();
    expect(res.headers['content-range']).toBe('bytes 0-9/100');
    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.headers['content-type']).toMatch(/^video\/mp4/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(res.headers)).not.toContain('uploads/');
  });

  it('GET /media/s/:token answers 404 and 416 from storage errors', async () => {
    media.resolveStream.mockResolvedValue({ target: { type: 'object', key: 'k' }, mimeType: 'video/mp4' });
    storage.openObject.mockRejectedValueOnce(new StorageReadError(404));
    await request(app.getHttpServer()).get('/media/s/token').expect(404);
    storage.openObject.mockRejectedValueOnce(new StorageReadError(416));
    await request(app.getHttpServer()).get('/media/s/token').set('Range', 'bytes=999-').expect(416);
    media.resolveStream.mockReset();
  });

  it('GET /media/s/:token streams with Range support and never redirects', async () => {
    media.resolveStream.mockResolvedValueOnce({
      // Inside a dot-folder, like dev uploads in .storage/.
      target: { type: 'file', path: path.join(__dirname, '.fixtures', 'clip.mp4') },
      mimeType: 'video/mp4',
    });
    const res = await request(app.getHttpServer())
      .get('/media/s/token')
      .set('Range', 'bytes=0-9')
      .expect(206);
    expect(res.headers.location).toBeUndefined();
    expect(res.headers['content-range']).toMatch(/^bytes 0-9\//);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});
