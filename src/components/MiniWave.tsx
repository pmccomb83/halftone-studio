import { mixPeakBuckets } from '../audio/peaks';

export function MiniWave({ peaks, color }: { peaks: number[]; color: string }) {
  const barCount = 46;
  const buckets = mixPeakBuckets(peaks, barCount);
  const width = 120;
  const height = 30;
  const center = height / 2;
  const step = width / barCount;
  const barWidth = Math.min(1.9, step * 0.62);

  return (
    <svg
      className="h-full w-full overflow-visible"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <line x1="0" y1={center} x2={width} y2={center} stroke="currentColor" strokeOpacity="0.14" strokeWidth="0.8" />
      {buckets.map((peak, index) => {
        const barHeight = Math.max(1.4, Math.pow(peak, 0.9) * (height - 4));
        const x = index * step + (step - barWidth) / 2;
        return (
          <rect
            key={index}
            x={x}
            y={center - barHeight / 2}
            width={barWidth}
            height={barHeight}
            rx={barWidth / 2}
            fill={color}
            opacity={0.9}
          />
        );
      })}
    </svg>
  );
}
