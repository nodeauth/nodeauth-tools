import { describe, it, expect, beforeEach, vi } from 'vitest';
import { showToast } from '@/client/ui/toast';

describe('Toast Notification Component', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        document.body.innerHTML = '<div id="toast-container" class="toast-container"></div>';
    });

    it('should mount inside #toast-container with CSS-aligned class names', () => {
        showToast('Saved!', 'success');

        const container = document.getElementById('toast-container')!;
        const toast = container.querySelector('.toast');

        expect(toast).not.toBeNull();
        expect(toast?.className).toBe('toast success');
        expect(toast?.textContent).toBe('Saved!');
        // Ensure toast is not appended directly as a child of body when container exists
        expect(document.body.querySelector(':scope > .toast')).toBeNull();
    });

    it('should replace active toast and animate out before removal', () => {
        showToast('First', 'info');
        showToast('Second', 'error');

        const container = document.getElementById('toast-container')!;
        expect(container.querySelectorAll('.toast')).toHaveLength(1);
        expect(container.querySelector('.toast')?.className).toBe('toast error');

        vi.advanceTimersByTime(3200);
        expect(container.querySelector('.toast')?.classList.contains('toast-leaving')).toBe(true);

        vi.advanceTimersByTime(250);
        expect(container.querySelector('.toast')).toBeNull();
    });
});
