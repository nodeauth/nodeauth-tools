import { getSavedTheme, saveTheme } from '@/client/core/storage';

export function updateThemeIcons(theme: string): void {
    document.querySelectorAll('.theme-btn').forEach((btn) => {
        btn.innerHTML =
            theme === 'light'
                ? '<svg><use href="#icon-moon"/></svg>'
                : '<svg><use href="#icon-sun"/></svg>';
    });
}

/**
 * Executes a theme mutation with transitions temporarily disabled across the DOM tree.
 * Prevents color inversion flashing and visual tearing when CSS variables change.
 */
function withTransitionSuppression(fn: () => void): void {
    const root = document.documentElement;
    root.classList.add('disable-transitions');
    try {
        fn();
    } finally {
        requestAnimationFrame(() => {
            root.classList.remove('disable-transitions');
        });
    }
}

export function toggleTheme(): void {
    withTransitionSuppression(() => {
        const isDark = document.body.getAttribute('data-theme') === 'dark';
        const newTheme = isDark ? 'light' : 'dark';
        document.body.setAttribute('data-theme', newTheme);
        saveTheme(newTheme);
        updateThemeIcons(newTheme);
    });
}

export function initTheme(): void {
    const sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const defaultTheme = sysDark ? 'dark' : 'light';
    const savedTheme = getSavedTheme() || defaultTheme;
    document.body.setAttribute('data-theme', savedTheme);
    updateThemeIcons(savedTheme);
}
