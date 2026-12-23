import { generateRandomString, encodeBase64WithPrefix, encodeHexWithPrefix, encryptAESBatch } from '@/client/core/crypto';
import { getSavedLicense, saveLicense } from '@/client/core/storage';
import { getI18nDict } from '@/client/core/i18n';
import { showToast } from '@/client/ui/toast';

export function generateRandom(): void {
    const lenInput = document.getElementById('random-length') as HTMLInputElement | null;
    const len = parseInt(lenInput?.value || '64', 10) || 64;
    const res = generateRandomString(len);
    const out = document.getElementById('random-out');
    if (out) out.textContent = res;
}

export function encodeBase64(): void {
    const input = (document.getElementById('b64-in') as HTMLInputElement | null)?.value || '';
    const out = document.getElementById('b64-out');
    if (out) out.textContent = encodeBase64WithPrefix(input);
}

export function encodeHex(): void {
    const input = (document.getElementById('hex-in') as HTMLInputElement | null)?.value || '';
    const out = document.getElementById('hex-out');
    if (out) out.textContent = encodeHexWithPrefix(input);
}

export function handleSaveLicense(): void {
    const val = (document.getElementById('aes-license') as HTMLInputElement | null)?.value.trim() || '';
    saveLicense(val);
    if (val) {
        showToast(getI18nDict().toast_saved || 'License saved locally', 'success');
    }
}

export function handleLoadLicense(): void {
    const saved = getSavedLicense();
    if (saved) {
        const input = document.getElementById('aes-license') as HTMLInputElement | null;
        if (input) input.value = saved;
        const details = document.getElementById('aes-legacy-license') as HTMLDetailsElement | null;
        if (details) details.open = true;
    }
}

export async function encryptAES(): Promise<void> {
    const dict = getI18nDict();
    const secretStr = (document.getElementById('aes-secret') as HTMLInputElement | null)?.value.trim() || '';
    const targetArea = (document.getElementById('aes-target') as HTMLTextAreaElement | null)?.value || '';
    const out = document.getElementById('aes-out');
    const btn = document.getElementById('btn-encrypt') as HTMLButtonElement | null;

    if (!secretStr || !targetArea.trim()) {
        showToast(dict.err_missing || 'Please provide JWT_SECRET and values', 'error');
        return;
    }

    try {
        if (btn) btn.disabled = true;
        const licenseValue = (document.getElementById('aes-license') as HTMLInputElement | null)?.value.trim();
        if (out) {
            out.className = '';
            (out as HTMLElement).style.color = '';
            out.innerHTML = `<span class="placeholder-text">${dict.status_derive || 'Deriving root key...'}</span>`;
        }

        const encryptedOutput = await encryptAESBatch(secretStr, targetArea, licenseValue, (_phase, count) => {
            if (out) {
                out.innerHTML = `<span class="placeholder-text">${(dict.status_encrypting || 'Encrypting {n} items...').replace('{n}', String(count))}</span>`;
            }
        });
        if (out) {
            out.className = '';
            (out as HTMLElement).style.color = '';
            out.textContent = encryptedOutput;
        }
        showToast(dict.toast_aes_success || 'Encryption successful', 'success');
    } catch (e: any) {
        if (out) {
            out.textContent = `❌ ${e.message}`;
            out.className = 'placeholder-text error';
            (out as HTMLElement).style.color = 'var(--error)';
        }
        showToast(e.message, 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}
