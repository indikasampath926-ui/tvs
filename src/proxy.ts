import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, readSessionToken } from '@/lib/session-token';

/**
 * Every page needs the app sign-in; without it the browser goes straight to the login form.
 * (The old extra browser password box, SITE_USERNAME / SITE_PASSWORD, has been removed.)
 */
export function proxy(request: NextRequest) {
  return requireLogin(request);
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

export const config = {
  // Everything except Next's static build files.
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
