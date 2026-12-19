// Popup entry point: mounts the controller when the popup document is ready.
import { createPopupController } from './controller';

function boot(): void {
  const root = document.getElementById('app');
  if (!root) return;
  const controller = createPopupController(root);
  void controller.refresh();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
