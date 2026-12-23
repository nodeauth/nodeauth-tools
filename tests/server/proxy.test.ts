// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Hono } from 'hono';
import { proxyRouter } from '@/server/routes/proxy';

/**
 * Server-Side Cloudflare Proxy Security & Guard Unit Tests
 *
 * Core Objectives:
 * Verify security defenses of the /api/cf/proxy route,
 * ensuring credential validation, strict whitelist enforcement, SSRF/path-traversal protection, and CORS scoping.
 *
 * Key Verification Points:
 * 1. Missing x-cf-token header returns 401.
 * 2. Strict whitelist: only allow /accounts and subpaths; non-whitelisted routes return 403.
 * 3. Block path traversal attempts (.. or //) to prevent SSRF privilege escalation.
 * 4. CORS origin whitelist: only trust official domains and local development origins.
 */

describe('Server-Side Proxy Security & Guard', () => {
    let app: Hono;

    beforeEach(() => {
        vi.restoreAllMocks();
        app = new Hono();
        app.route('/api/cf/proxy', proxyRouter);
    });

    /**
     * Case 01: Block requests missing API token
     */
    it('should return 401 when x-cf-token header is missing', async () => {
        const res = await app.request('/api/cf/proxy/accounts', {
            method: 'GET',
        });

        expect(res.status).toBe(401);
        const data = await res.json();
        expect(data.success).toBe(false);
        expect(data.errors[0].message).toContain('Missing Cloudflare API Token');
    });

    /**
     * Case 02: Block non-whitelisted paths (403 Forbidden)
     * Target: Prevent attackers from using proxy gateway to probe global Cloudflare endpoints (/user, /memberships, etc.).
     */
    it('should return 403 when requesting non-whitelisted endpoint', async () => {
        const forbiddenPaths = [
            '/api/cf/proxy/user',
            '/api/cf/proxy/memberships',
            '/api/cf/proxy/account', // Missing 's', non-standard path
        ];

        for (const path of forbiddenPaths) {
            const res = await app.request(path, {
                method: 'GET',
                headers: { 'x-cf-token': 'cf_test_token' },
            });
            expect(res.status).toBe(403);
            const data = await res.json();
            expect(data.errors[0].message).toContain('Forbidden proxy endpoint');
        }
    });

    /**
     * Case 02b: /zones endpoint read-only security protection (405 Method Not Allowed)
     * Target: Allow GET /zones to query Zone ID, but strictly forbid POST/PUT/DELETE modifying DNS zones via proxy.
     */
    it('should allow GET /zones but block non-GET methods with 405', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(JSON.stringify({ success: true, result: [] }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            })
        );

        const getRes = await app.request('/api/cf/proxy/zones?account.id=test_acc', {
            method: 'GET',
            headers: { 'x-cf-token': 'cf_test_token' },
        });
        expect(getRes.status).toBe(200);

        const postRes = await app.request('/api/cf/proxy/zones', {
            method: 'POST',
            headers: { 'x-cf-token': 'cf_test_token' },
            body: JSON.stringify({ name: 'test.com' }),
        });
        expect(postRes.status).toBe(405);
        const data = await postRes.json();
        expect(data.errors[0].message).toContain('read-only');
    });

    /**
     * Case 03: SSRF and path traversal attack interception (403 Forbidden)
     */
    it('should block path traversal attempts with .. or //', async () => {
        const attackPaths = [
            '/api/cf/proxy/accounts/..%2Fzones',
            '/api/cf/proxy/accounts//d1/database',
        ];

        for (const path of attackPaths) {
            const res = await app.request(path, {
                method: 'GET',
                headers: { 'x-cf-token': 'cf_test_token' },
            });
            expect(res.status).toBe(403);
        }
    });

    /**
     * Case 04: Forward valid /accounts requests to Cloudflare API with Bearer authorization
     */
    it('should forward valid /accounts request to Cloudflare API with Bearer authorization', async () => {
        let capturedTargetUrl = '';
        let capturedAuthHeader = '';

        vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (url, init) => {
            capturedTargetUrl = String(url);
            const headers = init?.headers as Record<string, string>;
            capturedAuthHeader = headers?.['Authorization'] || '';
            return new Response(JSON.stringify({ success: true, result: [] }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        });

        const res = await app.request('/api/cf/proxy/accounts/12345/d1/database?limit=10', {
            method: 'GET',
            headers: { 'x-cf-token': 'valid_cf_token' },
        });

        expect(res.status).toBe(200);
        expect(capturedTargetUrl).toBe('https://api.cloudflare.com/client/v4/accounts/12345/d1/database?limit=10');
        expect(capturedAuthHeader).toBe('Bearer valid_cf_token');
    });

    /**
     * Case 05: Strict CORS domain whitelist verification
     * Target: Confirm only tools.nodeauth.io and local dev are allowed; reject unauthorized origins and wildcard workers.dev domains.
     */
    it('should apply strict CORS origin whitelist', async () => {
        // Legitimate domain
        const resAllowed = await app.request('/api/cf/proxy/accounts', {
            method: 'OPTIONS',
            headers: {
                Origin: 'https://tools.nodeauth.io',
                'Access-Control-Request-Method': 'GET',
            },
        });
        expect(resAllowed.headers.get('Access-Control-Allow-Origin')).toBe('https://tools.nodeauth.io');

        // Unauthorized external domain is blocked
        const resBlocked = await app.request('/api/cf/proxy/accounts', {
            method: 'OPTIONS',
            headers: {
                Origin: 'https://attacker-tenant.nodeauth-tools.workers.dev',
                'Access-Control-Request-Method': 'GET',
            },
        });
        expect(resBlocked.headers.get('Access-Control-Allow-Origin')).toBeNull();
    });

    /**
     * Case 06: Block full Worker script bundle download (GET /accounts/{id}/workers/scripts/{scriptName})
     * Target: Prevent clients from downloading large script bundles causing long network delays or timeouts.
     * Also verifies trailing slash bypass defense.
     */
    it('should block downloading full worker script bundle with 400 (including trailing slash)', async () => {
        // Without trailing slash
        const res = await app.request('/api/cf/proxy/accounts/12345/workers/scripts/nodeauth-byos', {
            method: 'GET',
            headers: { 'x-cf-token': 'cf_test_token' },
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.success).toBe(false);
        expect(data.errors[0].message).toContain('Downloading full Worker script bundle is disallowed');

        // With trailing slash
        const resTrailing = await app.request('/api/cf/proxy/accounts/12345/workers/scripts/nodeauth-byos/', {
            method: 'GET',
            headers: { 'x-cf-token': 'cf_test_token' },
        });

        expect(resTrailing.status).toBe(400);
        const dataTrailing = await resTrailing.json();
        expect(dataTrailing.success).toBe(false);
        expect(dataTrailing.errors[0].message).toContain('Downloading full Worker script bundle is disallowed');
    });

    /**
     * Case 07: Handle malformed URI encoding defensively (400 Bad Request)
     */
    it('should return 400 Bad Request when path contains malformed URI encoding', async () => {
        const res = await app.request('/api/cf/proxy/accounts/%FF/test', {
            method: 'GET',
            headers: { 'x-cf-token': 'cf_test_token' },
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.success).toBe(false);
        expect(data.errors[0].message).toContain('Malformed URI encoding');
    });

    /**
     * Case 08: Enforce least-privilege /accounts/* route & method whitelist
     */
    it('should block non-whitelisted /accounts subpaths and destructive methods', async () => {
        const forbiddenRoutes = [
            { method: 'GET', path: '/api/cf/proxy/accounts/12345/r2/buckets', expected: 403 },
            { method: 'DELETE', path: '/api/cf/proxy/accounts/12345/d1/database/db-uuid', expected: 403 },
            { method: 'DELETE', path: '/api/cf/proxy/accounts/12345/workers/scripts/nodeauth-byos', expected: 403 },
            { method: 'DELETE', path: '/api/cf/proxy/accounts/12345/workers/scripts/nodeauth-byos/secrets', expected: 405 },
            { method: 'GET', path: '/api/cf/proxy/accounts/12345/workers/scripts/nodeauth-byos/content', expected: 400 },
            { method: 'GET', path: '/api/cf/proxy/zones/zone_123/dns_records', expected: 403 },
        ];

        for (const item of forbiddenRoutes) {
            const res = await app.request(item.path, {
                method: item.method,
                headers: { 'x-cf-token': 'cf_test_token' },
            });
            expect(res.status, `${item.method} ${item.path}`).toBe(item.expected);
            expect(res.headers.get('cache-control')).toBe('no-store');
        }
    });

    /**
     * Case 09: Enforce 64KB request payload cap and Cache-Control: no-store
     */
    it('should reject oversized request payloads with 413 and attach no-store cache headers', async () => {
        const oversizedPayload = 'x'.repeat(70 * 1024);
        const res = await app.request('/api/cf/proxy/accounts/12345/d1/database', {
            method: 'POST',
            headers: {
                'x-cf-token': 'cf_test_token',
                'Content-Type': 'application/json',
            },
            body: oversizedPayload,
        });

        expect(res.status).toBe(413);
        expect(res.headers.get('cache-control')).toBe('no-store');
    });
});
