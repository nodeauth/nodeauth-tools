import { describe, it, expect, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { ZH_I18N, ZH_LD_JSON } from '@/shared/i18n/zh';
import { EN_I18N } from '@/shared/i18n/en';
import { applyLang } from '@/client/core/i18n';

describe('i18n comprehensive audit', () => {
    it('ZH_I18N and EN_I18N must have exact same keys', () => {
        const zhKeys = Object.keys(ZH_I18N).sort();
        const enKeys = Object.keys(EN_I18N).sort();

        const inZhNotEn = zhKeys.filter(k => !(k in EN_I18N));
        const inEnNotZh = enKeys.filter(k => !(k in ZH_I18N));

        expect(inZhNotEn, 'Keys in ZH_I18N but missing in EN_I18N').toEqual([]);
        expect(inEnNotZh, 'Keys in EN_I18N but missing in ZH_I18N').toEqual([]);
        expect(zhKeys.length).toBe(enKeys.length);
    });

    it('all data-i18n, data-placeholder, data-i18n-title, data-i18n-href in index.html must exist in dictionaries', () => {
        const htmlPath = path.resolve(__dirname, '../../index.html');
        const html = fs.readFileSync(htmlPath, 'utf-8');

        const i18nKeys = Array.from(html.matchAll(/data-i18n="([^"]+)"/g), m => m[1]);
        const plhKeys = Array.from(html.matchAll(/data-placeholder="([^"]+)"/g), m => m[1]);
        const titleKeys = Array.from(html.matchAll(/data-i18n-title="([^"]+)"/g), m => m[1]);
        const hrefKeys = Array.from(html.matchAll(/data-i18n-href="([^"]+)"/g), m => m[1]);

        const allReferencedKeys = new Set([...i18nKeys, ...plhKeys, ...titleKeys, ...hrefKeys]);
        const missingInZh: string[] = [];
        const missingInEn: string[] = [];

        for (const key of allReferencedKeys) {
            if (!(key in ZH_I18N)) missingInZh.push(key);
            if (!(key in EN_I18N)) missingInEn.push(key);
        }

        expect(missingInZh, 'Keys in HTML missing in ZH_I18N').toEqual([]);
        expect(missingInEn, 'Keys in HTML missing in EN_I18N').toEqual([]);
    });

    it('identifies unused or redundant keys', () => {
        const htmlPath = path.resolve(__dirname, '../../index.html');
        const html = fs.readFileSync(htmlPath, 'utf-8');

        // Check client src as well
        const clientDir = path.resolve(__dirname, '../../src/client');
        function getAllTsFiles(dir: string): string[] {
            let files: string[] = [];
            for (const item of fs.readdirSync(dir)) {
                const full = path.join(dir, item);
                if (fs.statSync(full).isDirectory()) {
                    files = files.concat(getAllTsFiles(full));
                } else if (full.endsWith('.ts')) {
                    files.push(full);
                }
            }
            return files;
        }

        const clientCode = getAllTsFiles(clientDir)
            .map(f => fs.readFileSync(f, 'utf-8'))
            .join('\n');

        const allCode = html + '\n' + clientCode;

        const zhKeys = Object.keys(ZH_I18N);
        const unusedKeys = zhKeys.filter(key => {
            // Check if key is used in HTML attributes or client code (e.g. dict.key or dict['key'])
            const inHtml = allCode.includes(`"${key}"`) || allCode.includes(`'${key}'`) || allCode.includes(`.${key}`);
            return !inHtml;
        });

        console.log('Potentially unused i18n keys:', unusedKeys);
        expect(unusedKeys, 'All defined i18n keys should be referenced').toEqual([]);

        // Reverse check: every dict.<key> referenced in client code must exist in both dictionaries
        const referencedDictKeys = Array.from(clientCode.matchAll(/\bdict\.([a-zA-Z0-9_]+)/g), (m) => m[1]);
        const missingDictKeys = Array.from(
            new Set(referencedDictKeys.filter((k) => !(k in ZH_I18N) || !(k in EN_I18N)))
        );
        expect(missingDictKeys, 'All dict.<key> references in client code must exist in ZH_I18N and EN_I18N').toEqual([]);
    });

    describe('client applyLang hydration optimization', () => {
        beforeEach(() => {
            document.documentElement.lang = 'en';
            document.body.innerHTML = '<span id="test-i18n" data-i18n="nav_random">Initial SSR Content</span>';
        });

        it('should skip DOM rewrites when documentElement.lang already matches expectedDomLang', () => {
            // Document lang is 'en', location is '/' (en)
            applyLang();
            expect(document.getElementById('test-i18n')?.innerHTML).toBe('Initial SSR Content');
        });

        it('should hydrate DOM when force is true even if lang matches', () => {
            applyLang(true);
            expect(document.getElementById('test-i18n')?.innerHTML).toBe(EN_I18N.nav_random);
        });
    });

    describe('JSON-LD @graph entity alignment', () => {
        it('should align EN index.html and ZH_LD_JSON with shared NextMatrix and NodeAuth @id anchors', () => {
            const htmlPath = path.resolve(__dirname, '../../index.html');
            const html = fs.readFileSync(htmlPath, 'utf-8');
            const match = html.match(/<script id="ld-json" type="application\/ld\+json">([\s\S]*?)<\/script>/);
            expect(match, 'index.html must contain #ld-json script').not.toBeNull();

            const enJsonLd = JSON.parse(match![1]);
            for (const doc of [enJsonLd, ZH_LD_JSON]) {
                expect(doc['@context']).toBe('https://schema.org');
                expect(Array.isArray(doc['@graph'])).toBe(true);
                const ids = doc['@graph'].map((node: any) => node['@id']);
                expect(ids).toContain('https://nextmatrix.app/#organization');
                expect(ids).toContain('https://tools.nodeauth.io/#website');
                expect(ids).toContain('https://tools.nodeauth.io/#webapp');
                const webApp = doc['@graph'].find((n: any) => n['@type'] === 'WebApplication');
                expect(webApp?.isRelatedTo?.['@id']).toBe('https://nodeauth.io/#software');
                expect(webApp?.publisher?.['@id']).toBe('https://nextmatrix.app/#organization');
            }
        });
    });
});
