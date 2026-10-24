const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
};

/** Escape a value so it can be safely substituted into an HTML string. */
export const escapeHtml = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"'`]/g, (ch) => HTML_ESCAPES[ch]);
};

/**
 * Print an HTML document through a hidden, sandboxed iframe.
 * The iframe is sandboxed WITHOUT allow-scripts, so any markup that slipped
 * into the document (e.g. from a stored template) cannot execute JavaScript.
 * `allow-same-origin` is required so the parent can call `print()` on it and
 * `allow-modals` is required for the print dialog.
 */
export const printHtmlInSandbox = (html: string): void => {
  if (typeof document === 'undefined') return;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-same-origin allow-modals');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';

  const cleanup = () => {
    window.setTimeout(() => iframe.remove(), 1000);
  };

  iframe.onload = () => {
    const win = iframe.contentWindow;
    if (!win) {
      cleanup();
      return;
    }
    win.addEventListener('afterprint', cleanup, { once: true });
    win.focus();
    win.print();
    // Fallback for browsers that don't fire afterprint on the iframe window.
    window.setTimeout(() => iframe.isConnected && iframe.remove(), 60_000);
  };

  iframe.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${html}</body></html>`;
  document.body.appendChild(iframe);
};
