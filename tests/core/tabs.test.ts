import { describe, it, expect, beforeEach, vi } from 'vitest';
import { switchTab, copyElementContent } from '@/client/ui/tabs';
import { initEventDelegation } from '@/client/core/actions';

describe('Tabs Navigation & View Switching', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <div class="sidebar-nav">
                <button class="nav-item active" data-action="switch-tab" data-target="deploy">Deploy</button>
                <button class="nav-item" data-action="switch-tab" data-target="random">Random</button>
                <button class="nav-item" data-action="switch-tab" data-target="aes">AES</button>
            </div>
            <section id="tool-deploy" class="tool-section active-tool"></section>
            <section id="tool-random" class="tool-section"></section>
            <section id="tool-aes" class="tool-section"></section>
        `;
        initEventDelegation();
    });

    it('should switch active-tool class between tool-sections', () => {
        const deploySec = document.getElementById('tool-deploy')!;
        const randomSec = document.getElementById('tool-random')!;
        const randomBtn = document.querySelector('.nav-item[data-target="random"]')!;
        const deployBtn = document.querySelector('.nav-item[data-target="deploy"]')!;

        expect(deploySec.classList.contains('active-tool')).toBe(true);
        expect(randomSec.classList.contains('active-tool')).toBe(false);

        switchTab('random');

        expect(deploySec.classList.contains('active-tool')).toBe(false);
        expect(randomSec.classList.contains('active-tool')).toBe(true);
        expect(randomBtn.classList.contains('active')).toBe(true);
        expect(deployBtn.classList.contains('active')).toBe(false);
    });

    it('should switch tabs via centralized event delegation', () => {
        const randomBtn = document.querySelector('.nav-item[data-target="random"]') as HTMLButtonElement;
        const randomSec = document.getElementById('tool-random')!;
        const deploySec = document.getElementById('tool-deploy')!;

        randomBtn.click();

        expect(randomSec.classList.contains('active-tool')).toBe(true);
        expect(deploySec.classList.contains('active-tool')).toBe(false);
    });

    it('should copy text successfully when clipboard API succeeds', async () => {
        const writeTextMock = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: writeTextMock },
            configurable: true,
            writable: true,
        });

        document.body.innerHTML += `
            <div class="output-area">
                <div id="test-output">my-secret-key-12345</div>
                <button class="btn-copy"></button>
            </div>
        `;

        copyElementContent('test-output');
        expect(writeTextMock).toHaveBeenCalledWith('my-secret-key-12345');
    });

    it('should safely handle clipboard API rejection without throwing unhandled rejection', async () => {
        const writeTextMock = vi.fn().mockRejectedValue(new Error('Clipboard permission denied'));
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: writeTextMock },
            configurable: true,
            writable: true,
        });

        document.body.innerHTML += `
            <div class="output-area">
                <div id="test-output-err">my-secret-key-error</div>
                <button class="btn-copy"></button>
            </div>
        `;

        // Should not throw
        expect(() => copyElementContent('test-output-err')).not.toThrow();
    });
});
