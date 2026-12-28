import { test as base, expect } from '@playwright/test';

export { expect };

/** The only outside addresses the README says the pages use. */
const FONTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);

/**
 * Every test also fails if the page logs an error, misses a file, or contacts anyone but
 * Google Fonts. Fonts get an empty answer, so tests don't depend on Google being up.
 */
export const test = base.extend({
  requests: [
    async ({ page, context, baseURL }, use) => {
      const requests = [];
      const problems = [];
      const home = new URL(baseURL).host;
      const note = (url) => {
        const { protocol, host, hostname } = new URL(url);
        if (protocol === 'data:' || protocol === 'blob:') return;
        if (host !== home && !FONTS.has(hostname)) problems.push(`Contacted ${host}`);
      };
      await context.route(
        ({ hostname }) => FONTS.has(hostname),
        (route) => route.fulfill({ contentType: 'text/css', body: '' }),
      );
      await context.route(
        ({ host, hostname, protocol }) =>
          protocol.startsWith('http') && host !== home && !FONTS.has(hostname),
        (route) => route.abort(),
      );
      context.on('request', (request) => {
        requests.push(request);
        note(request.url());
      });
      page.on('websocket', (socket) => note(socket.url()));
      page.on('response', (response) => {
        if (response.status() >= 400) problems.push(`HTTP ${response.status()} ${response.url()}`);
      });
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') problems.push(message.text());
      });
      await use(requests);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
