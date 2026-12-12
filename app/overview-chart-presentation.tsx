import type {ReactNode} from 'react';

const displayAxisAmount = new Intl.NumberFormat('en-MY', {notation: 'compact', maximumFractionDigits: 1});

export function chartUpperBound(values: readonly number[], unitsPerRinggit = 1) {
  const largestRinggit = Math.max(0, ...values) / unitsPerRinggit;
  if (largestRinggit === 0) return unitsPerRinggit;
  const step = 10 ** Math.floor(Math.log10(largestRinggit));
  const increments = [1, 2, 2.5, 5, 10];
  const upper = increments.find(increment => largestRinggit <= increment * step) ?? 10;
  return upper * step * unitsPerRinggit;
}

export function OverviewChartPresentation({maxRinggit, children}: {maxRinggit: number; children: ReactNode}) {
  return <div className="overview-chart-presentation">
    <div className="overview-chart-scale" aria-hidden="true">
      {[1, .5, 0].map(position => <span key={position}>RM {displayAxisAmount.format(maxRinggit * position)}</span>)}
    </div>
    {children}
  </div>;
}
