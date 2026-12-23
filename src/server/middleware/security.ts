import type { MiddlewareHandler } from 'hono';

export const securityHeadersMiddleware = (): MiddlewareHandler => {
    return async (c, next) => {
        await next();
        c.header('X-Content-Type-Options', 'nosniff');
        c.header('X-Frame-Options', 'DENY');
        c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
        c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
        c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        c.header(
            'Content-Security-Policy',
            "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self' https://api.github.com;"
        );
    };
};
