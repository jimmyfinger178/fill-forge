import { describe, expect, it } from 'vitest';
import {
  mountBadge,
  mountConfirmOverlay,
  isOverlayHost,
} from '../src/content/overlay';

describe('overlay: test-data badge', () => {
  it('renders into a shadow root with textContent and Russian text', () => {
    const badge = mountBadge(document);
    expect(isOverlayHost(badge.host)).toBe(true);
    expect(badge.host.shadowRoot).not.toBeNull();
    const text = badge.host.shadowRoot?.textContent ?? '';
    expect(text).toContain('ТЕСТОВЫЕ ДАННЫЕ');
    expect(text).toContain('Dummy Deck');
    // No page-injected markup: only plain elements created by the overlay.
    expect(badge.host.shadowRoot?.querySelector('script')).toBeNull();
    badge.setBadge('ТЕСТОВЫЕ ДАННЫЕ · Dummy Deck — заполнение…');
    expect(badge.host.shadowRoot?.textContent ?? '').toContain('заполнение');
    badge.dispose();
    expect(document.querySelector('[data-dummydeck-ui]')).toBeNull();
  });

  it('replaces a previous overlay instead of stacking hosts', () => {
    const first = mountBadge(document);
    const second = mountBadge(document);
    expect(document.querySelectorAll('[data-dummydeck-ui]')).toHaveLength(1);
    second.dispose();
    void first;
  });
});

describe('overlay: on-page confirmation', () => {
  it('shows the hostname as text and calls onConfirm on the explicit button click', () => {
    let confirmed = 0;
    let canceled = 0;
    const overlay = mountConfirmOverlay(document, {
      hostname: 'example.test',
      onConfirm: () => confirmed++,
      onCancel: () => canceled++,
    });
    const shadow = overlay.host.shadowRoot;
    expect(shadow?.textContent ?? '').toContain('example.test');
    expect(shadow?.textContent ?? '').toContain('ТЕСТОВЫЕ ДАННЫЕ');
    const buttons = Array.from(shadow?.querySelectorAll('button') ?? []);
    expect(buttons.map((b) => b.textContent)).toEqual(['Отмена', 'Подтвердить и заполнить']);
    // Nothing happens without a click.
    expect(confirmed).toBe(0);
    buttons[0]?.click();
    expect(confirmed).toBe(0);
    expect(canceled).toBe(1);
    expect(document.querySelector('[data-dummydeck-ui]')).toBeNull();
  });

  it('confirms only after clicking the confirm button and closes itself', () => {
    let confirmed = 0;
    const overlay = mountConfirmOverlay(document, {
      hostname: '<img src=x onerror=alert(1)>.test',
      onConfirm: () => confirmed++,
      onCancel: () => undefined,
    });
    const shadow = overlay.host.shadowRoot;
    // Hostile hostname is shown literally, never parsed as HTML.
    expect(shadow?.querySelector('img')).toBeNull();
    expect(shadow?.textContent ?? '').toContain('<img src=x onerror=alert(1)>.test');
    const confirm = Array.from(shadow?.querySelectorAll('button') ?? []).find((b) => b.textContent?.startsWith('Подтвердить'));
    confirm?.click();
    expect(confirmed).toBe(1);
    expect(document.querySelector('[data-dummydeck-ui]')).toBeNull();
  });
});
