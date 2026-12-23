import { DEPLOY_STATE } from '@/client/wizard/state';
import {
    fetchGitHubUser,
    fetchGitHubEmails,
    ensureForkedRepository,
    TARGET_REPO_NAME,
} from '@/client/services/github';
import { verifyCloudflareAccounts, detectDeployedWorker } from '@/client/services/cloudflare';
import {
    saveStoredGitHubCredentials,
    clearStoredGitHubCredentials,
    saveStoredCloudflareCredentials,
    clearStoredCloudflareCredentials,
    saveStoredGitDeployed,
    clearStoredDeploymentResult,
} from '@/client/core/storage';
import { showToast } from '@/client/ui/toast';
import { getI18nDict } from '@/client/core/i18n';
import {
    resetCachedZones,
    loadAccountZonesForSelect,
    parseSelectedCustomDomain,
} from '@/client/wizard/domain';

// Track user manual expand/collapse step overrides
const STEP_EXPANDED_OVERRIDE: Record<number, boolean> = {};

function clearStepOverrides(): void {
    for (const key of Object.keys(STEP_EXPANDED_OVERRIDE)) {
        delete STEP_EXPANDED_OVERRIDE[Number(key)];
    }
}

export function syncVerifyButtonState(inputId: string, btnId: string): void {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    const btn = document.getElementById(btnId) as HTMLButtonElement | null;
    if (btn) {
        btn.disabled = !(input?.value?.trim().length);
    }
}

export function toggleStepExpand(step: number): void {
    const card = document.getElementById(`wizard-step-${step}`);
    const isCurrentlyExpanded = card
        ? !card.classList.contains('is-collapsed')
        : (STEP_EXPANDED_OVERRIDE[step] ?? false);
    STEP_EXPANDED_OVERRIDE[step] = !isCurrentlyExpanded;
    updateWizardProgress();
}

/**
 * Determine current active step index (1..7)
 */
export function determineActiveStep(
    hasGh: boolean,
    hasGitDeployed: boolean,
    hasCf: boolean,
    hasDomainConfirmed: boolean,
    hasDeployed: boolean,
    hasOauthConfigured: boolean
): number {
    if (!hasGh) return 1;
    if (!hasGitDeployed) return 2;
    if (!hasCf) return 3;
    if (!hasDomainConfirmed) return 4;
    if (!hasDeployed) return 5;
    if (!hasOauthConfigured) return 6;
    return 7;
}

/**
 * Accordion collapse scheduling helper
 */
function syncStepAccordion(
    stepNum: number,
    isCompleted: boolean,
    isLocked: boolean,
    pillText: string,
    activeStep: number
): void {
    const card = document.getElementById(`wizard-step-${stepNum}`);
    const pill = document.getElementById(`wizard-step-${stepNum}-pill`);
    const body = document.getElementById(`wizard-step-${stepNum}-body`);
    const pillTitle = document.getElementById(`wizard-step-${stepNum}-pill-title`);

    if (!card || !pill || !body) return;

    if (pillTitle && pillText) {
        pillTitle.textContent = pillText;
    }

    const forceExpand = STEP_EXPANDED_OVERRIDE[stepNum] === true;
    const forceCollapse = STEP_EXPANDED_OVERRIDE[stepNum] === false;

    let shouldCollapse = false;
    if (isCompleted) {
        if (forceExpand) {
            shouldCollapse = false;
        } else if (forceCollapse) {
            shouldCollapse = true;
        } else {
            shouldCollapse = activeStep > stepNum;
        }
    }

    if (shouldCollapse) {
        card.classList.add('is-collapsed', 'completed');
        card.classList.remove('is-active', 'locked');
        pill.style.display = 'flex';
        body.style.display = 'none';
    } else {
        card.classList.remove('is-collapsed');
        pill.style.display = 'none';
        body.style.display = 'block';

        if (isCompleted) {
            card.classList.add('completed');
        } else {
            card.classList.remove('completed');
        }

        if (isLocked) {
            card.classList.add('locked');
            card.classList.remove('is-active');
        } else {
            card.classList.remove('locked');
            if (stepNum === activeStep) {
                card.classList.add('is-active');
            } else {
                card.classList.remove('is-active');
            }
        }
    }

    const foldBtn = document.getElementById(`wizard-step-${stepNum}-fold-btn`);
    if (foldBtn) {
        if (isCompleted && !shouldCollapse) {
            foldBtn.classList.remove('hidden');
        } else {
            foldBtn.classList.add('hidden');
        }
    }
}

/**
 * Step 1: GitHub connection status synchronization
 */
function syncStep1(hasGh: boolean, activeStep: number, dict: Record<string, string>): void {
    const ghInput = document.getElementById('gh-input-section');
    const ghConnected = document.getElementById('gh-connected-section');

    if (hasGh) {
        ghInput?.classList.add('hidden');
        ghConnected?.classList.remove('hidden');
        const usernameEl = document.getElementById('gh-username');
        const avatarEl = document.getElementById('gh-avatar') as HTMLImageElement | null;
        const emailEl = document.getElementById('gh-email-preview');
        if (usernameEl) usernameEl.textContent = `@${DEPLOY_STATE.ghUser}`;
        if (avatarEl) avatarEl.src = DEPLOY_STATE.ghAvatar || '/assets/logo.svg';
        if (emailEl) {
            const emailText = DEPLOY_STATE.ghEmail || dict.step_admin_email_none || 'Not detected';
            emailEl.textContent = (dict.step_admin_email_label || 'Admin Email: {email}').replace('{email}', emailText);
        }

        const repoStatusEl = document.getElementById('gh-repo-sync-status');
        const repoLinkEl = document.getElementById('gh-repo-link') as HTMLAnchorElement | null;
        const repoFullName = `${DEPLOY_STATE.ghUser}/${TARGET_REPO_NAME}`;
        const repoUrl = DEPLOY_STATE.ghRepoUrl || `https://github.com/${encodeURIComponent(DEPLOY_STATE.ghUser)}/${TARGET_REPO_NAME}`;
        if (repoLinkEl) {
            repoLinkEl.href = repoUrl;
            repoLinkEl.textContent = repoFullName;
        }
        if (repoStatusEl) {
            if (DEPLOY_STATE.ghRepoSynced === 'failed') {
                repoStatusEl.textContent = dict.step_repo_status_manual || 'Manual fork required';
            } else if (DEPLOY_STATE.ghRepoSynced === 'existing') {
                repoStatusEl.textContent = dict.step_repo_status_existing || 'Reused ✓';
            } else {
                repoStatusEl.textContent = dict.step_repo_status_synced || 'Forked ✓';
            }
        }
    } else {
        ghInput?.classList.remove('hidden');
        ghConnected?.classList.add('hidden');
        const ghVal = (document.getElementById('manual-gh-token') as HTMLInputElement)?.value?.trim();
        const btnGh = document.getElementById('btn-verify-gh') as HTMLButtonElement | null;
        if (btnGh) btnGh.disabled = !ghVal;
    }

    const pillText = (dict.pill_step1_connected || 'GitHub: @{user}').replace('{user}', DEPLOY_STATE.ghUser);
    syncStepAccordion(1, hasGh, false, pillText, activeStep);
}

/**
 * Step 2: Cloudflare Git link and deployment guidance status
 */
function syncStep2(hasGh: boolean, hasGitDeployed: boolean, activeStep: number, dict: Record<string, string>): void {
    const cfGitLockedNotice = document.getElementById('cf-git-locked-notice');
    const cfGitGuideSection = document.getElementById('cf-git-guide-section');
    const cfGitConfirmedSection = document.getElementById('cf-git-confirmed-section');
    const manualForkNotice = document.getElementById('cf-git-manual-fork-notice');

    if (!hasGh) {
        cfGitLockedNotice?.classList.remove('hidden');
        cfGitGuideSection?.classList.add('hidden');
        cfGitConfirmedSection?.classList.add('hidden');
    } else {
        cfGitLockedNotice?.classList.add('hidden');
        if (manualForkNotice) {
            manualForkNotice.classList.toggle('hidden', DEPLOY_STATE.ghRepoSynced !== 'failed');
        }
        if (hasGitDeployed) {
            cfGitGuideSection?.classList.add('hidden');
            cfGitConfirmedSection?.classList.remove('hidden');
        } else {
            cfGitGuideSection?.classList.remove('hidden');
            cfGitConfirmedSection?.classList.add('hidden');
        }
    }

    const pillText = dict.pill_step2_deployed || 'Cloudflare Git Deployed';
    syncStepAccordion(2, hasGitDeployed, !hasGh, pillText, activeStep);
}

/**
 * Step 3: Cloudflare API Token credentials status
 */
function syncStep3(
    hasGh: boolean,
    hasGitDeployed: boolean,
    hasCf: boolean,
    activeStep: number,
    dict: Record<string, string>
): void {
    const cfLockedNotice = document.getElementById('cf-locked-notice');
    const cfInputSection = document.getElementById('cf-input-section');
    const cfConnectedSection = document.getElementById('cf-connected-section');

    if (!hasGh || !hasGitDeployed) {
        cfLockedNotice?.classList.remove('hidden');
        cfInputSection?.classList.add('hidden');
        cfConnectedSection?.classList.add('hidden');
    } else {
        cfLockedNotice?.classList.add('hidden');
        if (hasCf) {
            cfInputSection?.classList.add('hidden');
            cfConnectedSection?.classList.remove('hidden');

            const cfNameEl = document.getElementById('cf-account-name');
            const cfIdEl = document.getElementById('cf-account-id-label');
            const detectedEl = document.getElementById('cf-worker-detected-label');
            if (cfNameEl) cfNameEl.textContent = DEPLOY_STATE.cfAccountName || dict.step_cf_primary_account || 'Primary Account';
            if (cfIdEl) cfIdEl.textContent = (dict.step_cf_account_id_label || 'Account ID: {id}').replace('{id}', `${DEPLOY_STATE.cfAccountId.substring(0, 8)}...`);
            if (detectedEl) {
                const detected = DEPLOY_STATE.workerName || 'nodeauth-byos';
                detectedEl.textContent = (dict.step_worker_instance_connected || 'Service Instance: Connected [{name}] ✓').replace('{name}', detected);
            }
        } else {
            cfInputSection?.classList.remove('hidden');
            cfConnectedSection?.classList.add('hidden');
            const cfTok = (document.getElementById('manual-cf-token') as HTMLInputElement)?.value?.trim();
            const btnCf = document.getElementById('btn-verify-cf') as HTMLButtonElement | null;
            if (btnCf) btnCf.disabled = !cfTok;
        }
    }

    const pillText = (dict.pill_step3_authorized || 'Cloudflare: {name}').replace(
        '{name}',
        DEPLOY_STATE.cfAccountName || 'Primary Account'
    );
    syncStepAccordion(3, hasCf, !hasGh || !hasGitDeployed, pillText, activeStep);
}

/**
 * Step 4: Domain selection and configuration status
 */
function syncStep4(
    hasGh: boolean,
    hasGitDeployed: boolean,
    hasCf: boolean,
    hasDomainConfirmed: boolean,
    activeStep: number,
    dict: Record<string, string>
): void {
    const domainLockedNotice = document.getElementById('domain-locked-notice');
    const domainActionSection = document.getElementById('domain-action-section');

    if (!hasGh || !hasGitDeployed || !hasCf) {
        domainLockedNotice?.classList.remove('hidden');
        domainActionSection?.classList.add('hidden');
    } else {
        domainLockedNotice?.classList.add('hidden');
        domainActionSection?.classList.remove('hidden');
    }

    let domainSummary = DEPLOY_STATE.customDomain || 'Default (*.workers.dev)';
    if (!DEPLOY_STATE.customDomainEnabled) {
        domainSummary = 'Default (*.workers.dev)';
    }
    const pillText = (dict.pill_step4_domain_configured || 'Domain: {domain}').replace('{domain}', domainSummary);
    syncStepAccordion(4, hasDomainConfirmed, !hasGh || !hasGitDeployed || !hasCf, pillText, activeStep);
}

/**
 * Step 5: Deployment pipeline and database provisioning status
 */
function syncStep5(
    hasDomainConfirmed: boolean,
    hasDeployed: boolean,
    activeStep: number,
    dict: Record<string, string>
): void {
    const deployLockedNotice = document.getElementById('deploy-locked-notice');
    const deployActionSection = document.getElementById('deploy-action-section');

    if (!hasDomainConfirmed) {
        deployLockedNotice?.classList.remove('hidden');
        deployActionSection?.classList.add('hidden');
    } else {
        deployLockedNotice?.classList.add('hidden');
        deployActionSection?.classList.remove('hidden');

        if (hasDeployed) {
            const pipelineBox = document.getElementById('deploy-pipeline-box');
            const overallStatus = document.getElementById('pipeline-overall-status');
            if (pipelineBox) pipelineBox.classList.remove('hidden');
            if (overallStatus) {
                overallStatus.textContent = dict.pipeline_status_success || 'SUCCESS';
                overallStatus.style.background = 'rgba(16, 185, 129, 0.2)';
                overallStatus.style.color = 'var(--success)';
            }
            ['step-keys', 'step-fork', 'step-d1', 'step-worker', 'step-domain'].forEach((id) => {
                const stepEl = document.getElementById(id);
                if (stepEl) stepEl.className = 'step-item success';
            });
        }

        const reassuranceBox = document.getElementById('deploy-reassurance-box');
        const actionRow = document.getElementById('deploy-action-row');
        if (hasDeployed) {
            reassuranceBox?.classList.remove('hidden');
            actionRow?.classList.add('hidden');
        } else {
            reassuranceBox?.classList.add('hidden');
            actionRow?.classList.remove('hidden');
        }
    }

    const pillText = dict.pill_step5_ready || 'D1 Database & Security Keys Ready';
    syncStepAccordion(5, hasDeployed, !hasDomainConfirmed, pillText, activeStep);
}

/**
 * Step 6: GitHub OAuth credentials and admin email status
 */
function syncStep6(
    hasDeployed: boolean,
    hasOauthConfigured: boolean,
    activeStep: number,
    dict: Record<string, string>
): void {
    const oauthLockedNotice = document.getElementById('oauth-locked-notice');
    const oauthActionSection = document.getElementById('oauth-action-section');

    if (!hasDeployed) {
        oauthLockedNotice?.classList.remove('hidden');
        oauthActionSection?.classList.add('hidden');
    } else {
        oauthLockedNotice?.classList.add('hidden');
        oauthActionSection?.classList.remove('hidden');

        const emailInput = document.getElementById('deploy-allowed-users') as HTMLInputElement | null;
        if (emailInput && !emailInput.value) {
            emailInput.value = DEPLOY_STATE.allowedUsers || DEPLOY_STATE.ghEmail || '';
        }

        if (DEPLOY_STATE.liveUrl) {
            const callbackUrl = `${DEPLOY_STATE.liveUrl}/oauth/callback`;
            const homepageEl = document.getElementById('oauth-suggest-homepage');
            const callbackEl = document.getElementById('oauth-suggest-callback');
            const ghOAuthBtn = document.getElementById('btn-open-gh-oauth-create') as HTMLAnchorElement | null;

            if (homepageEl) homepageEl.textContent = DEPLOY_STATE.liveUrl;
            if (callbackEl) callbackEl.textContent = callbackUrl;
            if (ghOAuthBtn) {
                ghOAuthBtn.href = `https://github.com/settings/applications/new?oauth_application[name]=NodeAuth&oauth_application[url]=${encodeURIComponent(DEPLOY_STATE.liveUrl)}&oauth_application[callback_url]=${encodeURIComponent(callbackUrl)}`;
            }
        }

        const clientIdInput = document.getElementById('input-oauth-client-id') as HTMLInputElement | null;
        const clientSecretInput = document.getElementById('input-oauth-client-secret') as HTMLInputElement | null;
        if (clientIdInput && !clientIdInput.value && DEPLOY_STATE.oauthClientId) {
            clientIdInput.value = DEPLOY_STATE.oauthClientId;
        }
        if (clientSecretInput && !clientSecretInput.value && DEPLOY_STATE.oauthClientSecret) {
            clientSecretInput.value = DEPLOY_STATE.oauthClientSecret;
        }

        const reassuranceBox = document.getElementById('oauth-reassurance-box');
        const actionRow = document.getElementById('oauth-action-row');
        if (hasOauthConfigured) {
            reassuranceBox?.classList.remove('hidden');
            actionRow?.classList.add('hidden');
        } else {
            reassuranceBox?.classList.add('hidden');
            actionRow?.classList.remove('hidden');
        }
    }

    const pillText = dict.pill_step6_ready || 'Admin Login Configured, All Ready';
    syncStepAccordion(6, hasOauthConfigured, !hasDeployed, pillText, activeStep);
}

/**
 * Full completion celebration dashboard (Step 7)
 */
function syncCelebrationHero(activeStep: number): void {
    const celebrationHero = document.getElementById('wizard-celebration-hero');
    if (activeStep === 7 && DEPLOY_STATE.liveUrl) {
        if (celebrationHero) {
            celebrationHero.classList.remove('hidden');
            const liveUrl = DEPLOY_STATE.liveUrl;
            const liveUrlEl = document.getElementById('celebrate-live-url');
            const liveLinkEl = document.getElementById('celebrate-live-link') as HTMLAnchorElement | null;
            const launchBtn = document.getElementById('celebrate-launch-btn') as HTMLAnchorElement | null;

            if (liveUrlEl) liveUrlEl.textContent = liveUrl;
            if (liveLinkEl) liveLinkEl.href = liveUrl;
            if (launchBtn) launchBtn.href = liveUrl;
        }
    } else {
        celebrationHero?.classList.add('hidden');
    }
}

/**
 * Main wizard scheduler: compute state and delegate to each step
 */
export function updateWizardProgress(): void {
    // Enforce strict sequential prerequisite chain so refreshed sessions without in-memory tokens
    // never leave downstream steps (Step 5/6) unlocked in a split-brain state.
    const hasGh = Boolean(DEPLOY_STATE.ghToken && DEPLOY_STATE.ghUser);
    const hasGitDeployed = hasGh && Boolean(DEPLOY_STATE.cfGitDeployed);
    const hasCf = hasGitDeployed && Boolean(DEPLOY_STATE.cfToken && DEPLOY_STATE.cfAccountId);
    const hasDomainConfirmed = hasCf && Boolean(DEPLOY_STATE.domainConfirmed || DEPLOY_STATE.liveUrl);
    const hasDeployed = hasDomainConfirmed && Boolean(DEPLOY_STATE.liveUrl);
    const hasOauthConfigured = hasDeployed && Boolean(DEPLOY_STATE.oauthClientId && DEPLOY_STATE.oauthClientSecret);

    const activeStep = determineActiveStep(hasGh, hasGitDeployed, hasCf, hasDomainConfirmed, hasDeployed, hasOauthConfigured);
    const dict = getI18nDict();

    syncStep1(hasGh, activeStep, dict);
    syncStep2(hasGh, hasGitDeployed, activeStep, dict);
    syncStep3(hasGh, hasGitDeployed, hasCf, activeStep, dict);
    syncStep4(hasGh, hasGitDeployed, hasCf, hasDomainConfirmed, activeStep, dict);
    syncStep5(hasDomainConfirmed, hasDeployed, activeStep, dict);
    syncStep6(hasDeployed, hasOauthConfigured, activeStep, dict);
    syncCelebrationHero(activeStep);
}

/**
 * Toggle action button loading spinner and prevent duplicate clicks
 */
export function setButtonLoading(btnId: string, loading: boolean, defaultIconSymbol: string): void {
    const btn = document.getElementById(btnId) as HTMLButtonElement | null;
    if (!btn) return;

    const svg = btn.querySelector('svg');
    const use = svg?.querySelector('use');

    if (loading) {
        btn.disabled = true;
        btn.classList.add('is-loading');
        use?.setAttribute('href', '#icon-spinner');
        svg?.classList.add('spinning');
    } else {
        btn.classList.remove('is-loading');
        use?.setAttribute('href', defaultIconSymbol);
        svg?.classList.remove('spinning');
    }
}

export async function verifyGitHubTokenAction(): Promise<void> {
    const input = document.getElementById('manual-gh-token') as HTMLInputElement | null;
    const token = input ? input.value.trim() : '';
    const btn = document.getElementById('btn-verify-gh') as HTMLButtonElement | null;
    const dict = getI18nDict();

    if (!token) {
        showToast(dict.toast_gh_token_required || 'Please provide GitHub Personal Access Token', 'error');
        input?.focus();
        return;
    }

    try {
        setButtonLoading('btn-verify-gh', true, '#icon-github');
        showToast(dict.toast_gh_verifying || 'Verifying GitHub Token...', 'info');

        const user = await fetchGitHubUser(token);
        DEPLOY_STATE.ghToken = token;
        DEPLOY_STATE.ghUser = user.login;
        DEPLOY_STATE.ghAvatar = user.avatar_url;

        let primaryEmail = user.email || '';
        if (!primaryEmail) {
            primaryEmail = await fetchGitHubEmails(token);
        }

        DEPLOY_STATE.ghEmail = primaryEmail;
        saveStoredGitHubCredentials(user.login, user.avatar_url, primaryEmail);

        // Automatically ensure nodeauth-byos is forked to the user's GitHub account
        showToast(dict.toast_gh_forking || 'Syncing nodeauth-byos repository to your GitHub...', 'info');
        const forkResult = await ensureForkedRepository(user.login, token);
        DEPLOY_STATE.ghRepoSynced = forkResult.status;
        DEPLOY_STATE.ghRepoUrl = forkResult.repoUrl;

        updateWizardProgress();

        if (forkResult.status === 'forked') {
            showToast(
                (dict.toast_gh_connected_forked || '✅ Connected @{user} & forked nodeauth-byos').replace('{user}', user.login),
                'success'
            );
        } else if (forkResult.status === 'existing') {
            showToast(
                (dict.toast_gh_connected_existing || '✅ Connected @{user} (reusing existing nodeauth-byos)').replace('{user}', user.login),
                'success'
            );
        } else if (forkResult.status === 'failed') {
            showToast(
                (dict.toast_gh_connected_fork_failed || 'Connected @{user}, auto-fork failed — please fork manually in Step 2').replace('{user}', user.login),
                'info'
            );
        } else {
            showToast(
                (dict.toast_gh_connected || '✅ Connected to GitHub: @{user}').replace('{user}', user.login),
                'success'
            );
        }

        document.getElementById('wizard-step-2')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (e: any) {
        showToast(e.message, 'error');
    } finally {
        setButtonLoading('btn-verify-gh', false, '#icon-github');
        if (btn) {
            const curVal = (document.getElementById('manual-gh-token') as HTMLInputElement)?.value?.trim();
            btn.disabled = !curVal;
        }
    }
}

export function confirmCloudflareGitDeployedAction(): void {
    const dict = getI18nDict();
    DEPLOY_STATE.cfGitDeployed = true;
    saveStoredGitDeployed(true);
    updateWizardProgress();
    showToast(dict.toast_cf_git_confirmed || '✓ Confirmed Cloudflare deployment, please connect credentials', 'success');
    document.getElementById('wizard-step-3')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

export function reopenCloudflareGitGuideAction(): void {
    DEPLOY_STATE.cfGitDeployed = false;
    saveStoredGitDeployed(false);
    updateWizardProgress();
}

export async function verifyCloudflareCredentialsAction(): Promise<void> {
    const tokenInput = document.getElementById('manual-cf-token') as HTMLInputElement | null;
    const token = tokenInput ? tokenInput.value.trim() : '';
    const btn = document.getElementById('btn-verify-cf') as HTMLButtonElement | null;
    const dict = getI18nDict();

    if (!token) {
        showToast(dict.toast_cf_token_required || 'Please provide Cloudflare API Token', 'error');
        tokenInput?.focus();
        return;
    }

    try {
        setButtonLoading('btn-verify-cf', true, '#icon-cloudflare');
        showToast(dict.toast_cf_verifying || 'Verifying Cloudflare Token and resolving Account ID...', 'info');

        const matchedAccount = await verifyCloudflareAccounts(token);
        DEPLOY_STATE.cfToken = token;
        DEPLOY_STATE.cfAccountId = matchedAccount.id;
        DEPLOY_STATE.cfAccountName = matchedAccount.name;

        saveStoredCloudflareCredentials(matchedAccount.id, matchedAccount.name);

        // Preload account zones asynchronously for instant display in Step 4 custom domain select
        void loadAccountZonesForSelect();

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
            // Probe worker detection for at most 5 seconds, aborting cleanly on timeout
            const detectedWorker = await detectDeployedWorker(matchedAccount.id, token, controller.signal);
            if (detectedWorker) {
                DEPLOY_STATE.workerName = detectedWorker;
            }
        } catch {
            // non-fatal
        } finally {
            clearTimeout(timer);
        }

        updateWizardProgress();
        showToast(
            (dict.toast_cf_connected || '✅ Connected Cloudflare: {name}').replace('{name}', matchedAccount.name),
            'success'
        );

        document.getElementById('wizard-step-4')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (e: any) {
        showToast(`Cloudflare: ${e.message}`, 'error');
    } finally {
        setButtonLoading('btn-verify-cf', false, '#icon-cloudflare');
        if (btn) {
            const tokVal = (document.getElementById('manual-cf-token') as HTMLInputElement)?.value?.trim();
            btn.disabled = !tokVal;
        }
    }
}

export function confirmDomainChoiceAction(): void {
    const dict = getI18nDict();
    if (DEPLOY_STATE.customDomainEnabled) {
        const rootSelect = document.getElementById('deploy-custom-root-domain') as HTMLSelectElement | null;
        const parsed = parseSelectedCustomDomain();
        if (!parsed) {
            showToast(dict.toast_custom_domain_zone_required || 'Please select an active root domain', 'error');
            rootSelect?.focus();
            return;
        }

        DEPLOY_STATE.customDomain = parsed.fullHostname;
        DEPLOY_STATE.customDomainZoneId = parsed.zoneId;
    }

    DEPLOY_STATE.domainConfirmed = true;
    updateWizardProgress();
    showToast(dict.toast_domain_confirmed || '✓ Domain configuration saved, proceed to database setup', 'success');
    document.getElementById('wizard-step-5')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

export function disconnectGitHubAction(): void {
    const dict = getI18nDict();
    DEPLOY_STATE.ghToken = '';
    DEPLOY_STATE.ghUser = '';
    DEPLOY_STATE.ghEmail = '';
    DEPLOY_STATE.ghAvatar = '';
    DEPLOY_STATE.ghRepoSynced = '';
    DEPLOY_STATE.ghRepoUrl = '';
    DEPLOY_STATE.cfGitDeployed = false;
    clearStepOverrides();
    saveStoredGitDeployed(false);
    clearStoredGitHubCredentials();
    const input = document.getElementById('manual-gh-token') as HTMLInputElement | null;
    if (input) input.value = '';
    updateWizardProgress();
    showToast(dict.toast_gh_disconnected || 'Disconnected from GitHub', 'info');
}

export function disconnectCloudflareAction(): void {
    const dict = getI18nDict();
    DEPLOY_STATE.cfToken = '';
    DEPLOY_STATE.cfAccountId = '';
    DEPLOY_STATE.cfAccountName = '';
    DEPLOY_STATE.customDomainZoneId = '';
    DEPLOY_STATE.domainConfirmed = false;
    DEPLOY_STATE.liveUrl = '';
    DEPLOY_STATE.d1DatabaseId = '';
    DEPLOY_STATE.workerName = 'nodeauth-byos';
    clearStepOverrides();
    clearStoredCloudflareCredentials();
    clearStoredDeploymentResult();
    resetCachedZones();
    const tInput = document.getElementById('manual-cf-token') as HTMLInputElement | null;
    if (tInput) tInput.value = '';
    updateWizardProgress();
    showToast(dict.toast_cf_disconnected || 'Disconnected from Cloudflare', 'info');
}
