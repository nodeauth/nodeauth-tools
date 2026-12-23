export const ITERATIONS = 100000;

/**
 * Generate cryptographically secure random key
 */
export function generateRandomString(len = 64): string {
    const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_-';
    let result = '';
    const array = new Uint32Array(len);
    window.crypto.getRandomValues(array);
    for (let i = 0; i < len; i++) {
        result += chars[array[i] % chars.length];
    }
    return result;
}

/**
 * Generate cryptographically secure 256-bit hex key
 */
export function generateRandomHex256(): string {
    const bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Safe conversion of Uint8Array to Base64 avoiding call stack limits
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
    let binary = '';
    const len = bytes.byteLength;
    const chunkSize = 0x8000; // 32KB chunking
    for (let i = 0; i < len; i += chunkSize) {
        binary += String.fromCharCode.apply(
            null,
            bytes.subarray(i, Math.min(i + chunkSize, len)) as unknown as number[]
        );
    }
    return btoa(binary);
}

/**
 * Base64 encode string with base64: prefix using modern TextEncoder
 */
export function encodeBase64WithPrefix(input: string): string {
    if (!input) return '';
    const encoder = new TextEncoder();
    const data = encoder.encode(input);
    return `base64:${uint8ArrayToBase64(data)}`;
}

/**
 * Hex encode string with hex: prefix
 */
export function encodeHexWithPrefix(input: string): string {
    if (!input) return '';
    const encoder = new TextEncoder();
    const data = encoder.encode(input);
    const hex = Array.from(data)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    return `hex:${hex}`;
}

/**
 * Logic Lock key derivation compatible with NodeAuth BYOS backend
 */
export async function getDerivedLicenseKey(masterKey: string, license?: string): Promise<Uint8Array> {
    const encoder = new TextEncoder();
    let licenseFeature = 'no_license_feature';
    try {
        if (license) {
            const clean = license.replace(/[^a-zA-Z0-9+/=]/g, '');
            const decoded = atob(clean);
            const parts = decoded.split('|');
            if (parts.length >= 3) {
                licenseFeature = parts[parts.length - 1];
            }
        }
    } catch (e) {}

    const baseKey = await window.crypto.subtle.importKey(
        'raw',
        encoder.encode(masterKey),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );

    const derivedSignature = await window.crypto.subtle.sign(
        'HMAC',
        baseKey,
        encoder.encode(`logic_lock_v1_${licenseFeature}`)
    );
    return new Uint8Array(derivedSignature);
}

/**
 * Batch AES-256-GCM encryption with PBKDF2 derivation
 */
export async function encryptAESBatch(
    secretStr: string,
    targetArea: string,
    licenseValue?: string,
    onPhase?: (phase: 'encrypting', count: number) => void
): Promise<string> {
    const encoder = new TextEncoder();
    const secretBuf = encoder.encode(secretStr);
    const dynamicSalt = await getDerivedLicenseKey(secretStr, licenseValue);

    const material = await window.crypto.subtle.importKey(
        'raw',
        secretBuf,
        { name: 'PBKDF2' },
        false,
        ['deriveKey']
    );

    const aesKey = await window.crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: dynamicSalt as BufferSource, iterations: ITERATIONS, hash: 'SHA-256' },
        material,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt']
    );

    const lines = targetArea.split('\n').filter((l) => l.trim() !== '');
    onPhase?.('encrypting', lines.length);

    const promises = lines.map(async (line) => {
        let prefix = '';
        let valToEncrypt = line.trim();
        const eqIndex = line.indexOf('=');
        if (eqIndex !== -1) {
            prefix = line.substring(0, eqIndex + 1);
            valToEncrypt = line.substring(eqIndex + 1).trim();
        }
        if (!valToEncrypt) return prefix;
        const iv = window.crypto.getRandomValues(new Uint8Array(12));
        const encrypted = await window.crypto.subtle.encrypt(
            { name: 'AES-GCM', iv },
            aesKey,
            encoder.encode(valToEncrypt)
        );
        const arr = new Uint8Array(encrypted);
        const tag = arr.slice(arr.length - 16);
        const cipher = arr.slice(0, arr.length - 16);
        return `${prefix}aes:${uint8ArrayToBase64(iv)}:${uint8ArrayToBase64(tag)}:${uint8ArrayToBase64(cipher)}`;
    });

    const encryptedLines = await Promise.all(promises);
    return encryptedLines.join('\n');
}
