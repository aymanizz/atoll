import { useId, useState } from 'react';
import DashboardSelect from '@/components/DashboardSelect';
import ResultChart from '@/components/ResultChart';
import ToggleGroup from '@/components/ToggleGroup';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { QueryResult, ResultField } from './queue.ts';
import { columnTitle, mergeResults } from './results.ts';

const chartTypes = [
  { value: 'bar', label: 'Bar' },
  { value: 'line', label: 'Line' },
];
const resultViews = [
  { value: 'table', label: 'Table' },
  { value: 'chart', label: 'Chart' },
];

function formatValue(value: unknown, field: ResultField) {
  if (value == null) return 'NULL';
  if (field.temporal && typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) return field.dateOnly ? date.toISOString().slice(0, 10) : date.toISOString();
  }
  const text = String(value);
  return text.length > 2048 ? `${text.slice(0, 2048)}…` : text;
}

function ChosenChart({ result, numeric }: { result: QueryResult; numeric: number[] }) {
  const { columns, rows, truncated } = result;
  const id = useId();
  const [x, setX] = useState(0);
  const [y, setY] = useState(numeric.find(index => index !== 0) ?? numeric[0]);
  const [mode, setMode] = useState('bar');
  const chosen = {
    columns: [columns[x], columns[y]],
    rows: rows.map(row => [row[x], row[y]]),
    truncated,
  };
  return (
    <div className="space-y-3 p-4 sm:p-6">
      <div className="flex flex-wrap gap-x-5 gap-y-3">
        {(
          [
            ['X axis', x, setX, columns.map((_field, index) => index)],
            ['Y axis', y, setY, numeric],
          ] as const
        ).map(([label, value, set, indices]) => (
          <div key={label} className="flex min-w-0 items-center gap-2">
            <Label htmlFor={`${id}-${label}`}>{label}</Label>
            <DashboardSelect
              id={`${id}-${label}`}
              size="sm"
              className="max-w-48 min-w-0"
              items={indices.map(index => ({ value: String(index), label: columns[index].name }))}
              value={String(value)}
              onValueChange={next => set(Number(next))}
            />
          </div>
        ))}
        <div className="flex items-center gap-2">
          <Label htmlFor={`${id}-type`}>Chart</Label>
          <DashboardSelect id={`${id}-type`} size="sm" items={chartTypes} value={mode} onValueChange={setMode} />
        </div>
      </div>
      <ResultChart
        table={mergeResults([{ result: chosen, name: '', line: mode === 'line' }], false)}
        title={columnTitle(columns[y].name)}
        amountsHidden={false}
      />
    </div>
  );
}

export default function QueryResults({
  result,
  onSaveWidget,
}: {
  result: QueryResult;
  /** Left out when there is no room for more widgets. */
  onSaveWidget?: () => void;
}) {
  const [view, setView] = useState('table');
  const { rows, columns, truncated } = result;
  const numeric = columns.flatMap((field, index) => (field.numeric ? [index] : []));
  const canChart = rows.length > 0 && numeric.length > 0;
  return (
    <Card id="sql-results" tabIndex={-1} className="gap-0 py-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 sm:px-6">
        <div>
          <h2 className="text-base font-semibold">Query results</h2>
          <p role="status" className="text-xs text-muted-foreground">
            {truncated
              ? `Showing the first ${rows.length} rows`
              : `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canChart && <ToggleGroup label="Result view" options={resultViews} value={view} onChange={setView} />}
          {onSaveWidget && (
            <Button type="button" variant="outline" size="sm" onClick={onSaveWidget}>
              Save as widget
            </Button>
          )}
        </div>
      </div>
      {view === 'chart' && canChart ? (
        <ChosenChart result={result} numeric={numeric} />
      ) : (
        <Table aria-label="Query results" className="text-xs">
          <TableHeader>
            <TableRow>
              {columns.map((field, index) => (
                <TableHead key={index} scope="col">
                  {field.name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => (
              <TableRow key={index}>
                {row.map((value, column) => (
                  <TableCell
                    key={column}
                    className={`max-w-xs truncate ${columns[column].numeric ? 'text-right tabular-nums' : ''}`}
                  >
                    {formatValue(value, columns[column])}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {rows.length > 0 && !canChart && (
        <p className="p-4 text-xs text-muted-foreground">Return a numeric column to chart these results.</p>
      )}
    </Card>
  );
}
