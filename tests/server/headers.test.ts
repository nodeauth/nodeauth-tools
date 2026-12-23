// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { securityHeadersMiddleware } from '@/server/middleware/security';

describe('Server Security Headers Middleware', () => {
    let app: Hono;

    beforeEach(() => {
        app = new Hono();
        app.use('*', securityHeadersMiddleware());
        app.get('/', (c) => c.html('<html><body>Hello</body></html>'));
        app.get('/en', (c) => c.redirect('/', 301));
    });

    it('should inject standard security headers on HTML responses', async () => {
        const res = await app.request('/');

        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('x-frame-options')).toBe('DENY');
        expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
        expect(res.headers.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=()');
        expect(res.headers.get('strict-transport-security')).toContain('max-age=31536000');

        const csp = res.headers.get('content-security-policy') || '';
        expect(csp).toContain("default-src 'self'");
        expect(csp).toContain("script-src 'self';");
        expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
        expect(csp).toContain("frame-ancestors 'none'");
        expect(csp).toContain("base-uri 'self'");
        expect(csp).toContain("object-src 'none'");
    });

    it('should inject security headers on redirect responses as well', async () => {
        const res = await app.request('/en');

        expect(res.status).toBe(301);
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('x-frame-options')).toBe('DENY');
    });
});
