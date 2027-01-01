// Queries of a widget can be in views, which are shown one at a time.
import type { SqlWidgetRule } from '../../shared/settings.ts';
import type { QueryResult } from './queue.ts';

type Queries = Pick<SqlWidgetRule, 'queries' | 'summary'>;

/** The view that a query is in. Null for every view, where a summary always is. */
const viewOf = ({ queries, summary }: Queries, index: number) =>
  summary && index === 0 ? null : (queries[index].view ?? null);

/** The views to switch between, in the order of their queries. Empty when everything is shown together. */
export function widgetViews(rule: Queries): string[] {
  const views = new Set(rule.queries.flatMap((_query, index) => viewOf(rule, index) ?? []));
  return views.size > 1 ? [...views] : [];
}

/** The places of the queries to show. A view that is gone falls back to the first. */
export function shownQueries(rule: Queries, view: string | null): number[] {
  const views = widgetViews(rule);
  const shown = view !== null && views.includes(view) ? view : views[0];
  return rule.queries.flatMap((_query, index) => {
    const own = viewOf(rule, index);
    return shown === undefined || own === null || own === shown ? [index] : [];
  });
}

/**
 * Where the series of each query start among the widget's, which chooses their colours. Queries with the same name in
 * different views share them, so that a name keeps its colour.
 */
export function seriesPlaces(rule: Queries, results: Pick<QueryResult, 'columns'>[]): number[] {
  let next = 0;
  const places: number[] = [];
  results.forEach(({ columns }, index) => {
    const { name } = rule.queries[index];
    const view = viewOf(rule, index);
    const same = rule.queries.findIndex((query, other) => {
      const otherView = viewOf(rule, other);
      // One in every view, such as a summary, can be beside this one.
      return other < index && name !== '' && query.name === name && view && otherView && otherView !== view;
    });
    places.push(same === -1 ? next : places[same]);
    // A summary is not drawn.
    if (same === -1 && !(rule.summary && index === 0)) next += columns.slice(1).filter(({ numeric }) => numeric).length;
  });
  return places;
}
