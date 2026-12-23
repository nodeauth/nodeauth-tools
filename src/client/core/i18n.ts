import { ZH_I18N, EN_I18N } from '@/shared/i18n';

export type Language = 'zh' | 'en';

export function getCurrentLang(): Language {
    return window.location.pathname.startsWith('/cn') ? 'zh' : 'en';
}

export function getI18nDict(): Record<string, string> {
    return getCurrentLang() === 'zh' ? ZH_I18N : EN_I18N;
}

export function toggleLang(): void {
    const isZh = getCurrentLang() === 'zh';
    const targetPath = isZh ? '/' : '/cn/';
    window.location.href = targetPath + window.location.search + window.location.hash;
}

export function applyLang(force = false): void {
    const lang = getCurrentLang();
    const expectedDomLang = lang === 'zh' ? 'zh-CN' : 'en';

    // Optimization: Skip redundant DOM queries and rewrites if already SSR-rendered by Cloudflare HTMLRewriter
    if (!force && document.documentElement.lang === expectedDomLang) {
        return;
    }

    const dict = lang === 'zh' ? ZH_I18N : EN_I18N;
    document.documentElement.lang = expectedDomLang;
    if (dict.page_title) document.title = dict.page_title;

    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && dict.page_description) {
        metaDesc.setAttribute('content', dict.page_description);
    }

    const attrMap: Record<string, 'innerHTML' | 'placeholder' | 'title' | 'href'> = {
        'data-i18n': 'innerHTML',
        'data-placeholder': 'placeholder',
        'data-i18n-title': 'title',
        'data-i18n-href': 'href',
    };

    Object.entries(attrMap).forEach(([attr, prop]) => {
        document.querySelectorAll(`[${attr}]`).forEach((el) => {
            const key = el.getAttribute(attr);
            if (key && dict[key]) {
                (el as any)[prop] = dict[key];
            }
        });
    });
}
