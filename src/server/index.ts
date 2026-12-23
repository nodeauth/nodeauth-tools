import { Hono } from 'hono';
import { proxyRouter } from '@/server/routes/proxy';
import { securityHeadersMiddleware } from '@/server/middleware/security';
import {
    ZH_I18N,
    ZH_LD_JSON,
    ZH_TITLE,
    ZH_DESCRIPTION,
    ZH_URL,
} from '@/shared/i18n';

interface Env {
    ASSETS: {
        fetch: (request: Request) => Promise<Response>;
    };
    ALLOWED_ORIGIN?: string;
}

const app = new Hono<{ Bindings: Env }>();

// =============================================================================
// Security Headers Middleware (Clickjacking, MIME Sniffing, and CSP Protection)
// =============================================================================
app.use('*', securityHeadersMiddleware());

// =============================================================================
// Canonical Language & Trailing Slash Redirects
// =============================================================================
app.get('/en', (c) => {
    const search = new URL(c.req.url).search;
    return c.redirect(`/${search}`, 301);
});
app.get('/en/', (c) => {
    const search = new URL(c.req.url).search;
    return c.redirect(`/${search}`, 301);
});
app.get('/cn', (c) => {
    const search = new URL(c.req.url).search;
    return c.redirect(`/cn/${search}`, 301);
});

// =============================================================================
// API Routes
// =============================================================================
app.route('/api/cf/proxy', proxyRouter);

// =============================================================================
// Edge Page Localization: /cn/
// =============================================================================
function localizeToChinese(response: Response): Response {
    const rewriteAttr = (sourceAttr: string, targetAttr: string): HTMLRewriterElementContentHandlers => ({
        element(el) {
            const key = el.getAttribute(sourceAttr);
            const value = key ? ZH_I18N[key] : undefined;
            if (value) el.setAttribute(targetAttr, value);
        },
    });

    const setMetaAttr = (attr: string, value: string): HTMLRewriterElementContentHandlers => ({
        element(el) {
            el.setAttribute(attr, value);
        },
    });

    return new HTMLRewriter()
        .on('html', setMetaAttr('lang', 'zh-CN'))
        .on('title', {
            element(el) {
                el.setInnerContent(ZH_TITLE);
            },
        })
        .on('meta[name="description"]', setMetaAttr('content', ZH_DESCRIPTION))
        .on('link[rel="canonical"]', setMetaAttr('href', ZH_URL))
        .on('meta[property="og:locale"]', setMetaAttr('content', 'zh_CN'))
        .on('meta[property="og:url"], meta[name="twitter:url"]', setMetaAttr('content', ZH_URL))
        .on('meta[property="og:title"], meta[name="twitter:title"]', setMetaAttr('content', ZH_TITLE))
        .on('meta[property="og:description"], meta[name="twitter:description"]', setMetaAttr('content', ZH_DESCRIPTION))
        .on('script#ld-json', {
            element(el) {
                el.setInnerContent(JSON.stringify(ZH_LD_JSON).replace(/</g, '\\u003c'));
            },
        })
        .on('[data-i18n]', {
            element(el) {
                const key = el.getAttribute('data-i18n');
                const value = key ? ZH_I18N[key] : undefined;
                if (value) el.setInnerContent(value, { html: true });
            },
        })
        .on('[data-placeholder]', rewriteAttr('data-placeholder', 'placeholder'))
        .on('[data-i18n-title]', rewriteAttr('data-i18n-title', 'title'))
        .on('[data-i18n-href]', rewriteAttr('data-i18n-href', 'href'))
        .transform(response);
}

app.get('/cn/', async (c) => {
    const url = new URL(c.req.url);
    const rootRequest = new Request(`${url.origin}/`, {
        method: c.req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: c.req.raw.headers,
    });
    const assetResponse = await c.env.ASSETS.fetch(rootRequest);
    if (!assetResponse.ok) return assetResponse;
    return localizeToChinese(assetResponse);
});

// =============================================================================
// Static Assets Fallthrough & XML MIME Header
// =============================================================================
app.all('*', async (c) => {
    const response = await c.env.ASSETS.fetch(c.req.raw);

    const pathname = new URL(c.req.url).pathname;
    if (response.ok && pathname.endsWith('.xml')) {
        const headers = new Headers(response.headers);
        headers.set('Content-Type', 'application/xml; charset=utf-8');
        return new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers,
        });
    }

    return response;
});

export default app;
