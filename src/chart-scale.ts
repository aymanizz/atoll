export interface Scale {
  min: number;
  max: number;
  /** Round values from min to max, always including zero. */
  ticks: number[];
}

/** The smallest round number that is at least the given size. */
function roundStep(size: number) {
  const magnitude = 10 ** Math.floor(Math.log10(size));
  return magnitude * [1, 2, 2.5, 5, 10].find(step => step >= size / magnitude)!;
}

export function roundScale([low, high]: [min: number, max: number]): Scale {
  const min = Math.min(0, low);
  const max = Math.max(0, high);
  const step = roundStep((max - min || 1) / 5);
  const below = Math.ceil(-min / step);
  const above = Math.ceil(max / step);
  return {
    min: -below * step,
    max: above * step,
    ticks: Array.from({ length: below + above + 1 }, (_, index) => (index - below) * step),
  };
}
