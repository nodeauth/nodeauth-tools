import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ACTION_HANDLERS, initEventDelegation } from '@/client/core/actions';

describe('Centralized Action Delegation Module', () => {
    const tempActions: string[] = [];

    beforeEach(() => {
        document.body.innerHTML = '';
        initEventDelegation();
    });

    afterEach(() => {
        for (const key of tempActions.splice(0)) {
            delete ACTION_HANDLERS[key];
        }
    });

    function registerTempAction(name: string, fn: (el: HTMLElement, e: Event) => void): void {
        tempActions.push(name);
        ACTION_HANDLERS[name] = fn;
    }

    it('should trigger click action when clicking on element with data-action', () => {
        const spy = vi.fn();
        registerTempAction('test-click', spy);

        const btn = document.createElement('button');
        btn.setAttribute('data-action', 'test-click');
        btn.innerHTML = '<span>Nested Click</span>';
        document.body.appendChild(btn);

        // Click inner child to test .closest() resolution
        const span = btn.querySelector('span')!;
        span.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(spy).toHaveBeenCalledTimes(1);
    });

    it('should pass target element and event to the handler', () => {
        let capturedTarget: HTMLElement | null = null;
        registerTempAction('test-target', (el) => {
            capturedTarget = el;
        });

        const btn = document.createElement('button');
        btn.setAttribute('data-action', 'test-target');
        btn.setAttribute('data-target', 'my-element-id');
        document.body.appendChild(btn);

        btn.click();

        expect(capturedTarget).toBe(btn);
        expect((capturedTarget as HTMLElement | null)?.getAttribute('data-target')).toBe('my-element-id');
    });

    it('should safely ignore clicks on elements without data-action', () => {
        const div = document.createElement('div');
        div.innerHTML = '<p>Normal text</p>';
        document.body.appendChild(div);

        expect(() => {
            div.querySelector('p')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        }).not.toThrow();
    });

    it('should trigger change action without double-firing on select or radio click', () => {
        const selectSpy = vi.fn();
        registerTempAction('test-change', selectSpy);

        const select = document.createElement('select');
        select.setAttribute('data-action', 'test-change');
        select.innerHTML = '<option value="a">A</option><option value="b">B</option>';
        document.body.appendChild(select);

        select.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(selectSpy).toHaveBeenCalledTimes(0);

        select.dispatchEvent(new Event('change', { bubbles: true }));
        expect(selectSpy).toHaveBeenCalledTimes(1);

        const radioSpy = vi.fn();
        registerTempAction('test-radio', radioSpy);

        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.setAttribute('data-action', 'test-radio');
        document.body.appendChild(radio);

        // Clicking an unchecked radio natively dispatches one `change` event; click listener must not double-fire
        radio.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(radioSpy).toHaveBeenCalledTimes(1);

        // Clicking an already-checked radio does not dispatch `change` and must not trigger action
        radio.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(radioSpy).toHaveBeenCalledTimes(1);
    });

    it('should trigger input action with data-action-input', () => {
        const spy = vi.fn();
        registerTempAction('test-input', spy);

        const input = document.createElement('input');
        input.setAttribute('data-action-input', 'test-input');
        document.body.appendChild(input);

        input.dispatchEvent(new Event('input', { bubbles: true }));

        expect(spy).toHaveBeenCalledTimes(1);
    });

    it('should trigger blur action with data-action-blur', () => {
        const spy = vi.fn();
        registerTempAction('test-blur', spy);

        const input = document.createElement('input');
        input.setAttribute('data-action-blur', 'test-blur');
        document.body.appendChild(input);

        input.dispatchEvent(new FocusEvent('blur', { bubbles: false }));

        expect(spy).toHaveBeenCalledTimes(1);
    });

    it('should trigger enter key action with data-action-enter and ignore other keys', () => {
        const spy = vi.fn();
        registerTempAction('test-enter', spy);

        const input = document.createElement('input');
        input.setAttribute('data-action-enter', 'test-enter');
        document.body.appendChild(input);

        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        expect(spy).toHaveBeenCalledTimes(0);

        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(spy).toHaveBeenCalledTimes(1);
    });
});
