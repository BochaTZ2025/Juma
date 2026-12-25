import type { Request, Response } from 'express';
import { createExpressApp } from '../server.ts';

let appPromise: ReturnType<typeof createExpressApp> | null = null;

export default async function handler(req: Request, res: Response) {
  try {
    if (!appPromise) {
      appPromise = createExpressApp({ withWebSockets: false, serveStatic: false });
    }
    const { app } = await appPromise;
    app(req, res);
  } catch (err) {
    console.error('[WinPari Vercel API] Initialization failed:', err);
    if (!res.headersSent) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Server initialization error',
      });
    }
  }
}
