import { NotFoundException } from '@nestjs/common';
import { type Request, type Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { StorageReadError, type ReadTarget, type StorageService } from './storage.service';

/**
 * Writes a stored file to the response. Object-store files are streamed through this API
 * (one byte range at a time when the player asks), so the browser only ever sees the API's
 * own URL: never a storage host, bucket, object key or storage signature.
 */
export async function sendStored(
  storage: StorageService,
  req: Request,
  res: Response,
  target: ReadTarget,
  headers: Record<string, string>,
): Promise<void> {
  if (target.type === 'file') {
    // sendFile handles Range itself. Dev uploads live in .storage/, hence dotfiles.
    res.sendFile(target.path, { dotfiles: 'allow', headers });
    return;
  }

  let object;
  try {
    object = await storage.openObject(target.key, req.headers.range);
  } catch (error) {
    if (error instanceof StorageReadError && error.status === 416) {
      res.status(416).set(headers).end();
      return;
    }
    if (error instanceof StorageReadError) throw new NotFoundException();
    throw error;
  }

  res.status(object.status).set({ ...headers, 'Accept-Ranges': 'bytes' });
  if (object.contentLength !== undefined) res.setHeader('Content-Length', String(object.contentLength));
  if (object.contentRange) res.setHeader('Content-Range', object.contentRange);
  // A player that seeks or closes cancels the request; stop reading from storage then too.
  await pipeline(object.body, res).catch(() => {
    object.body.destroy();
    if (!res.writableEnded) res.destroy();
  });
}
