import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const manifest = JSON.parse(readFileSync(join(root, 'src', 'manifest.json'), 'utf8')) as Record<string, unknown>;

const ALLOWED_PERMISSIONS = ['activeTab', 'storage', 'scripting', 'contextMenus'];

describe('manifest (MV3 constraints)', () => {
  it('is Manifest V3', () => {
    expect(manifest.manifest_version).toBe(3);
  });

  it('requests only the allowed permissions', () => {
    const permissions = manifest.permissions as string[];
    expect([...permissions].sort()).toEqual([...ALLOWED_PERMISSIONS].sort());
    expect(manifest).not.toHaveProperty('optional_permissions');
  });

  it('has no host permissions, content scripts or web accessible resources', () => {
    expect(manifest).not.toHaveProperty('host_permissions');
    expect(manifest).not.toHaveProperty('optional_host_permissions');
    expect(manifest).not.toHaveProperty('content_scripts');
    expect(manifest).not.toHaveProperty('web_accessible_resources');
    expect(manifest).not.toHaveProperty('externally_connectable');
    expect(manifest).not.toHaveProperty('update_url');
  });

  it('declares keyboard shortcuts for fill and new-seed fill', () => {
    const commands = manifest.commands as Record<string, { suggested_key?: { default?: string }; description?: string }>;
    expect(Object.keys(commands).sort()).toEqual(['fill-form', 'fill-new-seed']);
    expect(commands['fill-form']?.suggested_key?.default).toBe('Alt+Shift+F');
    expect(commands['fill-new-seed']?.suggested_key?.default).toBe('Alt+Shift+G');
    for (const command of Object.values(commands)) expect((command.description ?? '').length).toBeGreaterThan(0);
  });

  it('declares popup, service worker and icons that exist in sources', () => {
    const action = manifest.action as { default_popup: string; default_icon: Record<string, string> };
    expect(existsSync(join(root, 'src', 'popup', action.default_popup))).toBe(true);

    const background = manifest.background as { service_worker: string; type: string };
    expect(background.type).toBe('module');
    expect(background.service_worker).toBe('background.js');

    const icons = manifest.icons as Record<string, string>;
    for (const path of Object.values(icons)) {
      expect(existsSync(join(root, 'public', path))).toBe(true);
    }
  });
});
