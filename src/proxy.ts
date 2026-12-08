import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, readSessionToken } from '@/lib/session-token';

/**
 * Site-wide password (HTTP Basic Auth) for shared test/demo links.
 * Active only when SITE_USERNAME and SITE_PASSWORD are set (e.g. on Vercel); local dev stays open.
 */
export function proxy(request: NextRequest) {
  const user = process.env.SITE_USERNAME;
  const pass = process.env.SITE_PASSWORD;
  if (!user || !pass) return requireLogin(request);

  const header = request.headers.get('authorization') ?? '';
  if (header.startsWith('Basic ')) {
    try {
      const [u, ...rest] = atob(header.slice(6)).split(':');
      if (safeEqual(u, user) && safeEqual(rest.join(':'), pass)) return requireLogin(request);
    } catch {
      // malformed header → ask again
    }
  }
  return new NextResponse('Authentication required', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="MotoCare Pro (test)", charset="UTF-8"' },
  });
}

/** App sign-in: without a valid session cookie, every page goes to /login (which stays open). */
function requireLogin(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname === '/login' || /\.(png|jpe?g|gif|svg|ico|webp|txt|xml|webmanifest)$/i.test(pathname)) return NextResponse.next();
  if (readSessionToken(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  const url = new URL('/login', request.url);
  if (pathname !== '/') url.searchParams.set('next', pathname + search);
  return NextResponse.redirect(url);
}

/** Constant-time string compare (avoids leaking length/prefix via timing). */
function safeEqual(a: string, b: string) {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export const config = {
  // Everything except Next's static build files.
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
