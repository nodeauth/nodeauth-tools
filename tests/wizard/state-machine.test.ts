import { describe, it, expect, beforeEach } from 'vitest';
import {
    determineActiveStep,
    updateWizardProgress,
    confirmDomainChoiceAction,
    disconnectGitHubAction,
    disconnectCloudflareAction,
} from '@/client/wizard/state-machine';
import { DEPLOY_STATE } from '@/client/wizard/state';

/**
 * Wizard Accordion State Machine Unit Tests
 *
 * Core Objectives:
 * Verify strict sequential dependency locking across the 6-step deployment wizard.
 * Solves: Ensures steps strictly unlock in order (GitHub -> Git Deploy -> Cloudflare -> Domain -> Worker/D1 -> OAuth),
 * preventing users from jumping ahead or triggering invalid requests before prerequisites are authorized.
 *
 * Key Strategies:
 * 1. Step 1: Active when GitHub is not connected.
 * 2. Step 2: Active when GitHub is connected but Git deployment is unconfirmed.
 * 3. Step 3: Requires Cloudflare credentials after Git deployment is confirmed.
 * 4. Step 4: Unlocks domain configuration after Cloudflare authorization.
 * 5. Step 5: Unlocks D1 database and secret deployment pipeline after domain confirmation.
 * 6. Step 6: Activates admin email and OAuth login configuration after deployment completes.
 * 7. Step 7: Activates final celebration dashboard once OAuth is synchronized.
 */

describe('Wizard State Machine - Progression & Dependency Locking', () => {
    /**
     * Case 01: Initial state defaults to Step 1
     */
    it('should stay at Step 1 when GitHub account is not connected', () => {
        const step = determineActiveStep(false, false, false, false, false, false);
        expect(step).toBe(1);
    });

    /**
     * Case 02: Advance to Step 2 after connecting GitHub (Git deployment guide)
     */
    it('should advance to Step 2 when GitHub is connected but Git deployment unconfirmed', () => {
        const step = determineActiveStep(true, false, false, false, false, false);
        expect(step).toBe(2);
    });

    /**
     * Case 03: Advance to Step 3 after Git deployment confirmation (Cloudflare credentials)
     */
    it('should advance to Step 3 when Git is deployed but Cloudflare is not connected', () => {
        const step = determineActiveStep(true, true, false, false, false, false);
        expect(step).toBe(3);
    });

    /**
     * Case 04: Advance to Step 4 after Cloudflare verification (Domain configuration)
     */
    it('should advance to Step 4 when Cloudflare is connected but domain is not confirmed', () => {
        const step = determineActiveStep(true, true, true, false, false, false);
        expect(step).toBe(4);
    });

    /**
     * Case 05: Advance to Step 5 after domain confirmation (D1 and Worker initialization)
     */
    it('should advance to Step 5 when domain is confirmed but Worker is not deployed', () => {
        const step = determineActiveStep(true, true, true, true, false, false);
        expect(step).toBe(5);
    });

    /**
     * Case 06: Advance to Step 6 after Worker deployment (Admin email and GitHub OAuth binding)
     */
    it('should advance to Step 6 when Worker is live but OAuth is not configured', () => {
        const step = determineActiveStep(true, true, true, true, true, false);
        expect(step).toBe(6);
    });

    /**
     * Case 07: Advance to Step 7 after OAuth configuration (Fully ready celebration dashboard)
     */
    it('should advance to Step 7 (Celebration Screen) when all 6 steps are completed', () => {
        const step = determineActiveStep(true, true, true, true, true, true);
        expect(step).toBe(7);
    });

    /**
     * Case 08: confirmDomainChoiceAction parses zoneId and zoneName cleanly
     */
    describe('confirmDomainChoiceAction domain confirmation', () => {
        beforeEach(() => {
            document.body.innerHTML = `
                <div id="wizard-step-5"></div>
                <input id="deploy-custom-subdomain" value="auth" />
                <select id="deploy-custom-root-domain">
                    <option value="">-- Select Root Domain --</option>
                    <option value="zone_12345:example.com" selected>example.com (pending)</option>
                </select>
            `;
            DEPLOY_STATE.customDomainEnabled = true;
            DEPLOY_STATE.customDomain = '';
            DEPLOY_STATE.customDomainZoneId = '';
            DEPLOY_STATE.domainConfirmed = false;
        });

        it('should correctly extract clean zoneId and clean domain without option text status suffix', () => {
            confirmDomainChoiceAction();

            expect(DEPLOY_STATE.customDomainZoneId).toBe('zone_12345');
            expect(DEPLOY_STATE.customDomain).toBe('auth.example.com');
            expect(DEPLOY_STATE.domainConfirmed).toBe(true);
        });

        it('should use apex zoneName when subdomain is empty', () => {
            (document.getElementById('deploy-custom-subdomain') as HTMLInputElement).value = '';
            confirmDomainChoiceAction();

            expect(DEPLOY_STATE.customDomainZoneId).toBe('zone_12345');
            expect(DEPLOY_STATE.customDomain).toBe('example.com');
            expect(DEPLOY_STATE.domainConfirmed).toBe(true);
        });
    });

    /**
     * Case 09: disconnectGitHubAction resets cfGitDeployed to avoid stale state inheritance
     */
    describe('disconnectGitHubAction clean teardown', () => {
        it('should reset cfGitDeployed and purge credentials', () => {
            DEPLOY_STATE.ghToken = 'test_token';
            DEPLOY_STATE.ghUser = 'test_user';
            DEPLOY_STATE.cfGitDeployed = true;
            sessionStorage.setItem('na_deploy_cf_git_deployed', 'true');

            disconnectGitHubAction();

            expect(DEPLOY_STATE.ghToken).toBe('');
            expect(DEPLOY_STATE.ghUser).toBe('');
            expect(DEPLOY_STATE.cfGitDeployed).toBe(false);
            expect(sessionStorage.getItem('na_deploy_cf_git_deployed')).toBeNull();
        });
    });

    /**
     * Case 10: disconnectCloudflareAction cascades teardown of downstream deployment state
     */
    describe('disconnectCloudflareAction cascade cleanup', () => {
        it('should wipe Cloudflare credentials, liveUrl, d1Id, domain confirmation and sessionStorage deployment state', () => {
            DEPLOY_STATE.cfToken = 'cf_token_123';
            DEPLOY_STATE.cfAccountId = 'cf_acc_456';
            DEPLOY_STATE.cfAccountName = 'My Account';
            DEPLOY_STATE.customDomainZoneId = 'zone_789';
            DEPLOY_STATE.domainConfirmed = true;
            DEPLOY_STATE.liveUrl = 'https://auth.example.com';
            DEPLOY_STATE.d1DatabaseId = 'd1-uuid-123';
            DEPLOY_STATE.workerName = 'custom-worker';

            sessionStorage.setItem('na_deploy_cf_account_id', 'cf_acc_456');
            sessionStorage.setItem('na_deploy_cf_account_name', 'My Account');
            sessionStorage.setItem('na_deploy_live_url', 'https://auth.example.com');
            sessionStorage.setItem('na_deploy_worker_name', 'custom-worker');
            sessionStorage.setItem('na_deploy_d1_id', 'd1-uuid-123');

            disconnectCloudflareAction();

            expect(DEPLOY_STATE.cfToken).toBe('');
            expect(DEPLOY_STATE.cfAccountId).toBe('');
            expect(DEPLOY_STATE.cfAccountName).toBe('');
            expect(DEPLOY_STATE.customDomainZoneId).toBe('');
            expect(DEPLOY_STATE.domainConfirmed).toBe(false);
            expect(DEPLOY_STATE.liveUrl).toBe('');
            expect(DEPLOY_STATE.d1DatabaseId).toBe('');
            expect(DEPLOY_STATE.workerName).toBe('nodeauth-byos');

            expect(sessionStorage.getItem('na_deploy_cf_account_id')).toBeNull();
            expect(sessionStorage.getItem('na_deploy_cf_account_name')).toBeNull();
            expect(sessionStorage.getItem('na_deploy_live_url')).toBeNull();
            expect(sessionStorage.getItem('na_deploy_worker_name')).toBeNull();
            expect(sessionStorage.getItem('na_deploy_d1_id')).toBeNull();
        });
    });

    /**
     * Case 11: Refresh split-brain guard keeps downstream steps locked when in-memory tokens are missing
     */
    describe('updateWizardProgress refresh split-brain protection', () => {
        it('should keep Step 5 and Step 6 locked when liveUrl is restored from storage without active tokens', () => {
            document.body.innerHTML = `
                <div id="wizard-step-5"><div id="wizard-step-5-pill"></div><div id="wizard-step-5-body"></div><div id="deploy-locked-notice" class="hidden"></div><div id="deploy-action-section"></div></div>
                <div id="wizard-step-6"><div id="wizard-step-6-pill"></div><div id="wizard-step-6-body"></div><div id="oauth-locked-notice" class="hidden"></div><div id="oauth-action-section"></div></div>
            `;

            DEPLOY_STATE.ghToken = '';
            DEPLOY_STATE.ghUser = 'octocat';
            DEPLOY_STATE.cfGitDeployed = true;
            DEPLOY_STATE.cfToken = '';
            DEPLOY_STATE.cfAccountId = 'acc_123';
            DEPLOY_STATE.liveUrl = 'https://auth.example.com';

            updateWizardProgress();

            expect(document.getElementById('deploy-locked-notice')?.classList.contains('hidden')).toBe(false);
            expect(document.getElementById('deploy-action-section')?.classList.contains('hidden')).toBe(true);
            expect(document.getElementById('oauth-locked-notice')?.classList.contains('hidden')).toBe(false);
            expect(document.getElementById('oauth-action-section')?.classList.contains('hidden')).toBe(true);
        });
    });

    /**
     * Case 12: Step 2 displays manual fork fallback banner only when auto-fork failed
     */
    describe('Step 2 manual fork fallback banner', () => {
        it('should reveal #cf-git-manual-fork-notice when ghRepoSynced is failed and hide when forked', () => {
            document.body.innerHTML = `
                <div id="wizard-step-2">
                    <div id="wizard-step-2-pill"></div>
                    <div id="wizard-step-2-body"></div>
                    <div id="cf-git-locked-notice"></div>
                    <div id="cf-git-guide-section" class="hidden">
                        <div id="cf-git-manual-fork-notice" class="hidden"></div>
                    </div>
                    <div id="cf-git-confirmed-section" class="hidden"></div>
                </div>
            `;

            DEPLOY_STATE.ghToken = 'ghp_valid';
            DEPLOY_STATE.ghUser = 'octocat';
            DEPLOY_STATE.cfGitDeployed = false;

            DEPLOY_STATE.ghRepoSynced = 'failed';
            updateWizardProgress();
            expect(document.getElementById('cf-git-manual-fork-notice')?.classList.contains('hidden')).toBe(false);

            DEPLOY_STATE.ghRepoSynced = 'forked';
            updateWizardProgress();
            expect(document.getElementById('cf-git-manual-fork-notice')?.classList.contains('hidden')).toBe(true);
        });
    });
});
