import type { ReliefGridWorkerEnv } from './types';

const HELPER_PATHS = new Set([
  '/__/auth/handler',
  '/__/auth/handler.js',
  '/__/auth/iframe',
  '/__/auth/iframe.js',
  '/__/auth/experiments.js',
  '/__/firebase/init.json',
]);

// Firebase redirect sign-in requires the helper to share the app origin.
// Fix the upstream project and pass only the helper's request headers.
export async function handleFirebaseAuthHelper(
  request: Request,
  url: URL,
  env: ReliefGridWorkerEnv,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const noStore = { 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
  if (env.RELIEFGRID_FIREBASE_ENABLED !== 'true' || env.FIREBASE_AUTH_PROXY_ENABLED !== 'true' || !HELPER_PATHS.has(url.pathname)) {
    return new Response('Not found', { status: 404, headers: noStore });
  }
  if (request.method !== 'GET' && request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: { ...noStore, Allow: 'GET, POST' } });
  }
  const project = env.FIREBASE_PROJECT_ID?.trim();
  if (!project || !/^[a-z][a-z0-9-]+$/.test(project)) {
    return new Response('Authentication unavailable', { status: 503, headers: noStore });
  }
  const upstream = new URL(`https://${project}.firebaseapp.com`);
  upstream.pathname = url.pathname;
  upstream.search = url.search;
  const headers = new Headers();
  for (const name of ['accept', 'content-type']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  try {
    const response = await fetchFn(upstream, {
      method: request.method,
      headers,
      body: request.body,
      redirect: 'manual',
    });
    const responseHeaders = new Headers(noStore);
    for (const name of ['content-type', 'location']) {
      const value = response.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  } catch {
    return new Response('Authentication unavailable', { status: 502, headers: noStore });
  }
}
