import { useMemo, useRef } from 'react';
import ChartViewControl, { type ChartView } from '@/components/ChartViewControl';
import CommitmentsPanel from '@/components/CommitmentsPanel';
import DashboardSelect from '@/components/DashboardSelect';
import MonthlyCashflowChart from '@/components/MonthlyCashflowChart';
import Panel from '@/components/Panel';
import RunningTotalChart from '@/components/RunningTotalChart';
import ToggleGroup from '@/components/ToggleGroup';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  bucketBreakdown,
  formatDates,
  parseDateParts,
  spendingCategories,
  type DashboardTransaction,
} from '../dashboard-data.ts';
import { forecastTotals, type ForecastSource } from '../forecast.ts';
import { formatDay, type FormatMoney } from '../format.ts';
import {
  chosenRange,
  comparePeriods,
  comparisons,
  measures,
  type CompareWith,
  type Measure,
  type PeriodComparison,
  type PeriodPair,
} from '../period-comparison.ts';
import type { Subscription } from '../subscriptions.ts';
import { chartTicks, dateKey, isWholeMonths, periodBuckets, yearName, type Bucket, type DateRange } from '../period.ts';

const driverCount = 8;
const allSpending = '';

export default function Trends({
  transactions,
  source,
  series,
  period,
  compareWith,
  onCompareWithChange,
  today,
  yearStart,
  combined,
  incomeLabel,
  isCredit,
  measure,
  onMeasureChange,
  category,
  onCategoryChange,
  chartCategories,
  onChartCategoriesChange,
  chartView,
  onChartViewChange,
  onOpenMonth,
  onOpenDates,
  money,
  amountsHidden,
}: {
  transactions: DashboardTransaction[];
  /** What estimates of the dates after today are based on. */
  source: ForecastSource;
  /** Recurring payments, including those that have stopped. */
  series: Subscription<DashboardTransaction>[];
  /** A preset or chosen dates. */
  period: string;
  compareWith: CompareWith;
  onCompareWithChange: (compareWith: CompareWith) => void;
  today: Date;
  /** When the user's year starts, as MM-DD. */
  yearStart: string;
  combined: boolean;
  incomeLabel: string;
  /** Whether the view covers only Flex. */
  isCredit: boolean;
  measure: Measure;
  onMeasureChange: (measure: Measure) => void;
  /** Limits spending to one category. */
  category: string | null;
  onCategoryChange: (category: string | null) => void;
  /** Categories compared in the cash flow chart. */
  chartCategories: string[];
  onChartCategoriesChange: (categories: string[]) => void;
  chartView: ChartView;
  onChartViewChange: (view: ChartView) => void;
  onOpenMonth: (monthKey: string) => void;
  /** Shows the transactions between two dates. */
  onOpenDates: (dates: DateRange) => void;
  money: FormatMoney;
  amountsHidden: boolean;
}) {
  const categoryNames = useMemo(() => spendingCategories(transactions), [transactions]);
  const activeCategory = measure === 'spending' && category && categoryNames.includes(category) ? category : null;
  const range = useMemo(
    () => chosenRange(period, transactions, today, yearStart),
    [period, transactions, today, yearStart],
  );
  const comparison = useMemo(
    () => comparePeriods(transactions, range, compareWith, today, combined, measure, activeCategory),
    [transactions, range, compareWith, today, combined, measure, activeCategory],
  );
  const estimated = useMemo(
    () => forecastTotals(source, comparison.range, comparison.current, measure, activeCategory),
    [source, comparison, measure, activeCategory],
  );
  const measureLabels: Record<Measure, string> = {
    spending: 'Spending',
    income: incomeLabel,
    kept: isCredit ? 'Net paid off' : 'Kept',
  };

  const { soFar, baseline, buckets } = comparison;
  const byWeek = buckets[0]?.unit === 'week';
  const lineNames = nameLines(comparison, yearStart);

  function openBucket(key: string) {
    const bucket = buckets.find(option => option.key === key);
    if (bucket?.unit === 'week') onOpenDates(bucket);
    else onOpenMonth(key);
  }

  return (
    <div className="@container space-y-4">
      <Panel
        title={activeCategory ?? measureLabels[measure]}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {measure === 'spending' && (
              <DashboardSelect
                aria-label="Category"
                size="sm"
                items={[
                  { value: allSpending, label: 'All spending' },
                  ...categoryNames.map(name => ({ value: name, label: name })),
                ]}
                value={activeCategory ?? allSpending}
                onValueChange={value => onCategoryChange(value || null)}
                className="max-w-52 min-w-0"
              />
            )}
            <ToggleGroup
              label="Show"
              options={measures.map(option => ({ value: option, label: measureLabels[option] }))}
              value={measure}
              onChange={onMeasureChange}
            />
          </div>
        }
      >
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-80">
            <p className="font-heading text-2xl font-semibold tracking-tight">
              {soFar
                ? describeTotal(comparison, lineNames.previous, money)
                : estimated
                  ? `About ${money(estimated.at(-1)!)}`
                  : 'Nothing yet'}
            </p>
            <p className="mt-1 text-muted-foreground">{describeDates(comparison, compareWith, money)}</p>
            {!soFar && (
              <p className="mt-1 text-muted-foreground">
                {estimated
                  ? 'Estimated from expected pay, recurring payments and your usual month.'
                  : 'An estimate appears once there are three full months of history.'}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 text-muted-foreground">
            <span aria-hidden="true">Compare with</span>
            <DashboardSelect
              aria-label="Compare with"
              size="sm"
              items={comparisons.map(option => ({ ...option }))}
              value={compareWith}
              onValueChange={value => onCompareWithChange(value as CompareWith)}
              className="text-foreground"
            />
          </div>
        </div>
        <div className="mt-4">
          <RunningTotalChart
            label={`Running total by day, ${lineNames.current}${baseline ? ` against ${lineNames.previous}` : ''}`}
            current={comparison.running.current}
            currentLabel={lineNames.current}
            previous={comparison.running.previous}
            previousLabel={lineNames.previous}
            estimated={estimated && { values: estimated }}
            length={comparison.days.length}
            ticks={chartTicks(comparison.days)}
            describeDay={index => formatDay(parseDateParts(comparison.days[index]), true)}
            money={money}
            amountsHidden={amountsHidden}
          />
        </div>
      </Panel>

      {soFar && (
        <div className="grid items-start gap-4 @4xl:grid-cols-2">
          <Panel title={baseline ? 'What changed' : 'What it is made of'} flush>
            <ComparisonTable
              heading={measure === 'spending' ? 'Category' : measure === 'income' ? 'From' : 'Part'}
              names={lineNames}
              compared={baseline !== null}
              rows={comparison.drivers.slice(0, driverCount).map(pair => ({
                key: pair.name,
                label: measure === 'kept' && pair.name === 'Income' ? incomeLabel : pair.name,
                pair,
              }))}
              selected={activeCategory}
              onSelect={
                measure === 'spending' ? name => onCategoryChange(name === activeCategory ? null : name) : undefined
              }
              money={money}
            />
            {(measure === 'spending' || comparison.drivers.length > driverCount) && (
              <p className="px-4 py-3 text-xs text-muted-foreground sm:px-5">
                {comparison.drivers.length > driverCount &&
                  `Showing the ${driverCount} largest ${baseline ? 'changes ' : ''}of ${comparison.drivers.length}. `}
                {measure === 'spending' && 'Choose a category to chart it. Refunds are taken off spending.'}
              </p>
            )}
          </Panel>
          <Panel title={byWeek ? 'Week by week' : 'Month by month'} flush>
            <ComparisonTable
              heading={byWeek ? 'Week' : 'Month'}
              names={lineNames}
              compared={baseline !== null}
              rows={buckets.map(bucket => ({
                key: bucket.key,
                label: describeBucket(bucket, buckets[0].from.slice(0, 4) !== buckets.at(-1)!.to.slice(0, 4)),
                pair: bucket,
              }))}
              onSelect={openBucket}
              money={money}
            />
          </Panel>
        </div>
      )}

      {soFar && (
        <CashFlowPanel
          transactions={transactions}
          range={range}
          today={today}
          combined={combined}
          categoryNames={categoryNames}
          incomeLabel={incomeLabel}
          chosen={chartCategories}
          onChosenChange={onChartCategoriesChange}
          chartView={chartView}
          onChartViewChange={onChartViewChange}
          onOpenMonth={onOpenMonth}
          onOpenDates={onOpenDates}
          amountsHidden={amountsHidden}
        />
      )}

      {soFar && !isCredit && (
        <CommitmentsPanel
          transactions={transactions}
          series={series}
          range={range}
          today={today}
          combined={combined}
          incomeLabel={incomeLabel}
          onOpenMonth={onOpenMonth}
          money={money}
          amountsHidden={amountsHidden}
        />
      )}
    </div>
  );
}

/** Names the lines and columns: by year for whole years, and otherwise by their dates. */
function nameLines({ range, baseline }: PeriodComparison, yearStart: string) {
  const name = (dates: DateRange) => {
    const year = yearName(dates, yearStart);
    if (year) return year;
    if (isWholeMonths(dates) && dates.from.slice(0, 7) === dates.to.slice(0, 7)) {
      return parseDateParts(dates.from).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
    }
    return formatDates(dates);
  };
  return { current: name(range), previous: baseline ? name(baseline) : '' };
}

/** Whether a period's name, such as 2025, 2025/26 or Nov 2026, fits a heading. */
const isShort = (name: string) => name.length <= 9;

function describeTotal({ current, previous, baseline }: PeriodComparison, previousName: string, money: FormatMoney) {
  if (!baseline || previous === null) return money(current);
  const change = current - previous;
  const before = isShort(previousName) ? `in ${previousName}` : 'before';
  if (Math.abs(change) < 0.005) return `Same as ${before}`;
  return `${money(Math.abs(change))} ${change > 0 ? 'more' : 'less'} than ${before}`;
}

function describeDates(comparison: PeriodComparison, compareWith: CompareWith, money: FormatMoney) {
  const { current, previous, range, soFar, baseline, limit } = comparison;
  const notes: string[] = [];
  if (!soFar) notes.push(`${formatDates(range)} is still to come.`);
  else if (!baseline?.soFar || previous === null) notes.push(`From ${formatDates(soFar)}.`);
  else {
    const sameDates = compareWith === 'last-year';
    notes.push(
      soFar.to < range.to
        ? `${money(current)} so far, compared to ${money(previous)} at the same point ${sameDates ? 'last year' : 'in the period before'}.`
        : `${money(current)}, compared to ${money(previous)} ${sameDates ? 'the year before' : 'in the period before'}.`,
    );
  }
  if (limit === 'longer-than-a-year') {
    notes.push('A period longer than a year overlaps the same dates last year, so there is nothing to compare.');
  } else if (limit === 'history') {
    notes.push(
      baseline
        ? 'It starts late because your earlier history does. To see the whole period, compare with nothing.'
        : 'Your history does not go back far enough to compare.',
    );
  }
  return notes.join(' ');
}

function describeBucket(bucket: Bucket, withYear: boolean) {
  if (bucket.unit === 'week') {
    return bucket.from === bucket.to
      ? formatDay(parseDateParts(bucket.from))
      : `${formatDay(parseDateParts(bucket.from))} to ${formatDay(parseDateParts(bucket.to))}`;
  }
  const name = parseDateParts(bucket.from).toLocaleDateString('en-GB', {
    month: 'long',
    year: withYear ? 'numeric' : undefined,
  });
  if (isWholeMonths(bucket)) return name;
  const last = Number(bucket.to.slice(8));
  return bucket.from.endsWith('-01') ? `${name}, to day ${last}` : `${name}, from day ${Number(bucket.from.slice(8))}`;
}

function ComparisonTable({
  heading,
  names,
  compared,
  rows,
  selected,
  onSelect,
  money,
}: {
  heading: string;
  names: { current: string; previous: string };
  /** Whether there is an earlier period to show. */
  compared: boolean;
  rows: { key: string; label: string; pair: PeriodPair }[];
  selected?: string | null;
  onSelect?: (key: string) => void;
  money: FormatMoney;
}) {
  return (
    <Table className="max-sm:text-[13px]">
      <TableHeader>
        <TableRow>
          <TableHead>{heading}</TableHead>
          <TableHead className="text-right">
            {compared ? (isShort(names.current) ? names.current : 'Chosen') : 'Amount'}
          </TableHead>
          {compared && (
            <TableHead className="text-right max-sm:hidden">
              {isShort(names.previous) ? names.previous : 'Before'}
            </TableHead>
          )}
          {compared && <TableHead className="text-right">Change</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 && (
          <TableRow>
            <TableCell colSpan={4} className="text-muted-foreground">
              Nothing in {compared ? 'either' : 'this'} period.
            </TableCell>
          </TableRow>
        )}
        {rows.map(({ key, label, pair }) => (
          // The button makes the row's action available to keyboards and screen readers.
          <TableRow
            key={key}
            data-state={selected === key ? 'selected' : undefined}
            className={onSelect && 'cursor-pointer'}
            onClick={onSelect && (() => onSelect(key))}
          >
            <TableCell className="w-full max-w-0 truncate">
              {onSelect ? (
                <button
                  type="button"
                  aria-pressed={selected === undefined ? undefined : selected === key}
                  className="max-w-full cursor-pointer truncate"
                >
                  {label}
                </button>
              ) : (
                label
              )}
            </TableCell>
            <TableCell className="text-right">{money(pair.current)}</TableCell>
            {pair.previous !== null && (
              <>
                <TableCell className="text-right text-muted-foreground max-sm:hidden">{money(pair.previous)}</TableCell>
                <TableCell className="text-right font-medium">{money(pair.current - pair.previous, true)}</TableCell>
              </>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The period by week or month, as cash flow or as spending in chosen categories. */
function CashFlowPanel({
  transactions,
  range,
  today,
  combined,
  categoryNames,
  incomeLabel,
  chosen,
  onChosenChange,
  chartView,
  onChartViewChange,
  onOpenMonth,
  onOpenDates,
  amountsHidden,
}: {
  transactions: DashboardTransaction[];
  range: DateRange;
  today: Date;
  combined: boolean;
  categoryNames: string[];
  incomeLabel: string;
  /** Categories to compare. */
  chosen: string[];
  onChosenChange: (categories: string[]) => void;
  chartView: ChartView;
  onChartViewChange: (view: ChartView) => void;
  onOpenMonth: (monthKey: string) => void;
  onOpenDates: (dates: DateRange) => void;
  amountsHidden: boolean;
}) {
  const categoryTrigger = useRef<HTMLButtonElement>(null);
  const buckets = useMemo(() => {
    const now = dateKey(today);
    return periodBuckets(range)
      .filter(({ from }) => from <= now)
      .map(bucket => (bucket.to > now ? { ...bucket, to: now } : bucket));
  }, [range, today]);
  const data = useMemo(() => bucketBreakdown(transactions, buckets, combined), [transactions, buckets, combined]);
  const byWeek = buckets[0]?.unit === 'week';
  const categories = categoryNames.filter(name => chosen.includes(name));

  return (
    <Panel
      title={categories.length ? 'Net spending by category' : `Cash flow by ${byWeek ? 'week' : 'month'}`}
      action={
        <div className="flex flex-wrap items-center gap-2">
          {categories.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onChosenChange([]);
                categoryTrigger.current?.focus();
              }}
            >
              Clear
            </Button>
          )}
          <DashboardSelect
            ref={categoryTrigger}
            multiple
            aria-label="Spending categories"
            size="sm"
            items={categoryNames.map(name => ({ value: name, label: name }))}
            value={categories}
            onValueChange={onChosenChange}
            disabled={categoryNames.length === 0}
            className="max-w-52 min-w-0"
            renderValue={() =>
              categories.length > 1 ? `${categories.length} categories` : (categories[0] ?? 'Compare categories')
            }
          />
          {categories.length === 0 && <ChartViewControl view={chartView} onViewChange={onChartViewChange} />}
        </div>
      }
    >
      <MonthlyCashflowChart
        monthlyData={data}
        view={chartView}
        incomeLabel={incomeLabel}
        categories={categories}
        amountsHidden={amountsHidden}
        onSelectMonth={key => (byWeek ? onOpenDates(buckets.find(bucket => bucket.key === key)!) : onOpenMonth(key))}
      />
    </Panel>
  );
}
