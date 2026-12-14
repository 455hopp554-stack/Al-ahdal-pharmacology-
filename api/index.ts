import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../server/createApiApp.ts';

const apiApp = createApiApp({ enableCompression: false });

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const vpath = parsed.searchParams.get('__vpath');
      if (vpath !== null) {
        parsed.searchParams.delete('__vpath');
        const qs = parsed.searchParams.toString();
        const cleanPath = vpath.replace(/^\/+/, '');
        req.url = `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
      }
    } catch {
      // Preserve original req.url if URL parsing fails
    }
  }
  return (apiApp as unknown as (req: IncomingMessage, res: ServerResponse) => void)(req, res);
}
