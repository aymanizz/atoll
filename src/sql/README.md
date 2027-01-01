# SQL workspace and widgets

The dashboard passes its existing transaction snapshot to this lazy-loaded tab and to widgets made from queries. They share one DuckDB, in a dedicated browser worker that starts with the first query and closes after a minute without one. Queries run in turn (`queue.ts`). The worker can load its WebAssembly module from the same-origin SQL engine route, and DuckDB external access is disabled.

Every transaction is in the `all_transactions` table. Before each query, `transactions` becomes a view of the accounts it reads, and filters are set as DuckDB variables (`schema.ts`). `$name` in a query is read with `getvariable` (`filters.ts`), so a value is never part of the SQL.

Saved queries and SQL widgets are in the `queries` and `sqlWidgets` sections of the settings. What is picked in the filters of a widget or page is stored in localStorage under `atoll-sql-filters`. Results are held in memory.

To remove the feature:

1. Delete this directory, `shared/sql-policy.ts`, `test/saved-queries.test.ts`, `test/page-filters.test.ts` and the `test/sql*.test.ts` files.
2. Delete `SqlWidget.tsx`, `SqlWidgetForm.tsx`, `SqlPlaceholder.tsx` and `ResultChart.tsx` in `src/components`, and their uses in `WidgetPage.tsx`, `PageEditor.tsx` and `AddWidget.tsx`.
3. Remove the SQL tab, its lazy import, the SQL widgets and the page filters in `src/Dashboard.tsx`.
4. Remove the two sections, and the `sharedFilters` and `filterLabels` of a page, with their types and validators, in `shared/settings.ts`, and those two in `src/page-layout.ts`.
5. Remove the `sqlBundle` plugin in `vite.config.ts` and `demo/vite.config.ts`, and the SQL engine asset handler and worker policy override in `worker/http.ts`.
6. Remove the widgets made from SQL in `demo/food-page.ts`, their pictures in `site/screenshots.ts` and the features that use them in `site/page.tsx`.
7. Remove what is about SQL in `shared/widget-schema.ts`, `src/widget-guide.ts`, `src/widget-import.ts` and `worker/mcp/widget-tools.ts`, with its tools in `worker/mcp/edit-tools.ts`.
8. Uninstall `@duckdb/duckdb-wasm` and `apache-arrow`.
