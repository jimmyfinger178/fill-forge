// Page indicator and on-page confirmation overlay, rendered inside a shadow root.
// All text is set through textContent; no HTML sinks, no inline event handlers.
// Styles are applied via CSSOM property assignment.

export type OverlayMode = 'badge' | 'confirm';

const HOST_ATTRIBUTE = 'data-dummydeck-ui';

export function styled<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, styles: Partial<CSSStyleDeclaration>, text?: string): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  for (const key of Object.keys(styles) as (keyof CSSStyleDeclaration)[]) {
    const value = styles[key];
    if (typeof value === 'string') {
      // CSSStyleDeclaration accepts camelCase property names.
      (el.style as unknown as Record<string, string>)[key as string] = value;
    }
  }
  if (text !== undefined) el.textContent = text;
  return el;
}

export const COLORS = {
  badgeBg: '#1e1b4b',
  badgeText: '#ffffff',
  accent: '#fbbf24',
  panelBg: '#ffffff',
  panelText: '#161b26',
  muted: '#5b6577',
  border: '#d9dfea',
  primaryBg: '#4338ca',
  primaryText: '#ffffff',
  secondaryBg: '#eef0f6',
  secondaryText: '#161b26',
};

export interface OverlayController {
  readonly host: HTMLElement;
  setBadge(text: string): void;
  setStatus(text: string): void;
  dispose(): void;
}

export interface ConfirmOverlayOptions {
  hostname: string;
  onConfirm: () => void;
  onCancel: () => void;
}

function makeHost(doc: Document, kind: string): { host: HTMLElement; shadow: ShadowRoot } {
  const host = doc.createElement('div');
  host.setAttribute(HOST_ATTRIBUTE, kind);
  host.setAttribute('data-dummydeck-version', '1');
  host.style.position = 'fixed';
  host.style.zIndex = '2147483647';
  host.style.top = '0';
  host.style.left = '0';
  host.style.width = '0';
  host.style.height = '0';
  const shadow = host.attachShadow({ mode: 'open' });
  const parent = doc.documentElement ?? doc.body;
  parent.appendChild(host);
  return { host, shadow };
}

function createHost(doc: Document): { host: HTMLElement; shadow: ShadowRoot } {
  const existing = doc.querySelector(`[${HOST_ATTRIBUTE}]`);
  if (existing) existing.remove();
  return makeHost(doc, '1');
}

/**
 * Dedicated host for the field picker: replaces only a previous picker host and keeps
 * a badge or confirmation overlay (if any) intact.
 */
export function createPickerHost(doc: Document): { host: HTMLElement; shadow: ShadowRoot } {
  const existing = doc.querySelector(`[${HOST_ATTRIBUTE}="picker"]`);
  if (existing) existing.remove();
  return makeHost(doc, 'picker');
}

/** Small persistent badge: "ТЕСТОВЫЕ ДАННЫЕ · Dummy Deck". */
export function mountBadge(doc: Document, text = 'ТЕСТОВЫЕ ДАННЫЕ · Dummy Deck'): OverlayController {
  const { host, shadow } = createHost(doc);
  const wrap = styled(doc, 'div', {
    position: 'fixed', right: '12px', bottom: '12px', display: 'flex', alignItems: 'center', gap: '6px',
    padding: '5px 10px', borderRadius: '999px', background: COLORS.badgeBg, color: COLORS.badgeText,
    font: '600 11px/1.3 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif',
    letterSpacing: '0.02em', boxShadow: '0 2px 8px rgba(0,0,0,0.25)', pointerEvents: 'none', userSelect: 'none',
    whiteSpace: 'nowrap', maxWidth: 'calc(100vw - 24px)', overflow: 'hidden', textOverflow: 'ellipsis',
  });
  wrap.setAttribute('role', 'status');
  wrap.setAttribute('aria-live', 'polite');
  const dot = styled(doc, 'span', {
    display: 'inline-block', width: '7px', height: '7px', borderRadius: '50%', background: COLORS.accent, flex: '0 0 auto',
  });
  const label = styled(doc, 'span', {}, text);
  wrap.append(dot, label);
  shadow.append(wrap);
  return {
    host,
    setBadge(next: string) {
      label.textContent = next;
    },
    setStatus() {
      // The badge has no separate status line.
    },
    dispose() {
      wrap.remove();
      host.remove();
    },
  };
}

/** Confirmation panel shown on the page for the context-menu flow. */
export function mountConfirmOverlay(doc: Document, options: ConfirmOverlayOptions): OverlayController {
  const { host, shadow } = createHost(doc);

  const wrap = styled(doc, 'div', {
    position: 'fixed', right: '16px', bottom: '16px', width: '320px', maxWidth: 'calc(100vw - 32px)',
    background: COLORS.panelBg, color: COLORS.panelText, borderRadius: '12px', border: `2px solid ${COLORS.accent}`,
    boxShadow: '0 12px 32px rgba(0,0,0,0.28)', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px',
    font: '13px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif', pointerEvents: 'auto',
  });
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-label', 'Dummy Deck: подтверждение домена');

  const badge = styled(doc, 'div', {
    alignSelf: 'flex-start', padding: '3px 8px', borderRadius: '999px', background: COLORS.badgeBg,
    color: COLORS.badgeText, font: '600 10px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif',
    letterSpacing: '0.03em',
  }, 'ТЕСТОВЫЕ ДАННЫЕ · Dummy Deck');

  const title = styled(doc, 'div', { fontWeight: '700', fontSize: '14px' }, 'Заполнить форму тестовыми данными?');
  const text = styled(doc, 'div', { color: COLORS.muted },
    `Домен ${options.hostname} ещё не подтверждён. Подтвердите его, чтобы Dummy Deck мог заполнять формы на этом сайте.`);
  const status = styled(doc, 'div', { color: COLORS.muted, fontSize: '12px', minHeight: '0' }, '');
  status.setAttribute('aria-live', 'polite');

  const row = styled(doc, 'div', { display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' });
  const confirmBtn = styled(doc, 'button', {
    padding: '7px 12px', borderRadius: '8px', border: 'none', background: COLORS.primaryBg, color: COLORS.primaryText,
    font: '600 13px/1.2 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif', cursor: 'pointer',
  }, 'Подтвердить и заполнить');
  confirmBtn.type = 'button';
  const cancelBtn = styled(doc, 'button', {
    padding: '7px 12px', borderRadius: '8px', border: `1px solid ${COLORS.border}`, background: COLORS.secondaryBg,
    color: COLORS.secondaryText, font: '600 13px/1.2 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif', cursor: 'pointer',
  }, 'Отмена');
  cancelBtn.type = 'button';
  row.append(cancelBtn, confirmBtn);

  const close = (): void => {
    host.remove();
  };
  confirmBtn.addEventListener('click', () => {
    status.textContent = 'Домен подтверждён. Заполняем форму…';
    close();
    options.onConfirm();
  });
  cancelBtn.addEventListener('click', () => {
    close();
    options.onCancel();
  });

  wrap.append(badge, title, text, status, row);
  shadow.append(wrap);

  return {
    host,
    setBadge(next: string) {
      badge.textContent = next;
    },
    setStatus(next: string) {
      status.textContent = next;
    },
    dispose() {
      host.remove();
    },
  };
}

export function isOverlayHost(el: Element): boolean {
  return el.hasAttribute(HOST_ATTRIBUTE);
}
