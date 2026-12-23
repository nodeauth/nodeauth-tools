export type ToastType = 'info' | 'success' | 'error';

let hideTimer: ReturnType<typeof setTimeout> | undefined;
let removeTimer: ReturnType<typeof setTimeout> | undefined;

export function showToast(message: string, type: ToastType = 'info'): void {
    if (hideTimer) clearTimeout(hideTimer);
    if (removeTimer) clearTimeout(removeTimer);

    const container = document.getElementById('toast-container') || document.body;
    const existing = container.querySelector('.toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.textContent = message;
    container.appendChild(toast);

    hideTimer = setTimeout(() => {
        toast.classList.add('toast-leaving');
        removeTimer = setTimeout(() => toast.remove(), 250);
    }, 3200);
}
