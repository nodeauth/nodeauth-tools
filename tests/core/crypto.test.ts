import { describe, it, expect } from 'vitest';
import {
    generateRandomString,
    generateRandomHex256,
    uint8ArrayToBase64,
    encodeBase64WithPrefix,
    encodeHexWithPrefix,
    getDerivedLicenseKey,
    encryptAESBatch,
} from '@/client/core/crypto';

/**
 * Crypto & Encoders Core Module Unit Tests
 *
 * Core Objectives:
 * Verify correctness and security of client Web Crypto algorithms and environment variable encoders/decoders.
 * Aligned with NodeAuth BYOS deployment spec: generate high-entropy 256-bit keys, securely derive PBKDF2 dynamic salts,
 * and batch-encrypt environment variables using AES-256-GCM format.
 *
 * Key Verification Points:
 * 1. Format and length of 256-bit high-entropy hexadecimal key generation.
 * 2. Stack-safe large Uint8Array to Base64 conversion (32KB chunking).
 * 3. Base64 and Hex prefix specifications (base64: / hex:).
 * 4. AES-256-GCM batch encryption format alignment (prefix:aes:iv:tag:cipher).
 */

describe('Crypto & Encoder Engine', () => {
    /**
     * Case 01: Cryptographic random string generation
     * Target: Verify generation of secure character sequences with specified length.
     * Solves: Ensures strings used for JWT or temporary secrets have controlled length and safe charset.
     */
    it('should generate cryptographically random strings of specified length', () => {
        const secret32 = generateRandomString(32);
        const secret64 = generateRandomString(64);

        expect(secret32).toHaveLength(32);
        expect(secret64).toHaveLength(64);
        expect(secret32).not.toEqual(secret64);
        // Verify it contains only safe Base64URL-friendly characters
        expect(/^[a-zA-Z0-9_-]+$/.test(secret32)).toBe(true);
    });

    /**
     * Case 02: 256-bit Hex key generation
     * Target: Verify generation of 64 hex characters (32 bytes / 256 bits) for ENCRYPTION_KEY and JWT_SECRET.
     * Solves: Ensures core signing and symmetric encryption keys meet industry security standards.
     */
    it('should generate 256-bit hexadecimal keys (64 hex characters)', () => {
        const hexKey = generateRandomHex256();
        expect(hexKey).toHaveLength(64);
        expect(/^[0-9a-f]{64}$/.test(hexKey)).toBe(true);
    });

    /**
     * Case 03: Stack-safe large Uint8Array to Base64 conversion
     * Target: Verify chunking strategy prevents String.fromCharCode call stack overflow.
     * Solves: Prevents RangeError: Maximum call stack size exceeded when handling >65536 bytes.
     */
    it('should convert large Uint8Array to base64 without call stack overflow', () => {
        // Create 100KB test buffer (well exceeding default function call stack limit)
        const largeBuf = new Uint8Array(1024 * 100);
        for (let i = 0; i < largeBuf.length; i++) {
            largeBuf[i] = i % 256;
        }

        const b64 = uint8ArrayToBase64(largeBuf);
        expect(typeof b64).toBe('string');
        expect(b64.length).toBeGreaterThan(0);

        // Verify roundtrip fidelity
        const decodedBinary = atob(b64);
        expect(decodedBinary.length).toBe(largeBuf.length);
        expect(decodedBinary.charCodeAt(0)).toBe(0);
        expect(decodedBinary.charCodeAt(255)).toBe(255);
    });

    /**
     * Case 04: Base64 and Hex prefix encoding for environment variables
     * Target: Align with NodeAuth environment variable parsing specification (base64: and hex: prefixes).
     */
    it('should encode strings with base64: and hex: prefixes', () => {
        expect(encodeBase64WithPrefix('')).toBe('');
        expect(encodeHexWithPrefix('')).toBe('');

        const text = 'nodeauth-test-secret';
        const b64Prefixed = encodeBase64WithPrefix(text);
        const hexPrefixed = encodeHexWithPrefix(text);

        expect(b64Prefixed.startsWith('base64:')).toBe(true);
        expect(hexPrefixed.startsWith('hex:')).toBe(true);

        const rawB64 = b64Prefixed.replace('base64:', '');
        expect(atob(rawB64)).toBe(text);

        const rawHex = hexPrefixed.replace('hex:', '');
        const decodedFromHex = rawHex.match(/.{1,2}/g)?.map((byte) => String.fromCharCode(parseInt(byte, 16))).join('');
        expect(decodedFromHex).toBe(text);
    });

    /**
     * Case 05: Logic Lock dynamic key derivation
     * Target: Verify HMAC-SHA256 dynamic salt derivation coupled with License features.
     */
    it('should derive consistent license salt from master key', async () => {
        const masterKey = 'test-master-key-123456';
        const saltDefault = await getDerivedLicenseKey(masterKey);
        expect(saltDefault).toBeInstanceOf(Uint8Array);
        expect(saltDefault.length).toBe(32); // SHA-256 digest is 32 bytes

        // Identical inputs must yield identical Salt
        const saltDefaultRepeat = await getDerivedLicenseKey(masterKey);
        expect(Array.from(saltDefault)).toEqual(Array.from(saltDefaultRepeat));

        // Distinct License features must produce differentiated Salt
        const mockLicense = btoa('user|order|pro_feature');
        const saltWithLicense = await getDerivedLicenseKey(masterKey, mockLicense);
        expect(Array.from(saltDefault)).not.toEqual(Array.from(saltWithLicense));
    });

    /**
     * Case 06: AES-256-GCM batch encryption pipeline
     * Target: Verify line-by-line batch encryption output, preserving KEY= prefix with aes:iv:tag:cipher structure.
     * Solves: Ensures multiline configs can be batch-encrypted and deployed directly to production Worker.
     */
    it('should batch encrypt environment variables with AES-256-GCM format', async () => {
        const secret = 'super-secret-jwt-key-32-chars-length!';
        const inputEnv = [
            'OAUTH_SECRET=my-github-oauth-secret',
            'ADMIN_TOKEN=sk_live_1234567890',
            'EMPTY_KEY=',
        ].join('\n');

        const encrypted = await encryptAESBatch(secret, inputEnv);
        const lines = encrypted.split('\n');

        expect(lines).toHaveLength(3);

        // Verify key names are preserved
        expect(lines[0].startsWith('OAUTH_SECRET=aes:')).toBe(true);
        expect(lines[1].startsWith('ADMIN_TOKEN=aes:')).toBe(true);
        expect(lines[2]).toBe('EMPTY_KEY='); // Empty values are not encrypted

        // Validate ciphertext structure: aes:iv:tag:cipher (4 segments)
        const parts0 = lines[0].replace('OAUTH_SECRET=', '').split(':');
        expect(parts0).toHaveLength(4);
        expect(parts0[0]).toBe('aes');
        expect(atob(parts0[1])).toHaveLength(12); // GCM IV is 12 bytes
        expect(atob(parts0[2])).toHaveLength(16); // GCM Tag is 16 bytes
        expect(atob(parts0[3]).length).toBeGreaterThan(0); // Cipher payload
    });
});
