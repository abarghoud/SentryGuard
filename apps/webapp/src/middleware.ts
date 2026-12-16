import { NextRequest, NextResponse } from 'next/server';
import { proxy } from './locale-proxy';
import { buildCspHeader, isLocaleRoute } from './core/security/csp';

export function middleware(request: NextRequest): NextResponse {
  const response = isLocaleRoute(request.nextUrl.pathname)
    ? proxy(request)
    : NextResponse.next();

  if (response.status >= 300 && response.status < 400) {
    return response;
  }

  const isProduction = process.env.NODE_ENV === 'production';

  response.headers.set('Content-Security-Policy', buildCspHeader(isProduction));

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)'],
};
