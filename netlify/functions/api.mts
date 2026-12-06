import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Config, Context } from '@netlify/functions';
import { createApp } from '../../server/app.ts';

/**
 * Runs the DRUZHBA Express API inside a Netlify Function.
 * The app listens on a loopback port that lives as long as the function instance;
 * each incoming request is forwarded to it unchanged.
 */
let baseUrlPromise: Promise<string> | null = null;

function startApp(): Promise<string> {
  if (!baseUrlPromise) {
    baseUrlPromise = new Promise((resolve, reject) => {
      const server = http.createServer(createApp());
      server.keepAliveTimeout = 60_000;
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address() as AddressInfo;
        resolve(`http://127.0.0.1:${port}`);
      });
    });
  }
  return baseUrlPromise;
}

// Headers fetch() manages itself, plus hop-by-hop headers it refuses outright (e.g. `expect: 100-continue`)
const SKIP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'keep-alive',
  'expect',
  'upgrade',
  'proxy-connection',
  'te',
  'trailer',
]);

export default async (req: Request, context: Context): Promise<Response> => {
  const baseUrl = await startApp();
  const url = new URL(req.url);

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    if (!SKIP_REQUEST_HEADERS.has(key.toLowerCase())) headers.set(key, value);
  });
  headers.set('x-forwarded-host', url.host);
  headers.set('x-forwarded-proto', url.protocol.replace(':', ''));
  if (context.ip) headers.set('x-forwarded-for', context.ip);

  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const upstream = await fetch(`${baseUrl}${url.pathname}${url.search}`, {
    method: req.method,
    headers,
    body: hasBody ? await req.arrayBuffer() : undefined,
    redirect: 'manual',
  });

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    if (key.toLowerCase() !== 'set-cookie' && key.toLowerCase() !== 'content-length') responseHeaders.set(key, value);
  });
  for (const cookie of upstream.headers.getSetCookie()) responseHeaders.append('set-cookie', cookie);

  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
};

export const config: Config = {
  path: ['/api/*', '/uploads/*'],
};
