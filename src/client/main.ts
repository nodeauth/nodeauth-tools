import { initTheme } from '@/client/ui/theme';
import { applyLang } from '@/client/core/i18n';
import { initEventDelegation } from '@/client/core/actions';
import { generateRandom, handleLoadLicense } from '@/client/tools/crypto-handlers';
import { initDeployState } from '@/client/wizard/state';
import {
    syncVerifyButtonState,
    updateWizardProgress,
} from '@/client/wizard/state-machine';

// =============================================================================
// App Initialization
// =============================================================================
export function bootstrap(): void {
    initTheme();
    applyLang();
    initEventDelegation();
    handleLoadLicense();
    generateRandom();
    initDeployState();
    updateWizardProgress();
    syncVerifyButtonState('manual-gh-token', 'btn-verify-gh');
    syncVerifyButtonState('manual-cf-token', 'btn-verify-cf');

    document.querySelectorAll('.copyright-year').forEach((el) => {
        el.textContent = String(new Date().getFullYear());
    });
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootstrap);
    } else {
        bootstrap();
    }
}
