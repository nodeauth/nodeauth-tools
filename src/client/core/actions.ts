import { copyElementContent, switchTab, toggleMobileMenu } from '@/client/ui/tabs';
import { toggleTheme } from '@/client/ui/theme';
import { toggleLang } from '@/client/core/i18n';
import {
    generateRandom,
    encodeBase64,
    encodeHex,
    handleSaveLicense,
    encryptAES,
} from '@/client/tools/crypto-handlers';
import {
    syncVerifyButtonState,
    verifyGitHubTokenAction,
    confirmCloudflareGitDeployedAction,
    reopenCloudflareGitGuideAction,
    verifyCloudflareCredentialsAction,
    disconnectGitHubAction,
    disconnectCloudflareAction,
    confirmDomainChoiceAction,
    toggleStepExpand,
} from '@/client/wizard/state-machine';
import {
    startAutomatedDeployment,
    syncGitHubOAuthSecrets,
} from '@/client/wizard/pipeline';
import {
    handleDomainModeChange,
    handleCustomDomainChange,
    loadAccountZonesForSelect,
} from '@/client/wizard/domain';

export type ActionHandler = (el: HTMLElement, e: Event) => void | Promise<void>;

/**
 * Action Registry: maps declarative action names to typed handlers
 */
export const ACTION_HANDLERS: Record<string, ActionHandler> = {
    'switch-tab': (el) => {
        const target = el.getAttribute('data-target');
        if (target) switchTab(target);
    },
    'toggle-theme': () => toggleTheme(),
    'toggle-lang': () => toggleLang(),
    'toggle-menu': () => toggleMobileMenu(),
    'copy': (el) => {
        const targetId = el.getAttribute('data-target');
        if (targetId) copyElementContent(targetId);
    },
    'generate-random': () => generateRandom(),
    'encode-b64': () => encodeBase64(),
    'encode-hex': () => encodeHex(),
    'save-license': () => handleSaveLicense(),
    'encrypt-aes': () => void encryptAES(),
    'sync-gh-btn': () => syncVerifyButtonState('manual-gh-token', 'btn-verify-gh'),
    'sync-cf-btn': () => syncVerifyButtonState('manual-cf-token', 'btn-verify-cf'),
    'verify-github': () => void verifyGitHubTokenAction(),
    'confirm-cf-git': () => confirmCloudflareGitDeployedAction(),
    'reopen-cf-git': () => reopenCloudflareGitGuideAction(),
    'verify-cloudflare': () => void verifyCloudflareCredentialsAction(),
    'disconnect-github': () => disconnectGitHubAction(),
    'disconnect-cloudflare': () => disconnectCloudflareAction(),
    'confirm-domain': () => confirmDomainChoiceAction(),
    'toggle-step': (el, e) => {
        e.stopPropagation();
        const step = parseInt(el.getAttribute('data-step') || '0', 10);
        if (step > 0) toggleStepExpand(step);
    },
    'start-deploy': () => void startAutomatedDeployment(),
    'sync-oauth': () => void syncGitHubOAuthSecrets(),
    'change-domain-mode': (el) => {
        const mode = el.getAttribute('data-mode') || (el as HTMLInputElement).value;
        if (mode === 'custom' || mode === 'workers.dev') {
            handleDomainModeChange(mode);
        }
    },
    'change-custom-domain': () => handleCustomDomainChange(),
    'load-zones': () => void loadAccountZonesForSelect(),
};

function isChangeOnlyControl(el: HTMLElement): boolean {
    if (el.tagName === 'SELECT') return true;
    if (el.tagName === 'INPUT') {
        const type = (el as HTMLInputElement).type;
        return type === 'radio' || type === 'checkbox';
    }
    return false;
}

let isInitialized = false;

/**
 * Initialize centralized event delegation on the document body
 */
export function initEventDelegation(): void {
    if (typeof document === 'undefined') return;
    if (isInitialized) return;
    isInitialized = true;

    // 1. Delegated click handling (skip select/radio/checkbox controls which dispatch change)
    document.body.addEventListener('click', (e: MouseEvent) => {
        const target = (e.target as Element | null)?.closest('[data-action]') as HTMLElement | null;
        if (!target) return;
        if (isChangeOnlyControl(target)) return;

        const action = target.getAttribute('data-action');
        if (action && ACTION_HANDLERS[action]) {
            ACTION_HANDLERS[action](target, e);
        }
    });

    // 2. Delegated change handling (for radios, checkboxes, selects)
    document.body.addEventListener('change', (e: Event) => {
        const target = (e.target as Element | null)?.closest('[data-action]') as HTMLElement | null;
        if (!target) return;

        const action = target.getAttribute('data-action');
        if (action && ACTION_HANDLERS[action]) {
            ACTION_HANDLERS[action](target, e);
        }
    });

    // 3. Delegated input handling (for live encoding & token button state sync)
    document.body.addEventListener('input', (e: Event) => {
        const target = (e.target as Element | null)?.closest('[data-action-input]') as HTMLElement | null;
        if (!target) return;

        const action = target.getAttribute('data-action-input');
        if (action && ACTION_HANDLERS[action]) {
            ACTION_HANDLERS[action](target, e);
        }
    });

    // 4. Delegated Enter key handling (for form submit shortcuts)
    document.body.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key !== 'Enter') return;
        const target = (e.target as Element | null)?.closest('[data-action-enter]') as HTMLElement | null;
        if (!target) return;

        const action = target.getAttribute('data-action-enter');
        if (action && ACTION_HANDLERS[action]) {
            e.preventDefault();
            ACTION_HANDLERS[action](target, e);
        }
    });

    // 5. Delegated focus handling (for lazy loading zone list on select focus)
    document.body.addEventListener(
        'focus',
        (e: FocusEvent) => {
            const target = (e.target as Element | null)?.closest('[data-action-focus]') as HTMLElement | null;
            if (!target) return;

            const action = target.getAttribute('data-action-focus');
            if (action && ACTION_HANDLERS[action]) {
                ACTION_HANDLERS[action](target, e);
            }
        },
        true // useCapture to catch focus events as they do not bubble
    );

    // 6. Delegated blur handling (for license saving)
    document.body.addEventListener(
        'blur',
        (e: FocusEvent) => {
            const target = (e.target as Element | null)?.closest('[data-action-blur]') as HTMLElement | null;
            if (!target) return;

            const action = target.getAttribute('data-action-blur');
            if (action && ACTION_HANDLERS[action]) {
                ACTION_HANDLERS[action](target, e);
            }
        },
        true
    );
}
