import { getI18nDict } from '@/client/core/i18n';
import { showToast } from '@/client/ui/toast';

export function switchTab(targetId: string): void {
    document.querySelectorAll('.nav-item').forEach((item) => {
        item.classList.toggle('active', item.getAttribute('data-target') === targetId);
    });

    // Deactivate all tool sections
    document.querySelectorAll('.tool-section').forEach((panel) => {
        panel.classList.remove('active-tool');
    });

    const activePanel = document.getElementById(`tool-${targetId}`);
    if (activePanel) activePanel.classList.add('active-tool');

    const sidebar = document.getElementById('mobile-sidebar');
    if (sidebar && sidebar.classList.contains('menu-open')) {
        sidebar.classList.remove('menu-open');
    }
}

export function toggleMobileMenu(): void {
    const sidebar = document.getElementById('mobile-sidebar');
    if (sidebar) sidebar.classList.toggle('menu-open');
}

export function copyElementContent(id: string): void {
    const el = document.getElementById(id);
    if (!el) return;
    const text = el.textContent || '';
    if (el.querySelector('.placeholder-text') || !text.trim()) return;

    const dict = getI18nDict();
    navigator.clipboard
        .writeText(text)
        .then(() => {
            showToast(dict.toast_copied || 'Copied to clipboard!', 'success');
            const btn = el.closest('.output-area')?.querySelector('.btn-copy');
            if (btn) {
                btn.innerHTML = '<svg><use href="#icon-check"/></svg>';
                (btn as HTMLElement).style.color = 'var(--success)';
                setTimeout(() => {
                    btn.innerHTML = '<svg><use href="#icon-copy"/></svg>';
                    (btn as HTMLElement).style.color = 'var(--text-main)';
                }, 2000);
            }
        })
        .catch((err) => {
            console.warn('Failed to copy to clipboard:', err);
            showToast(dict.toast_copy_failed || 'Failed to copy to clipboard', 'error');
        });
}
