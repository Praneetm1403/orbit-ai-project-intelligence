import type { RequestHandler } from 'express';
import helmet from 'helmet';

/**
 * Security headers (helmet), including a Content Security Policy: defense in depth against
 * XSS. React already escapes everything it renders; the CSP means that even if a script
 * were injected somehow, the browser would refuse to run it or send data elsewhere.
 *
 * The policy allows only Orbit's own origin:
 * - scripts and fonts: only files Orbit serves (no inline scripts, no CDNs, no eval);
 * - styles: own files, plus inline `style` attributes, which React uses for small dynamic
 *   values (animation delays, the graph's node positions). Those can't run code;
 * - connections: only Orbit's /api. The AI provider is called by the server, not the browser;
 * - images: own files and data: URLs (inline SVG icons);
 * - no plugins, no framing by other sites (clickjacking), forms post only to Orbit.
 *
 * HSTS (HTTPS only, for a year) is sent only in production, where Render serves HTTPS.
 */
export function securityHeaders(options: { production: boolean }): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(options.production ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    strictTransportSecurity: options.production ? { maxAge: 31_536_000 } : false,
    // Orbit needs no cross-origin embedding; the defaults (same-origin) are right.
  });
}
