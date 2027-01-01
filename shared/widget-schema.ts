// The format of widgets that are written outside the dashboard. The MCP tools and the published JSON schema both come
// from here. The dashboard does not load it, because src/widget-import.ts gives reasons that are easier to act on.
import { z } from 'zod';
import { productName } from './brand.ts';
import {
  canNarrow,
  filterColumns,
  maxDescription,
  maxFilterOptions,
  maxFilters,
  maxName,
  maxSql,
  maxWidgetQueries,
  sqlWidgetForms,
  widgetForms,
  widgetMeasures,
  widgetPeriods,
  type SqlFilter,
} from './settings.ts';

const text = (description: string) => z.string().trim().min(1).max(200).describe(description);

const description = z.string().max(maxDescription).describe('Shown under the name').optional();
const plain = z.boolean().describe('Shows it straight on the page instead of in a card').optional();

/** A widget that is made from choices. */
export const simpleFields = {
  name: z.string().max(maxName).describe('Empty to name it after what it counts').optional(),
  description,
  measure: z.enum(widgetMeasures).describe('"kept" is income less spending, and "count" is the number of payments'),
  covers: z.enum(['only', 'except']).describe('Whether it counts only the categories, or all except them').optional(),
  categories: z.array(text('A category as shown')).max(200).optional(),
  merchants: z.array(text('A name as shown on transactions')).max(200).optional(),
  period: z.enum(widgetPeriods),
  show: z.enum(widgetForms.spending),
  compareWith: z.enum(['last-year', 'before']).describe('Only for a figure, and not for the period "all"').optional(),
  plain,
};

const filterFields = {
  name: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,39}$/)
    .describe('What queries call it, without the dollar sign. A period gives name_from and name_to'),
  label: z.string().min(1).max(maxName),
  hideLabel: z.boolean().describe('Shows only the control').optional(),
};

const filterKinds = [
  z.strictObject({
    ...filterFields,
    kind: z.literal('period'),
    value: z
      .union([z.enum(widgetPeriods), z.string().regex(/^\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/)])
      .describe('The period it starts with, or two dates such as 2026-01-01..2026-01-31'),
  }),
  z.strictObject({
    ...filterFields,
    kind: z.literal('column'),
    column: z.enum(filterColumns),
    value: z.string().nullable().describe('What it starts with. Null for every value').optional(),
  }),
  z.strictObject({
    ...filterFields,
    kind: z.literal('choice'),
    options: z.array(z.string()).min(1).max(maxFilterOptions),
    value: z.string().describe('The option it starts with'),
  }),
  z.strictObject({ ...filterFields, kind: z.literal('number'), value: z.number().describe('What it starts with') }),
  z.strictObject({ ...filterFields, kind: z.literal('text'), value: z.string().describe('What it starts with') }),
] as const satisfies z.ZodObject<{ kind: z.ZodLiteral<SqlFilter['kind']> }>[];

/** A widget that is made from queries. */
export const sqlFields = {
  name: z.string().min(1).max(maxName),
  description,
  queries: z
    .array(
      z.strictObject({
        name: z.string().max(maxName).optional(),
        sql: z
          .string()
          .min(1)
          .max(maxSql)
          .describe('One SELECT for DuckDB. $name reads a filter, and $today is today’s date'),
        line: z.boolean().describe('Draws it as a line in a chart instead of bars').optional(),
        view: z
          .string()
          .max(maxName)
          .describe('Queries in the same view are shown together. One without a view is in all of them')
          .optional(),
      }),
    )
    .min(1)
    .max(maxWidgetQueries),
  filters: z.array(z.discriminatedUnion('kind', filterKinds)).max(maxFilters).optional(),
  show: z.enum(sqlWidgetForms),
  summary: z
    .boolean()
    .describe('Shows the first query as figures above the others. Needs two queries, and not "figure"')
    .optional(),
  plain,
};

/** Lets a file say which schema it follows. */
const $schema = z.string().optional();

/** Each measure has its own ways to be shown. Some count everything. */
const simpleWidgets = widgetMeasures.map(measure =>
  z.strictObject({
    $schema,
    ...simpleFields,
    measure: z.literal(measure).describe(simpleFields.measure.description!),
    show: z.enum(widgetForms[measure]),
    ...(!canNarrow(measure) && {
      covers: z.literal('except').optional(),
      categories: simpleFields.categories.unwrap().max(0).optional(),
      merchants: simpleFields.merchants.unwrap().max(0).optional(),
    }),
  }),
);

/**
 * What is published for editors and other tools. It cannot tell whether a category exists or a query works, so the
 * dashboard still checks every widget.
 */
export const widgetJsonSchema = () => ({
  ...z.toJSONSchema(z.union([...simpleWidgets, z.strictObject({ $schema, ...sqlFields })]), {
    target: 'draft-7',
    io: 'input',
  }),
  title: `${productName} widget`,
  description: `A widget to paste into ${productName}, under Add widget. It is made from choices, or from SQL queries.`,
});
