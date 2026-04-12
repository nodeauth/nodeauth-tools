interface Env {
    ASSETS: {
        fetch: (request: Request) => Promise<Response>;
    };
}

const ORIGIN = 'https://tools.nodeauth.io';
const ZH_URL = `${ORIGIN}/cn/`;
const ZH_TITLE = 'NodeAuth BYOS 部署辅助工具';
const ZH_DESCRIPTION =
    'NodeAuth BYOS 部署辅助工具（支持 Cloudflare Worker 与自托管部署）。免费浏览器本地开发工具集：生成高强度 JWT_SECRET 密钥、Base64/Hex 编码，以及基于 AES-256-GCM 与 PBKDF2 的环境变量批量加密。';

const ZH_LD_JSON = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: ZH_TITLE,
    url: ZH_URL,
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Web',
    inLanguage: 'zh-CN',
    description: ZH_DESCRIPTION,
    image: `${ORIGIN}/og-image.png`,
    featureList: [
        '高强度随机 JWT_SECRET 与 ENCRYPTION_KEY 密钥生成',
        'Base64 与 Hex 环境变量前缀编码',
        '支持 PBKDF2 密钥派生与 Logic Lock 的 AES-256-GCM 批量加密',
        '100% 浏览器本地 Web Crypto API 执行，零数据上传',
    ],
    offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
    },
    publisher: {
        '@type': 'Organization',
        name: 'NextMatrix LLC',
        url: 'https://nextmatrix.app/',
    },
};

const ZH_I18N: Record<string, string> = {
    page_title: ZH_TITLE,
    page_subtitle: '本地生成密钥与加密环境变量，用于 Cloudflare Workers 及 Docker 部署配置。',
    header_sub: '部署辅助工具',
    nav_random: '随机密钥',
    nav_base64: 'Base64 编码',
    nav_hex: 'Hex 编码',
    nav_aes: 'AES 批量加密',
    t1_title: '随机密钥生成',
    t1_subtitle: '用于生成高强度的 JWT_SECRET 或 ENCRYPTION_KEY。',
    t1_length: '密钥长度：',
    t1_label: '生成的安全字符串：',
    btn_regenerate: '重新生成 (Regenerate)',
    t2_title: 'Base64 编码',
    t2_subtitle: '将环境变量包装为 base64: 前缀格式。',
    t2_label: '输入原始变量：',
    t2_ph: '输入环境变量...',
    t2_out_label: '编码输出：',
    t_hex_title: 'Hex 编码',
    t_hex_subtitle: '将敏感值转换为十六进制 hex: 格式。',
    t3_title: 'AES 批量加密',
    t3_subtitle: '支持多行 KEY=VALUE 解析。浏览器本地并行计算，安全可靠。',
    t3_secret_label: '根密钥 (明文 JWT_SECRET)：',
    t3_secret_ph: '填入刚才生成的 64 位密钥...',
    t3_license_toggle: '老用户兼容选项（可选：NODEAUTH_LICENSE）',
    t3_license_label: '旧版授权证书 (NODEAUTH_LICENSE，可选)：',
    t3_license_ph: '新部署请留空...',
    t3_license_hint: '仅当服务端环境变量配置了 NODEAUTH_LICENSE 时需要填写；新部署请留空（切勿填入 NA-XXXX Pro 授权码）。离开输入框自动保存在本地。',
    t3_target_label: '待加密环境变量 (支持多行、KEY=VALUE 格式)：',
    t3_target_ph: '示例\nabc@example.com\n- OAUTH_GOOGLE_CLIENT_ID=357284972762-oogleusercontent.com',
    t3_out_label: 'AES 加密输出 (aes:iv:tag:cipher)：',
    ready_status: '准备就绪',
    btn_encrypt: '执行加密',
    btn_copy_tips: '点击复制',
    lang_btn_title: 'Switch to English',
    link_website: 'NodeAuth',
    link_demo: '在线演示',
    link_license: '授权中心',
    link_wiki: 'Wiki文档',
    link_tools: '部署工具',
    footer_links_heading: 'NodeAuth 生态链接',
    url_website: 'https://nodeauth.io/cn/',
    url_wiki: 'https://wiki.nodeauth.io/cn/',
    seo_heading: '专为 NodeAuth BYOS 与 Cloudflare Worker 部署打造',
    seo_lead:
        '所有密钥生成、编码转换与 AES-256-GCM 加密均严格在您的浏览器本地通过 Web Crypto API 完成，任何敏感密钥与环境变量都不会上传至服务器。',
    seo_c1_title: '随机 JWT 与加密密钥生成',
    seo_c1_desc:
        '一键生成 256-bit、512-bit 或 1024-bit 密码学安全随机字符串，适用于 JWT_SECRET 与 ENCRYPTION_KEY。',
    seo_c2_title: 'Base64 与 Hex 环境变量编码',
    seo_c2_desc:
        '将包含换行符或特殊字符的敏感环境变量转换为符合 NodeAuth 解析规范的 base64: 或 hex: 格式。',
    seo_c3_title: 'AES-256-GCM 批量并行加密',
    seo_c3_desc:
        '支持多行 KEY=VALUE 解析，结合 100k 次 PBKDF2 派生与可选 NODEAUTH_LICENSE Logic Lock 授权锁机制。',
    seo_c4_title: '纯本地零上传安全保障',
    seo_c4_desc:
        '纯静态前端工具集，无任何后端存储或数据传输，离线状态下同样可用于 BYOS 与 Cloudflare Worker 配置。',
};

/** Localize an English HTML asset response into Simplified Chinese (/cn/). */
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
                el.setInnerContent(JSON.stringify(ZH_LD_JSON));
            },
        })
        .on('[data-i18n]', {
            element(el) {
                const key = el.getAttribute('data-i18n');
                const value = key ? ZH_I18N[key] : undefined;
                if (value) el.setInnerContent(value);
            },
        })
        .on('[data-placeholder]', rewriteAttr('data-placeholder', 'placeholder'))
        .on('[data-i18n-title]', rewriteAttr('data-i18n-title', 'title'))
        .on('[data-i18n-href]', rewriteAttr('data-i18n-href', 'href'))
        .transform(response);
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const url = new URL(request.url);
        const { pathname, search } = url;

        // Normalize /en and /en/ to canonical English root /
        if (pathname === '/en' || pathname === '/en/') {
            return Response.redirect(`${url.origin}/${search}`, 301);
        }

        // Normalize /cn to canonical Chinese root /cn/
        if (pathname === '/cn') {
            return Response.redirect(`${url.origin}/cn/${search}`, 301);
        }

        // Edge-localized Chinese entry at /cn/
        if (pathname === '/cn/') {
            const rootRequest = new Request(`${url.origin}/`, {
                method: request.method === 'HEAD' ? 'HEAD' : 'GET',
                headers: request.headers,
            });
            const assetResponse = await env.ASSETS.fetch(rootRequest);
            if (!assetResponse.ok) return assetResponse;
            return localizeToChinese(assetResponse);
        }

        const response = await env.ASSETS.fetch(request);

        // Ensure XML responses carry explicit XML Content-Type for search engines
        if (pathname.endsWith('.xml')) {
            const headers = new Headers(response.headers);
            headers.set('Content-Type', 'application/xml; charset=utf-8');
            return new Response(response.body, {
                status: response.status,
                statusText: response.statusText,
                headers,
            });
        }

        return response;
    },
};
