import { type IncomingMessage, type ServerResponse } from 'node:http';

type Next = (error?: unknown) => void;
type Request = IncomingMessage & { body?: unknown; originalUrl?: string };

/**
 * A JSON body reader with its own size limit, for the few routes that need more
 * than the API-wide 100 KB default (e.g. the bulk course import).
 *
 * Mount it with `app.use(path, largeJsonBody(limit))` before Nest's own parser is
 * registered (i.e. in bootstrap, before `listen`/`init`): it reads the stream to the
 * end, and body-parser skips a request whose stream has finished. Requests to the
 * path without a JSON body fall through untouched.
 */
export function largeJsonBody(limitBytes: number) {
  return (req: Request, res: ServerResponse, next: Next): void => {
    const type = String(req.headers['content-type'] ?? '').toLowerCase();
    if (req.method !== 'POST' || !type.startsWith('application/json')) return next();

    const declared = Number(req.headers['content-length'] ?? NaN);
    if (Number.isFinite(declared) && declared > limitBytes) {
      // Drain what the client is still sending, so it reads the 413 instead of a reset connection.
      req.resume();
      return tooLarge(res, limitBytes);
    }

    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk: Buffer) => {
      if (done) return;
      size += chunk.length;
      if (size > limitBytes) {
        done = true;
        tooLarge(res, limitBytes);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', (error) => {
      if (done) return;
      done = true;
      next(error);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      const text = Buffer.concat(chunks).toString('utf8');
      try {
        req.body = text.trim() === '' ? {} : JSON.parse(text);
      } catch {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ statusCode: 400, message: 'Request body is not valid JSON' }));
        return;
      }
      next();
    });
  };
}

function tooLarge(res: ServerResponse, limitBytes: number): void {
  res.statusCode = 413;
  res.setHeader('Content-Type', 'application/json');
  res.end(
    JSON.stringify({
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: `The request is larger than ${Math.round(limitBytes / 1024 / 1024)} MB`,
    }),
  );
}
