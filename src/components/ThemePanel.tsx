import { Fragment, useId, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import DashboardSelect from '@/components/DashboardSelect';
import Panel from '@/components/Panel';
import { appearanceOptions } from '@/components/ThemeControl';
import ToggleGroup from '@/components/ToggleGroup';
import { Slider } from '@/components/ui/slider';
import type { ThemeSettings } from '../../shared/settings.ts';
import {
  type CustomLook,
  lookNames,
  type LookName,
  type LookOptions,
  lookVariants,
  maxStrength,
  themeNames,
  type ThemeColors,
} from '../../shared/theme.ts';
import { lookStyle, palettes } from '../look-style.ts';
import { colorfulness, defaultLook, defaultTheme, hexToOklch, looks, themes, themeVariables } from '../theme-colors.ts';
import { changeTheme, useTheme } from '../theme.ts';

const themeColors = Object.fromEntries(Object.entries(themes).map(([name, { colors }]) => [name, colors]));

/** Chooses the look and colours of every page, or builds a theme. */
export default function ThemePanel({
  onChange,
}: {
  /** Pass true to wait for more changes before saving. */
  onChange: (changes: ThemeSettings, wait?: boolean) => void;
}) {
  const state = useTheme();
  const { appearance, look } = state;
  return (
    <Panel
      title="Appearance"
      action={
        <ToggleGroup
          label="Light or dark"
          options={appearanceOptions}
          value={appearance}
          onChange={value => changeTheme({ appearance: value })}
        />
      }
    >
      <p className="mb-3.5 text-muted-foreground">
        Your look and its colours are used on every device. Light or dark is chosen on each one.
      </p>
      <h3 className="mb-2 font-medium">Look</h3>
      {/* biome-ignore lint/a11y/useSemanticElements: These toggle buttons are not form fields. */}
      <div role="group" aria-label="Look" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {lookNames.map(name => (
          <Choice key={name} aria-pressed={look === name} onClick={() => onChange({ look: name })}>
            <LookPreview look={name} options={state} />
            <span className="block">
              <span className="block">{looks[name].label}</span>
              <span className="block text-xs font-normal text-muted-foreground">{looks[name].description}</span>
            </span>
          </Choice>
        ))}
      </div>
      <LookOptionsPicker onChange={onChange} />
    </Panel>
  );
}

type PickerProps = ComponentProps<typeof ThemePanel>;

/** What the chosen look lets you change. */
function LookOptionsPicker({ onChange }: PickerProps) {
  const state = useTheme();
  switch (state.look) {
    case 'atoll':
      return <ColorsPicker onChange={onChange} />;
    case 'edge':
      return <VariantPicker look="edge" title="Palette" onChange={onChange} />;
    case 'graphite':
      return <VariantPicker look="graphite" title="Accent" onChange={onChange} />;
    case 'pebble':
      return <VariantPicker look="pebble" title="Flavour" onChange={onChange} />;
    case 'poster':
      return <VariantPicker look="poster" title="Inks" onChange={onChange} />;
    case 'glass':
      return <GlassPicker onChange={onChange} />;
  }
}

const sentenceCase = (name: string) => name[0].toUpperCase() + name.slice(1);

/** Sets of colours that a look was designed with, each shown as three of them. */
function VariantPicker({ look, title, onChange }: PickerProps & { look: Exclude<CustomLook, 'glass'>; title: string }) {
  const state = useTheme();
  return (
    <>
      <h3 className="mt-5 mb-2 font-medium">{title}</h3>
      {/* biome-ignore lint/a11y/useSemanticElements: These toggle buttons are not form fields. */}
      <div role="group" aria-label={title} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {lookVariants[look].map(variant => (
          <Choice key={variant} aria-pressed={state[look] === variant} onClick={() => onChange({ [look]: variant })}>
            <span
              aria-hidden="true"
              data-look={look}
              data-variant={variant}
              data-theme="own"
              style={lookStyle(look, { ...state, [look]: variant }).variables}
              className="flex h-10 overflow-hidden rounded-md border border-border"
            >
              <span className="flex-2 bg-(--swatch)" />
              <span className="flex-1 bg-primary" />
              <span className="flex-1 bg-cash-spending" />
            </span>
            <span className="block">{sentenceCase(variant)}</span>
          </Choice>
        ))}
      </div>
      {state[look] === 'custom' && <LookCustomPicker look={look} onChange={onChange} />}
    </>
  );
}

type Field = { key: string; label: string; note: string };

const incomeField: Field = { key: 'income', label: 'Money in', note: 'Income in charts and lists' };
const tintField: Field = { key: 'tint', label: 'Background tint', note: 'Backgrounds, borders and greys' };

const customFieldLabels: Record<LookName, Field[]> = {
  atoll: [{ key: 'accent', label: 'Accent', note: 'Buttons, links and the open page' }, tintField, incomeField],
  edge: [
    { key: 'mark', label: 'Highlight', note: 'The icon and the open page' },
    { key: 'action', label: 'Actions', note: 'Buttons, links and spending' },
    tintField,
    incomeField,
  ],
  graphite: [{ key: 'accent', label: 'Accent', note: 'Buttons, links and spending' }, tintField, incomeField],
  pebble: [
    { key: 'page', label: 'Page', note: 'The background, panels and text' },
    { key: 'button', label: 'Buttons', note: 'Buttons and the open page' },
    { key: 'detail', label: 'Details', note: 'Links and spending' },
    incomeField,
  ],
  glass: [
    { key: 'left', label: 'Top left light', note: 'Also tints text and borders' },
    { key: 'right', label: 'Top right light', note: 'Shines at the lower left too' },
    { key: 'low', label: 'Lower light', note: 'The bottom and right edge' },
    { key: 'button', label: 'Buttons', note: 'Buttons, links and spending' },
    incomeField,
  ],
  poster: [
    { key: 'main', label: 'Main ink', note: 'The sidebar, table headings and paper' },
    { key: 'second', label: 'Second ink', note: 'The open page and spending' },
    { key: 'bold', label: 'Bold ink', note: 'Buttons and links' },
    incomeField,
  ],
};

/** Your own colours for a look, in the places where it uses colour. */
function CustomPicker<Colors extends object>({
  look,
  colors,
  starts,
  onChange,
  tintStrength,
}: {
  look: LookName;
  colors: Colors;
  /** The look's own sets of colours, by name. */
  starts: Record<string, Colors>;
  /** Pass true to wait for more changes before saving. */
  onChange: (colors: Colors, wait?: boolean) => void;
  /** Goes after the background tint. */
  tintStrength?: ReactNode;
}) {
  const values = colors as Record<string, string>;
  return (
    <div className="mt-4 space-y-4 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-medium">Your colours</h3>
        <DashboardSelect
          aria-label="Start from a set of colours"
          size="sm"
          items={Object.keys(starts).map(name => ({ value: name, label: sentenceCase(name) }))}
          value={null}
          onValueChange={name => onChange(starts[name])}
          renderValue={() => 'Start from'}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {customFieldLabels[look].map(({ key, label, note }) => (
          <Fragment key={key}>
            <ColorField
              label={label}
              note={note}
              value={values[key]}
              onChange={value => onChange({ ...colors, [key]: value }, true)}
            />
            {key === 'tint' && tintStrength}
          </Fragment>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        A lighter or darker shade is used where your colour would be hard to read.
      </p>
    </div>
  );
}

/** Your own colours for any look but the first, whose colours are saved apart. */
function LookCustomPicker({ look, onChange }: PickerProps & { look: CustomLook }) {
  const key = `${look}Custom` as const;
  return (
    <CustomPicker
      look={look}
      colors={useTheme()[key]}
      starts={palettes[look]}
      onChange={(colors, wait) => onChange({ [key]: colors }, wait)}
    />
  );
}

function ColorField({
  label,
  note,
  value,
  onChange,
}: {
  label: string;
  note: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-3">
      <input
        id={id}
        type="color"
        value={value}
        aria-describedby={`${id}-note`}
        onChange={event => onChange(event.target.value)}
        className="h-10 w-14 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <span>
        <span className="block font-medium">{label}</span>
        <span id={`${id}-note`} className="block text-muted-foreground">
          {note}
        </span>
      </span>
    </label>
  );
}

const glassOptions = (['clear', 'frosted', 'milky'] as const).map(value => ({ value, label: sentenceCase(value) }));
const lightOptions = [
  { value: 'hue', label: 'One colour' },
  { value: 'custom', label: 'Custom' },
] as const;

/** Any hue suits the glass look, because only the hue changes. Custom sets each light. */
function GlassPicker({ onChange }: PickerProps) {
  const { glass, glassHue, glassLight } = useTheme();
  return (
    <>
      <div className="mt-5 flex flex-wrap gap-x-10 gap-y-5">
        <div>
          <h3 className="mb-2 font-medium">Glass</h3>
          <ToggleGroup
            label="Glass"
            options={glassOptions}
            value={glass}
            onChange={value => onChange({ glass: value })}
          />
        </div>
        <div>
          <h3 className="mb-2 font-medium">Light behind the glass</h3>
          <ToggleGroup
            label="Light behind the glass"
            options={[...lightOptions]}
            value={glassLight}
            onChange={value => onChange({ glassLight: value })}
          />
        </div>
      </div>
      {glassLight === 'custom' ? (
        <LookCustomPicker look="glass" onChange={onChange} />
      ) : (
        <Slider
          data-hue=""
          aria-label="Colour of the light"
          min={0}
          max={360}
          step={2}
          value={[glassHue]}
          getAriaValueText={(_text, hue) => `Hue ${hue} of 360`}
          onValueChange={value => onChange({ glassHue: [value].flat()[0] }, true)}
          className="mt-4 max-w-md py-2"
        />
      )}
    </>
  );
}

/** The first look's colours, ready made or built from your own. */
function ColorsPicker({ onChange }: PickerProps) {
  const { name: theme, custom } = useTheme();
  return (
    <>
      <h3 className="mt-5 mb-2 font-medium">Colours</h3>
      {/* biome-ignore lint/a11y/useSemanticElements: These toggle buttons are not form fields. */}
      <div role="group" aria-label="Colours" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {themeNames.map(name => (
          <Choice
            key={name}
            aria-pressed={theme === name}
            onClick={() => onChange(name === 'custom' ? { name, custom } : { name })}
          >
            <Preview name={name} variables={name === 'custom' ? themeVariables(custom) : undefined} />
            <span className="block">{name === 'custom' ? 'Custom' : themes[name].label}</span>
          </Choice>
        ))}
      </div>
      {theme === 'custom' && (
        <CustomPicker
          look="atoll"
          colors={custom}
          starts={themeColors}
          onChange={(colors, wait) => onChange({ custom: colors }, wait)}
          tintStrength={
            <TintStrength colors={custom} onChange={strength => onChange({ custom: { ...custom, strength } }, true)} />
          }
        />
      )}
    </>
  );
}

function Choice(props: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      data-slot="choice"
      className="space-y-2 rounded-lg border border-input p-2 text-left text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-foreground aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:ring-1 aria-pressed:ring-foreground"
      {...props}
    />
  );
}

/** A panel with a heading and a button, as a look draws them. */
function LookPreview({ look, options }: { look: LookName; options: LookOptions }) {
  const { variant, variables } = lookStyle(look, options);
  return (
    <span
      aria-hidden="true"
      data-look={look}
      data-variant={variant}
      data-theme={look === defaultLook ? defaultTheme : 'own'}
      style={variables}
      className="flex h-24 items-center justify-center overflow-hidden rounded-md border border-border bg-sidebar p-3 text-foreground"
    >
      <span className="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 shadow-sm">
        <span className="font-heading text-2xl font-semibold">Aa</span>
        <span className="flex h-7 items-center rounded-md bg-primary px-2.5 font-sans text-xs font-medium text-primary-foreground shadow-xs">
          £120
        </span>
      </span>
    </span>
  );
}

/** A small page in a theme's own colours. */
function Preview({ name, variables }: { name: string; variables?: CSSProperties }) {
  return (
    <span
      aria-hidden="true"
      data-theme={name}
      style={variables}
      className="flex h-16 gap-1.5 rounded-md border border-border bg-background p-1.5"
    >
      <span className="w-1/4 space-y-1 rounded-sm bg-sidebar-accent p-1">
        <span className="block h-1.5 bg-link" />
        <span className="block h-1.5 bg-muted-foreground/50" />
        <span className="block h-1.5 bg-muted-foreground/50" />
      </span>
      <span className="flex flex-1 items-end gap-1 rounded-sm border border-border bg-card p-1.5">
        <span className="h-3/4 w-2 bg-cash-income" />
        <span className="h-1/2 w-2 bg-cash-spending" />
        <span className="h-full w-2 bg-cash-income" />
        <span className="h-2/3 w-2 bg-cash-spending" />
        <span className="ml-auto h-3.5 w-7 rounded-sm bg-primary" />
      </span>
    </span>
  );
}

function TintStrength({ colors, onChange }: { colors: ThemeColors; onChange: (strength: number) => void }) {
  const id = useId();
  const isGrey = colorfulness(hexToOklch(colors.tint)) < 0.1;
  return (
    <div className="space-y-1.5">
      <span id={id} className="block font-medium">
        Tint strength
      </span>
      <Slider
        aria-labelledby={id}
        aria-describedby={isGrey ? `${id}-note` : undefined}
        disabled={isGrey}
        min={0}
        max={maxStrength}
        step={0.5}
        value={[colors.strength]}
        getAriaValueText={(_text, strength) => (strength === 0 ? 'No tint' : `${strength} of ${maxStrength}`)}
        onValueChange={value => onChange([value].flat()[0])}
        className="py-1"
      />
      {isGrey && (
        <span id={`${id}-note`} className="block text-muted-foreground">
          Black, white and greys add no tint
        </span>
      )}
    </div>
  );
}
