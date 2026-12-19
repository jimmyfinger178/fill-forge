// Content script entry point. Injected on demand into the active tab (activeTab grant).
// Placeholder: the real engine is implemented in the next stage.
(() => {
  const marker = 'fillforge-content-ready';
  if (document.documentElement.dataset[marker] === '1') return;
  document.documentElement.dataset[marker] = '1';
})();
