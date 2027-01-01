import { z } from 'zod';
import {
  frequencies,
  isSettingsChange,
  sectionChanges,
  type BudgetRule,
  type Settings,
  type SettingsChange,
  type SettingsSection,
} from '../../shared/settings.ts';
import {
  budgetRange,
  keepCarried,
  spendingCategories,
  type Derived,
  transferPayees,
  updatePayeeRules,
  possiblePayers,
  dateKey,
  categoryLabel,
  customCategories,
  findRecurringRule,
  needsAmount,
  recurringKey,
} from './calculations.ts';
import { describeBudgets } from './read-tools.ts';
import type { AssistantStore } from './server.ts';
import { dateInput, findAccount, listNames, nameInput, readAll, Refusal, sameName } from './tool.ts';
import { sqlWidgetInput, widgetChanges, widgetInput } from './widget-tools.ts';

/**
 * The only settings an assistant can change. It must never be able to raise its own access, show an account that the
 * owner hides, or move the owner through the setup.
 */
const editable = [
  'budgets',
  'categoryNames',
  'recurring',
  'recurringCategories',
  'holds',
  'pay',
  'movedPayees',
  'widgets',
  'sqlWidgets',
  'pages',
] as const;
type Editable = (typeof editable)[number];

const isEditable = (section: SettingsSection): section is Editable => editable.some(name => name === section);

/** Checks changes like the ones the dashboard sends, then saves them. */
export function saveChanges(store: AssistantStore, changes: SettingsChange[]) {
  // Read again, because the owner may have changed it since the assistant was told about these tools.
  if (store.settings().assistant.access !== 'write') throw new Refusal('The owner lets assistants read only.');
  if (!changes.every(change => isSettingsChange(change) && isEditable(change.section))) {
    throw new Refusal('That change is not allowed.');
  }
  if (changes.length > 0 && !store.save(changes)) throw new Refusal('There is no room for more choices.');
}

function saveSection<Section extends Editable>(store: AssistantStore, section: Section, next: Settings[Section]) {
  saveChanges(store, sectionChanges(section, store.settings()[section], next));
}

const without = <Value>(choices: Record<string, Value>, key: string | undefined) =>
  Object.fromEntries(Object.entries(choices).filter(([other]) => other !== key));

/** The names as imported of categories given as they are shown. Two can share a name. */
function categoryKeys(names: string[], { visible }: Derived, settings: Settings) {
  const options = spendingCategories(visible, settings.categoryNames, Object.keys(settings.recurringCategories));
  return [
    ...new Set(
      names.flatMap(wanted => {
        const found = options.filter(({ name }) => sameName(name, wanted));
        if (found.length === 0) {
          throw new Refusal(
            `No category is called "${wanted}". Categories: ${listNames(options.map(({ name }) => name))}.`,
          );
        }
        return found.map(({ key }) => key);
      }),
    ),
  ];
}

const budgetsNow = (store: AssistantStore) => ({ saved: true, budgets: describeBudgets(readAll(store.snapshot())) });

function requireBudget(settings: Settings, id: string): BudgetRule {
  if (!Object.hasOwn(settings.budgets, id)) throw new Refusal('No budget has that ID. Use list_budgets to find it.');
  return settings.budgets[id];
}

/** Saves a widget and its place in one go. */
function saveWidget(store: AssistantStore, input: Parameters<typeof widgetChanges>[1]) {
  const { key, page, changes } = widgetChanges(store, input);
  saveChanges(store, changes);
  return {
    saved: true,
    id: key,
    ...(page !== null && { page }),
    ...('queries' in input && {
      note: 'Its queries were checked only for their filters, because they run in the browser. Ask the owner whether it shows what they expect.',
    }),
  };
}

interface EditTool<Input extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: Input;
  /** Whether it removes something the owner made. */
  destructive?: boolean;
  run: (store: AssistantStore, args: z.output<Input>) => unknown;
}

const tool = <Input extends z.ZodObject>(definition: EditTool<Input>) => definition;

const categories = z.array(nameInput('A category as shown')).max(200);

export const editTools = [
  tool({
    name: 'set_budget',
    title: 'Add or change a budget',
    description:
      'Adds a budget, or changes one when given its ID from list_budgets. When changing one, anything left out stays as it is.',
    input: z.object({
      id: z.string().max(500).describe('The budget to change. Leave out to add one').optional(),
      name: z.string().trim().max(60).describe('Empty to name it after its categories').optional(),
      amount: z.number().positive().max(10_000_000).describe('Pounds each month or year').optional(),
      covers: z
        .enum(['only', 'except'])
        .describe('Whether it covers only the categories listed, or everything except them')
        .optional(),
      categories: categories.optional(),
      accounts: z
        .array(nameInput('An account by its ID or name from get_overview'))
        .max(50)
        .describe('The accounts whose spending counts. Empty for every account, which is how a new budget starts')
        .optional(),
      period: z.enum(['month', 'year']).optional(),
      carry_over: z.boolean().describe('Whether money not spent is added to the next month or year').optional(),
    }),
    run: (store, args) => {
      const settings = store.settings();
      const old = args.id === undefined ? null : requireBudget(settings, args.id);
      if (!old && (args.amount === undefined || args.categories === undefined)) {
        throw new Refusal('A new budget needs an amount and its categories.');
      }
      const derived = readAll(store.snapshot());
      const covers = args.covers ?? old?.covers ?? 'only';
      const keys = args.categories ? categoryKeys(args.categories, derived, settings) : old!.categories;
      if (covers === 'only' && keys.length === 0) throw new Refusal('Choose at least one category.');
      const period = args.period ?? old?.period ?? 'month';
      const samePeriod = period === (old?.period ?? 'month');
      const { today, yearStart, rows, combined, accounts: inUse } = derived;
      const chosen = args.accounts && [...new Set(args.accounts.map(wanted => findAccount(inUse, wanted).id))];
      // Naming every account is the same as leaving it open, which also covers any added later.
      const accounts = chosen ? (chosen.length === inUse.length ? [] : chosen) : (old?.accounts ?? []);
      const rule: BudgetRule = {
        name: args.name ?? old?.name ?? '',
        amountPence: args.amount === undefined ? old!.amountPence : Math.round(args.amount * 100),
        covers,
        categories: keys,
        ...(accounts.length > 0 && { accounts }),
        ...(period === 'year' && { period }),
        ...(old?.leftOut && { leftOut: old.leftOut }),
        ...((args.carry_over ?? Boolean(old?.carry)) && {
          // Months and years do not carry into each other.
          carry: old?.carry && samePeriod ? old.carry : { from: budgetRange(period, today, yearStart).from, pence: 0 },
        }),
      };
      const next = { ...settings.budgets, [args.id ?? crypto.randomUUID()]: rule };
      const source = { rows, combined, today };
      saveSection(store, 'budgets', keepCarried(settings.budgets, next, settings.categoryNames, source, yearStart));
      return budgetsNow(store);
    },
  }),
  tool({
    name: 'delete_budget',
    title: 'Delete a budget',
    description: 'Deletes a budget. Transactions are not affected. Ask the owner first, because it cannot be undone.',
    destructive: true,
    input: z.object({ id: z.string().max(500).describe('From list_budgets') }),
    run: (store, { id }) => {
      const { budgets } = store.settings();
      requireBudget(store.settings(), id);
      saveSection(store, 'budgets', without(budgets, id));
      return budgetsNow(store);
    },
  }),
  tool({
    name: 'rename_category',
    title: 'Name a custom category',
    description:
      'Names a category that the owner made in Monzo, which does not share its name. Monzo’s own categories cannot be renamed.',
    input: z.object({
      category: nameInput('The ID of the custom category from get_settings, or the name it has now'),
      name: z.string().trim().max(100).describe('Empty to remove the name'),
    }),
    run: (store, args) => {
      const { categoryNames } = store.settings();
      const options = customCategories(readAll(store.snapshot()).visible);
      const found = options.filter(
        ({ key }) => key === args.category || sameName(categoryLabel(key, categoryNames), args.category),
      );
      if (found.length !== 1) {
        throw new Refusal(
          found.length > 1 ? 'Several categories have that name. Use the ID.' : 'No custom category is called that.',
        );
      }
      const [{ key }] = found;
      const others = without(categoryNames, key);
      saveSection(store, 'categoryNames', args.name ? { ...others, [key]: args.name } : others);
      return { saved: true, category: categoryLabel(key, store.settings().categoryNames) };
    },
  }),
  tool({
    name: 'set_recurring_payment',
    title: 'Choose whether a payment repeats',
    description:
      'Says how often payments to a payee repeat, that they do not repeat, or that the dashboard should work it out. It changes only the dashboard, not the payment.',
    input: z.object({
      payee: nameInput('The payee’s name as shown on a transaction'),
      frequency: z.enum([...frequencies, 'never', 'automatic']),
      amount: z.number().positive().describe('Only payments of exactly this many pounds').optional(),
    }),
    run: (store, args) => {
      const { recurring } = store.settings();
      const amountPence = args.amount === undefined ? null : -Math.round(args.amount * 100);
      const row = readAll(store.snapshot()).rows.find(
        ({ name, amountPence: pence }) =>
          pence < 0 && sameName(name, args.payee) && (amountPence === null || pence === amountPence),
      );
      if (!row) throw new Refusal('No payment to that payee was found.');
      if (amountPence === null && needsAmount(row)) {
        throw new Refusal('Payments without a name can only be told apart by amount, so give one.');
      }
      const previous = findRecurringRule(recurring, row)?.key;
      const others = without(recurring, previous);
      const key = recurringKey(row, amountPence !== null);
      saveSection(
        store,
        'recurring',
        args.frequency === 'automatic'
          ? others
          : { ...others, [key]: { name: row.name, frequency: args.frequency, amountPence } },
      );
      return { saved: true, payee: row.name, frequency: args.frequency };
    },
  }),
  tool({
    name: 'set_recurring_categories',
    title: 'Choose recurring categories',
    description:
      'Replaces the list of categories where payments that repeat count as recurring even when the amount changes. get_settings shows the list now.',
    input: z.object({ categories }),
    run: (store, args) => {
      const keys = categoryKeys(args.categories, readAll(store.snapshot()), store.settings());
      saveSection(store, 'recurringCategories', Object.fromEntries(keys.map(key => [key, true as const])));
      return { saved: true, categories: args.categories };
    },
  }),
  tool({
    name: 'mark_recurring_payment',
    title: 'Mark a payment as paused or cancelled',
    description:
      'Records in the dashboard that a recurring payment is paused, cancelled or active again, so estimates are right. It does not cancel anything: the owner must do that with the company or in Monzo.',
    input: z.object({
      id: z.string().max(500).describe('From list_recurring_payments'),
      status: z.enum(['paused', 'cancelled', 'active']),
      until: dateInput('When a paused payment starts again').optional(),
    }),
    run: (store, args) => {
      if (args.until && args.status !== 'paused') throw new Refusal('Only a paused payment has a date to start again.');
      const { series, today } = readAll(store.snapshot());
      if (args.until && args.until <= dateKey(today)) throw new Refusal('Choose a date after today.');
      const payment = series.find(({ key }) => key === args.id);
      if (!payment) throw new Refusal('No recurring payment has that ID. Use list_recurring_payments to find it.');
      const last = payment.items.at(-1)!.id;
      const others = without(store.settings().holds, last);
      saveSection(
        store,
        'holds',
        args.status === 'active'
          ? others
          : {
              ...others,
              [last]:
                args.status === 'cancelled'
                  ? { kind: 'cancelled' }
                  : { kind: 'paused', ...(args.until && { until: args.until }) },
            },
      );
      return { saved: true, payment: payment.name, status: args.status, note: 'Nothing changed with the company.' };
    },
  }),
  tool({
    name: 'set_pay_source',
    title: 'Choose who pays the owner',
    description: 'Adds, changes or removes a payer, such as an employer or a pension.',
    input: z.object({
      payer: nameInput('The payer’s name as shown on a transaction'),
      frequency: z.enum([...frequencies, 'automatic', 'never']).describe('"never" when it is not pay'),
      late_pay_counts_next_month: z
        .boolean()
        .describe('Whether monthly pay that arrives after the 15th is for the next month')
        .optional(),
    }),
    run: (store, args) => {
      const { rows, paySources } = readAll(store.snapshot());
      const payer = possiblePayers(rows).find(({ name }) => sameName(name, args.payer));
      if (!payer) throw new Refusal('No income from that payer was found.');
      const { pay } = store.settings();
      // Keeps a payer that was found automatically when another is added.
      const current = Object.fromEntries(paySources.map(({ key, rule }) => [key, rule]));
      const late = args.late_pay_counts_next_month ?? (current[payer.key] ?? pay[payer.key])?.countsTowards === 'next';
      saveSection(store, 'pay', {
        ...pay,
        ...current,
        [payer.key]: {
          name: payer.name,
          frequency: args.frequency === 'automatic' ? 'auto' : args.frequency,
          countsTowards: late ? 'next' : 'arrival',
        },
      });
      return { saved: true, payer: payer.name, frequency: args.frequency };
    },
  }),
  tool({
    name: 'set_moved_payee',
    title: 'Choose what counts as savings',
    description:
      'Says whether transfers to and from a payee are the owner’s own money being saved or moved, which counts as neither income nor spending.',
    input: z.object({ payee: nameInput('The payee’s name as shown on a transaction'), saved_or_moved: z.boolean() }),
    run: (store, args) => {
      const { rows, movedPayees } = readAll(store.snapshot());
      const payees = transferPayees(rows);
      const payee = payees.find(({ name }) => sameName(name, args.payee));
      if (!payee) throw new Refusal('No transfers with that payee were found.');
      const selected = [...movedPayees.filter(key => key !== payee.key), ...(args.saved_or_moved ? [payee.key] : [])];
      saveSection(store, 'movedPayees', updatePayeeRules(payees, store.settings().movedPayees, selected));
      return { saved: true, payee: payee.name, savedOrMoved: args.saved_or_moved };
    },
  }),
  tool({
    name: 'set_widget',
    title: 'Add or replace a widget',
    description:
      'Adds a widget that shows spending, income, money kept or the number of payments, or replaces one when given its ID. Read get_widget_guide first. Use set_sql_widget for what this cannot show.',
    input: widgetInput,
    run: saveWidget,
  }),
  tool({
    name: 'set_sql_widget',
    title: 'Add or replace a SQL widget',
    description:
      'Adds a widget that shows the results of SQL queries, or replaces one when given its ID. Read get_widget_guide first.',
    input: sqlWidgetInput,
    run: saveWidget,
  }),
];
