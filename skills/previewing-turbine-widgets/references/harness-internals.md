# Harness internals

Contents: two load paths; importmap prefixes; two copies of Lit; widget discovery and cache;
calling a tenant API from the preview.

## Two load paths

- Repo widgets (`widgets/*.js`) are served by Vite, so bare specifiers resolve through Vite's
  aliases.
- Pasted or uploaded source is blob-imported with `/* @vite-ignore */`. Vite never sees it, so the
  browser resolves imports through the importmap in `index.html`.

The same file can load from the repo folder and fail when pasted. "It won't load" is a property of
how it was loaded. Reproduce by blob-importing one `import` line at a time and reading the error.

## Importmap keys

Importmap keys match exactly unless they end in `/`, so every subpath import needs a prefix key.

- Without one, `lit-html@2/directive.js` fails with "Failed to resolve module specifier … Relative
  references must start with …". That is a resolution error, not a 404; the network tab shows nothing.
- The harness maps `@swimlane/swimlane-element@2/` to the package root, so
  `@swimlane/swimlane-element@2/lib/templates.js` resolves to `lib/templates.js`.
- The package entry is `lib/index.js`. A path that does not exist gets the dev server's HTML fallback
  with `200 text/html`. Check the content type, not only the status.
- A hosted widget's own imports bypass Vite too. If it imports a subpath the importmap lacks, add a
  prefix key rather than changing an import that works in the tenant.

## Two copies of Lit

The importmap serves raw `/node_modules/lit*`, while Vite gives its own modules an optimized copy,
so the console warns about multiple Lit versions.

- Harmless for `html`, `css` and `svg`.
- A directive built from one copy and used in a template from the other breaks. If a pasted widget's
  directive misbehaves but works from the repo folder, load it from the repo folder.

## Discovery and cache

- `src/main.js` finds repo widgets with `import.meta.glob` over `widgets/*.js`.
- `src/widget-cache.js` stores uploads in IndexedDB ("My widgets"), per browser.
- `VITE_LIT_PREVIEW_DEFAULT_WIDGET` mounts one widget at start; `VITE_LIT_PREVIEW_EXCLUDE` hides files.

## Calling a tenant API from the preview

Browsers block calls from `localhost` to a tenant, so the dev server has a same-origin proxy at
`/__swimlane_lit_proxy/{host}/…`. `previewApiUrl()` and `tenantFetch()` in
`widgets/_shared/tenant_auth.js` rewrite tenant URLs to it.

- Set `VITE_SWIMLANE_LIT_PROXY_TARGET` and `SWIMLANE_ACCESS_TOKEN` in `.env`, then restart the server.
- The proxy adds `Private-Token` server-side, only for the target host. It drops `Authorization` and
  `Private-Token` headers from the page, and refuses cross-site requests.
- `mergeConnectionIntoContextData` sets `contextData.token` to `'<<deprecated>>'`, as Turbine does,
  so a widget that still sends it fails in preview too.
- A self-hosted relay can replace the proxy (`VITE_GENERIC_API_RELAY_ORIGIN` with
  `VITE_SWIMLANE_LIT_USE_PROXY=0`). It must add the PAT itself, server-side.
- See `tools/swimlane-lit-preview/.env.example` for every key.
