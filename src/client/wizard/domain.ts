import { DEPLOY_STATE } from '@/client/wizard/state';
import {
    getAccountZones,
    isValidCustomHostname,
    type CFZone,
} from '@/client/services/cloudflare';
import { showToast } from '@/client/ui/toast';
import { getI18nDict } from '@/client/core/i18n';

let cachedZones: CFZone[] | null = null;

export function getCachedZones(): CFZone[] {
    return cachedZones || [];
}

export function setCachedZones(zones: CFZone[]): void {
    cachedZones = zones;
}

export function resetCachedZones(): void {
    cachedZones = null;
}

function populateZoneSelect(zones: CFZone[]): void {
    const rootSelect = document.getElementById('deploy-custom-root-domain') as HTMLSelectElement | null;
    if (!rootSelect) return;

    const dict = getI18nDict();
    rootSelect.replaceChildren();

    if (!zones || zones.length === 0) {
        rootSelect.add(new Option(dict.deploy_custom_root_empty || 'No active zones found (Zone: Read required)', ''));
        handleCustomDomainChange();
        return;
    }

    rootSelect.add(new Option(dict.deploy_custom_root_ph || '-- Select Root Domain --', ''));
    for (const z of zones) {
        const label = z.status && z.status !== 'active' ? `${z.name} (${z.status})` : z.name;
        rootSelect.add(new Option(label, `${z.id}:${z.name}`));
    }

    // Auto-select if there is only 1 domain under the account
    if (zones.length === 1) {
        rootSelect.selectedIndex = 1;
    }

    handleCustomDomainChange();
}

export async function loadAccountZonesForSelect(): Promise<void> {
    const rootSelect = document.getElementById('deploy-custom-root-domain') as HTMLSelectElement | null;
    if (!rootSelect) return;

    const dict = getI18nDict();
    const token =
        DEPLOY_STATE.cfToken ||
        (document.getElementById('manual-cf-token') as HTMLInputElement | null)?.value?.trim() ||
        '';

    if (!token) {
        rootSelect.replaceChildren(new Option(dict.deploy_custom_root_ph || '-- Select Root Domain --', ''));
        return;
    }

    if (cachedZones && cachedZones.length > 0) {
        populateZoneSelect(cachedZones);
        return;
    }

    rootSelect.replaceChildren(new Option(dict.deploy_custom_root_loading || 'Loading domains...', ''));

    try {
        const zones = await getAccountZones(token, DEPLOY_STATE.cfAccountId);
        cachedZones = zones;
        populateZoneSelect(zones);
    } catch (e: any) {
        console.warn('Failed to load CF Zones for custom domain select:', e);
        const fallbackErr = dict.deploy_custom_root_empty || 'No active zones found (Zone: Read required)';
        rootSelect.replaceChildren(new Option(fallbackErr, ''));
        const statusMsg = document.getElementById('custom-domain-status-msg');
        if (statusMsg) {
            statusMsg.className = 'text-xs mt-1 domain-status-invalid';
            statusMsg.textContent = `⚠️ ${e.message || fallbackErr}`;
            statusMsg.classList.remove('hidden');
        }
        showToast(e.message || fallbackErr, 'error');
    }
}

export function handleDomainModeChange(mode: 'workers.dev' | 'custom'): void {
    const isCustom = mode === 'custom';
    DEPLOY_STATE.customDomainEnabled = isCustom;

    const inputBox = document.getElementById('custom-domain-input-box');
    const defaultRadio = document.getElementById('domain-mode-default') as HTMLInputElement | null;
    const customRadio = document.getElementById('domain-mode-custom') as HTMLInputElement | null;

    if (defaultRadio) defaultRadio.checked = !isCustom;
    if (customRadio) customRadio.checked = isCustom;

    if (inputBox) {
        if (isCustom) {
            inputBox.classList.remove('hidden');
            void loadAccountZonesForSelect();
            const subInput = document.getElementById('deploy-custom-subdomain') as HTMLInputElement | null;
            subInput?.focus();
            handleCustomDomainChange();
        } else {
            inputBox.classList.add('hidden');
            const previewRow = document.getElementById('custom-domain-preview-row');
            if (previewRow) previewRow.classList.add('hidden');
            const statusMsg = document.getElementById('custom-domain-status-msg');
            if (statusMsg) {
                statusMsg.textContent = '';
                statusMsg.classList.add('hidden');
            }
        }
    }
}

export interface ParsedCustomDomain {
    zoneId: string;
    zoneName: string;
    fullHostname: string;
}

export function parseSelectedCustomDomain(): ParsedCustomDomain | null {
    const subInput = document.getElementById('deploy-custom-subdomain') as HTMLInputElement | null;
    const rootSelect = document.getElementById('deploy-custom-root-domain') as HTMLSelectElement | null;
    const sub = (subInput?.value || '').trim().replace(/^\.+|\.+$/g, '').toLowerCase();
    const selectedVal = rootSelect?.value || '';

    if (!selectedVal || selectedVal.startsWith('--')) return null;

    const [zoneId, zoneName] = selectedVal.split(':');
    if (!zoneId || !zoneName) return null;

    return {
        zoneId,
        zoneName,
        fullHostname: sub ? `${sub}.${zoneName}` : zoneName,
    };
}

export function handleCustomDomainChange(): void {
    const dict = getI18nDict();
    const previewRow = document.getElementById('custom-domain-preview-row');
    const previewVal = document.getElementById('custom-domain-preview-val');
    const statusMsg = document.getElementById('custom-domain-status-msg');

    const parsed = parseSelectedCustomDomain();
    if (!parsed) {
        DEPLOY_STATE.customDomain = '';
        DEPLOY_STATE.customDomainZoneId = '';
        if (previewRow) previewRow.classList.add('hidden');
        if (statusMsg) {
            statusMsg.textContent = '';
            statusMsg.classList.add('hidden');
        }
        return;
    }

    DEPLOY_STATE.customDomainZoneId = parsed.zoneId;
    DEPLOY_STATE.customDomain = parsed.fullHostname;

    if (previewRow && previewVal) {
        previewVal.textContent = `https://${parsed.fullHostname}`;
        previewRow.classList.remove('hidden');
    }

    if (!statusMsg) return;
    statusMsg.classList.remove('hidden');

    if (!isValidCustomHostname(parsed.fullHostname)) {
        statusMsg.className = 'text-xs mt-1 domain-status-invalid';
        statusMsg.textContent = dict.domain_hint_invalid_format || '⚠️ Please enter a valid FQDN domain, e.g. auth.example.com';
        return;
    }

    statusMsg.className = 'text-xs mt-1 domain-status-valid';
    statusMsg.textContent =
        dict.domain_hint_format_valid ||
        '✓ Domain format valid. Zone matching and routing will be attached during deployment.';
}
