import { Hono } from 'hono';
import { corsMiddleware } from '@/server/middleware/cors';

export const proxyRouter = new Hono();

const MAX_PROXY_BODY_BYTES = 64 * 1024; // 64 KB cap for JSON API payloads

interface AllowedRouteRule {
    pattern: RegExp;
    methods: ReadonlyArray<string>;
}

// Strict least-privilege whitelist of Cloudflare API routes required by the Deploy Wizard
const ALLOWED_ACCOUNT_ROUTES: ReadonlyArray<AllowedRouteRule> = [
    { pattern: /^accounts$/, methods: ['GET', 'HEAD'] },
    { pattern: /^accounts\/[^/]+\/d1\/database$/, methods: ['GET', 'POST'] },
    { pattern: /^accounts\/[^/]+\/workers\/scripts$/, methods: ['GET'] },
    { pattern: /^accounts\/[^/]+\/workers\/scripts\/[^/]+\/script-settings$/, methods: ['PATCH'] },
    { pattern: /^accounts\/[^/]+\/workers\/scripts\/[^/]+\/secrets$/, methods: ['GET', 'PUT'] },
    { pattern: /^accounts\/[^/]+\/workers\/scripts\/[^/]+\/subdomain$/, methods: ['POST'] },
    { pattern: /^accounts\/[^/]+\/workers\/subdomain$/, methods: ['GET'] },
    { pattern: /^accounts\/[^/]+\/workers\/domains$/, methods: ['PUT'] },
];

proxyRouter.use('/*', corsMiddleware());

proxyRouter.all('/*', async (c) => {
    c.header('Cache-Control', 'no-store');

    const cfToken = (
        c.req.header('x-cf-token') ||
        c.req.header('authorization')?.replace(/^Bearer\s+/i, '') ||
        ''
    ).trim();

    if (!cfToken) {
        return c.json(
            { success: false, errors: [{ message: 'Missing Cloudflare API Token in x-cf-token header' }] },
            401
        );
    }

    if (/[\r\n]/.test(cfToken)) {
        return c.json(
            { success: false, errors: [{ message: 'Bad request: Invalid characters in Cloudflare API Token' }] },
            400
        );
    }

    const url = new URL(c.req.url);
    const cfSubPath = url.pathname.replace(/^\/api\/cf\/proxy\/?/, '');

    // 1. Decode and validate URI encoding defensively
    let decodedSubPath: string;
    try {
        decodedSubPath = decodeURIComponent(cfSubPath);
    } catch {
        return c.json(
            { success: false, errors: [{ message: 'Bad request: Malformed URI encoding in request path' }] },
            400
        );
    }

    // 2. SSRF & Path Traversal Guard (block .., //, backslashes, null bytes, and double-encoding)
    const normalizedPath = decodedSubPath.replace(/\/+$/, '');
    const isAccountsPath = normalizedPath === 'accounts' || normalizedPath.startsWith('accounts/');
    const isZonesPath = normalizedPath === 'zones' || normalizedPath.startsWith('zones/');

    if (
        (!isAccountsPath && !isZonesPath) ||
        decodedSubPath.includes('..') ||
        decodedSubPath.includes('//') ||
        decodedSubPath.includes('\\') ||
        decodedSubPath.includes('\0') ||
        /%2e/i.test(decodedSubPath) ||
        /%2f/i.test(decodedSubPath)
    ) {
        return c.json(
            { success: false, errors: [{ message: 'Forbidden proxy endpoint: Only /accounts and /zones endpoints are allowed' }] },
            403
        );
    }

    // 3. Safety guard: /zones endpoint is strictly read-only (GET / HEAD)
    if (isZonesPath) {
        if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
            return c.json(
                { success: false, errors: [{ message: 'Forbidden proxy method: /zones endpoint is read-only' }] },
                405
            );
        }
        if (normalizedPath !== 'zones') {
            return c.json(
                { success: false, errors: [{ message: 'Forbidden proxy endpoint: Only root /zones listing is allowed' }] },
                403
            );
        }
    }

    // 4. Safety guard: Disallow downloading full Worker script bundle
    // (GET /accounts/{id}/workers/scripts/{scriptName} or .../content)
    const downloadScriptRegex = /^accounts\/[^/]+\/workers\/scripts\/[^/]+(?:\/content)?$/;
    if (c.req.method === 'GET' && downloadScriptRegex.test(normalizedPath)) {
        return c.json(
            {
                success: false,
                errors: [
                    {
                        message:
                            'Forbidden proxy endpoint: Downloading full Worker script bundle is disallowed. Use /accounts/{id}/workers/scripts to list scripts.',
                    },
                ],
            },
            400
        );
    }

    // 5. Enforce least-privilege route + method allowlist on /accounts/*
    if (isAccountsPath) {
        const matchedRule = ALLOWED_ACCOUNT_ROUTES.find((rule) => rule.pattern.test(normalizedPath));
        if (!matchedRule) {
            return c.json(
                { success: false, errors: [{ message: 'Forbidden proxy endpoint: Route is not in the allowed Cloudflare API whitelist' }] },
                403
            );
        }
        if (!matchedRule.methods.includes(c.req.method)) {
            return c.json(
                { success: false, errors: [{ message: `Forbidden proxy method: ${c.req.method} is not allowed on this endpoint` }] },
                405
            );
        }
    }

    const targetUrl = `https://api.cloudflare.com/client/v4/${cfSubPath}${url.search}`;

    try {
        let body: ArrayBuffer | undefined;
        if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
            const contentLength = Number(c.req.header('content-length') || '0');
            if (Number.isFinite(contentLength) && contentLength > MAX_PROXY_BODY_BYTES) {
                return c.json(
                    { success: false, errors: [{ message: 'Payload too large: Request body exceeds 64KB limit' }] },
                    413
                );
            }

            const buf = await c.req.arrayBuffer();
            if (buf.byteLength > MAX_PROXY_BODY_BYTES) {
                return c.json(
                    { success: false, errors: [{ message: 'Payload too large: Request body exceeds 64KB limit' }] },
                    413
                );
            }
            if (buf.byteLength > 0) {
                body = buf;
            }
        }

        // Forward client Content-Type dynamically
        const clientContentType = c.req.header('content-type');
        const reqHeaders: Record<string, string> = {
            Authorization: `Bearer ${cfToken}`,
        };
        if (clientContentType) {
            reqHeaders['Content-Type'] = clientContentType;
        }

        const cfRes = await fetch(targetUrl, {
            method: c.req.method,
            headers: reqHeaders,
            body,
        });

        // Handle 204 / 304 response without body
        if (cfRes.status === 204 || cfRes.status === 304) {
            return new Response(null, {
                status: cfRes.status,
                headers: { 'Cache-Control': 'no-store' },
            });
        }

        const data = await cfRes.arrayBuffer();
        const responseHeaders = new Headers({ 'Cache-Control': 'no-store' });
        const resContentType = cfRes.headers.get('content-type');
        if (resContentType) {
            responseHeaders.set('Content-Type', resContentType);
        }

        return new Response(data, {
            status: cfRes.status,
            headers: responseHeaders,
        });
    } catch (err: any) {
        return c.json(
            { success: false, errors: [{ message: err.message || 'Cloudflare proxy error' }] },
            500
        );
    }
});
