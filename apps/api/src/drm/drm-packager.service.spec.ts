import { type AuditService } from '../audit/audit.service';
import { type AppConfigService } from '../config/app-config.service';
import { type PrismaService } from '../prisma/prisma.service';
import { type StorageService } from '../storage/storage.service';
import { DrmPackagerService } from './drm-packager.service';
import { type DrmService } from './drm.service';

function setup(ensurePackage: jest.Mock) {
  const prisma = {
    drmPackage: { update: jest.fn().mockResolvedValue({}) },
    // The packaging job itself fails fast here; these tests are about queueing.
    mediaAsset: { findUniqueOrThrow: jest.fn().mockRejectedValue(new Error('not under test')) },
  };
  const drm = { enabled: true, ensurePackage };
  const service = new DrmPackagerService(
    prisma as unknown as PrismaService,
    {} as StorageService,
    drm as unknown as DrmService,
    { log: jest.fn() } as unknown as AuditService,
    { get: jest.fn() } as unknown as AppConfigService,
  );
  return { service, prisma };
}

describe('DrmPackagerService.enqueue', () => {
  it('creates and queues a package once when several requests for the same video arrive together', async () => {
    const ensurePackage = jest.fn().mockResolvedValue({ status: 'QUEUED' });
    const { service, prisma } = setup(ensurePackage);
    await Promise.all([service.enqueue('a1'), service.enqueue('a1'), service.enqueue('a1')]);
    expect(ensurePackage).toHaveBeenCalledTimes(1);
    expect(prisma.drmPackage.update).toHaveBeenCalledTimes(1);
    await service.idle();
  });

  it('lets the video be queued again after a failed attempt to queue it', async () => {
    const ensurePackage = jest.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValue({ status: 'QUEUED' });
    const { service } = setup(ensurePackage);
    await expect(service.enqueue('a1')).rejects.toThrow('db down');
    await service.enqueue('a1');
    expect(ensurePackage).toHaveBeenCalledTimes(2);
    await service.idle();
  });

  it('never leaves an unhandled rejection when queued in the background', async () => {
    const ensurePackage = jest.fn().mockRejectedValue(new Error('db down'));
    const { service } = setup(ensurePackage);
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    try {
      service.enqueueInBackground('a1');
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
