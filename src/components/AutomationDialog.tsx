import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Activity, Plus, Trash2, X } from 'lucide-react';
import type { StudioEngine } from '../audio/engine';
import { getEffectDefinition } from '../lib/effects';
import { clamp, roundTo } from '../lib/presets';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import type { AutomationLane, AutomationPoint, Track } from '../types';

type TargetInfo = {
  target: string;
  label: string;
  min: number;
  max: number;
  step: number;
  fallback: number;
  format: (value: number) => string;
};

type AutomationDialogProps = {
  track: Track | null;
  duration: number;
  engine: StudioEngine;
  disabled?: boolean;
  onClose: () => void;
  onUpdateAutomation: (trackId: string, automation: AutomationLane[]) => void;
};

const SELECT_CLASS =
  'h-7 min-w-0 rounded-md border border-border bg-surface-strong px-2 text-[10.5px] text-foreground outline-none focus-visible:border-orange-bright';

const pctFormat = (value: number) => `${Math.round(value * 100)}%`;
const panFormat = (value: number) => {
  const amount = Math.round(Math.abs(value) * 100);
  if (amount === 0) return 'Center';
  return `${amount}% ${value < 0 ? 'L' : 'R'}`;
};

/** Draw and edit one automation lane as a small graph. */
function LaneGraph({
  lane,
  info,
  maxTime,
  disabled,
  onChange,
}: {
  lane: AutomationLane;
  info: TargetInfo;
  maxTime: number;
  disabled: boolean;
  onChange: (points: AutomationPoint[]) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{ index: number } | null>(null);
  const span = Math.max(0.0001, info.max - info.min);
  const W = 320;
  const H = 90;

  const toX = (time: number) => (clamp(time, 0, maxTime) / maxTime) * W;
  const toY = (value: number) => H - ((clamp(value, info.min, info.max) - info.min) / span) * H;
  const valueAt = (time: number): number => {
    const points = lane.points;
    if (points.length === 0) return info.fallback;
    if (time <= points[0].time) return points[0].value;
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      if (time <= b.time) {
        if (b.time <= a.time) return b.value;
        return a.value + ((b.value - a.value) * (time - a.time)) / (b.time - a.time);
      }
    }
    return points[points.length - 1].value;
  };

  const eventToPoint = (event: ReactPointerEvent<SVGSVGElement>): { time: number; value: number } => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const y = clamp((event.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    const time = roundTo(x * maxTime, 2);
    const value = roundTo(clamp(info.max - y * span, info.min, info.max), info.step < 0.01 ? 4 : 2);
    return { time, value };
  };

  const nearestPoint = (event: ReactPointerEvent<SVGSVGElement>): number => {
    const rect = event.currentTarget.getBoundingClientRect();
    let index = -1;
    let best = 14;
    lane.points.forEach((point, i) => {
      const px = (clamp(point.time, 0, maxTime) / maxTime) * rect.width;
      const py = ((info.max - clamp(point.value, info.min, info.max)) / span) * rect.height;
      const distance = Math.hypot(event.clientX - rect.left - px, event.clientY - rect.top - py);
      if (distance < best) {
        best = distance;
        index = i;
      }
    });
    return index;
  };

  const handlePointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (disabled) return;
    event.preventDefault();
    const nearest = nearestPoint(event);
    let next = lane.points.map((point) => ({ ...point }));
    let index = nearest;
    if (index < 0) {
      const point = eventToPoint(event);
      next.push(point);
      next.sort((a, b) => a.time - b.time);
      index = next.findIndex((item) => item === point);
    }
    dragRef.current = { index };
    event.currentTarget.setPointerCapture(event.pointerId);
    onChange(next);
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (disabled || !dragRef.current) return;
    const { index } = dragRef.current;
    const next = lane.points.map((point) => ({ ...point }));
    const target = next[index];
    if (!target) return;
    const raw = eventToPoint(event);
    const prev = next[index - 1];
    const after = next[index + 1];
    const minTime = prev ? prev.time + 0.01 : 0;
    const maxAllowed = after ? after.time - 0.01 : maxTime;
    target.time = roundTo(clamp(raw.time, minTime, Math.max(minTime, maxAllowed)), 2);
    target.value = raw.value;
    onChange(next);
  };

  const handlePointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleDoubleClick = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (disabled || lane.points.length <= 1) return;
    const nearest = nearestPoint(event);
    if (nearest < 0) return;
    onChange(lane.points.filter((_, index) => index !== nearest));
  };

  const pathPoints: { time: number; value: number }[] = [];
  if (lane.points.length > 0) {
    pathPoints.push({ time: 0, value: valueAt(0) });
    for (const point of lane.points) pathPoints.push(point);
    pathPoints.push({ time: maxTime, value: valueAt(maxTime) });
  }
  const path = pathPoints
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${toX(point.time).toFixed(2)} ${toY(point.value).toFixed(2)}`)
    .join(' ');

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className="h-[90px] w-full touch-none rounded-md border border-border bg-surface-strong"
      role="img"
      aria-label={`${info.label} automation graph`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={handleDoubleClick}
    >
      {[0.25, 0.5, 0.75].map((line) => (
        <line
          key={line}
          x1={0}
          x2={W}
          y1={H * line}
          y2={H * line}
          stroke="currentColor"
          strokeOpacity={0.12}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <line
        x1={0}
        x2={W}
        y1={toY(valueAt(0))}
        y2={toY(valueAt(0))}
        stroke="#8fd0b2"
        strokeOpacity={0.15}
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      {path ? (
        <path
          d={path}
          fill="none"
          stroke="#8fd0b2"
          strokeWidth={1.6}
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      {lane.points.map((point, index) => (
        <circle
          key={`${index}:${point.time}`}
          cx={toX(point.time)}
          cy={toY(point.value)}
          r={4}
          fill="#8fd0b2"
          stroke="#17181b"
          strokeWidth={1.2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

/** Automation editor for track volume, pan, and effect parameters. */
export function AutomationDialog({
  track,
  duration,
  engine,
  disabled = false,
  onClose,
  onUpdateAutomation,
}: AutomationDialogProps) {
  const [addTarget, setAddTarget] = useState('');
  if (!track) return null;
  const name = track.name.trim() || 'Unnamed track';
  const maxTime = Math.max(2, Math.ceil((duration + 1) * 10) / 10);

  const targets: TargetInfo[] = (() => {
    const list: TargetInfo[] = [
      {
        target: 'volume',
        label: 'Volume',
        min: 0,
        max: 1.5,
        step: 0.01,
        fallback: track.volume,
        format: pctFormat,
      },
      {
        target: 'pan',
        label: 'Pan',
        min: -1,
        max: 1,
        step: 0.01,
        fallback: track.pan,
        format: panFormat,
      },
    ];
    for (const instance of track.inserts ?? []) {
      if (instance.bypassed) continue;
      const def = getEffectDefinition(instance.pluginId, instance.processor);
      if (!def) continue;
      for (const spec of def.params) {
        if (spec.automatable === false) continue;
        list.push({
          target: `fx:${instance.id}:${spec.key}`,
          label: `${def.name} - ${spec.label}`,
          min: spec.min,
          max: spec.max,
          step: spec.step,
          fallback: instance.params?.[spec.key] ?? spec.defaultValue,
          format: spec.format,
        });
      }
    }
    return list;
  })();

  const infoByTarget = new Map(targets.map((info) => [info.target, info]));
  const lanes = (track.automation ?? []).filter(
    (lane) => infoByTarget.has(lane.target) && lane.points.length > 0,
  );
  const unusedTargets = targets.filter(
    (info) => !lanes.some((lane) => lane.target === info.target),
  );

  const commit = (next: AutomationLane[]) => {
    if (disabled) return;
    onUpdateAutomation(track.id, next);
  };

  const updateLane = (target: string, points: AutomationPoint[]) => {
    const base = lanes.filter((lane) => lane.target !== target).map((lane) => ({ ...lane }));
    const next = points.length > 0 ? [...base, { target, points }] : base;
    next.sort((a, b) => targets.findIndex((info) => info.target === a.target) - targets.findIndex((info) => info.target === b.target));
    commit(next);
  };

  const addLane = () => {
    if (!addTarget) return;
    const info = infoByTarget.get(addTarget);
    if (!info) return;
    const position = roundTo(clamp(engine.getPosition(), 0, maxTime), 2);
    updateLane(addTarget, [{ time: position, value: info.fallback }]);
    setAddTarget('');
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100svh-44px)] w-[min(460px,100%)] max-w-[calc(100%-2rem)] gap-0 overflow-y-auto rounded-[10px] border-border bg-surface p-0 text-foreground shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:max-w-[460px]"
      >
        <div className="relative flex flex-col gap-3 rounded-[10px] bg-surface p-3 text-foreground">
          <div data-modal-drag-handle className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-2 font-mono text-[9.5px] leading-none font-medium tracking-[0.14em] text-muted-foreground uppercase">
                <Activity size={11} strokeWidth={2} aria-hidden="true" />
                Track automation
              </span>
              <DialogTitle className="mt-1 truncate font-sans text-lg font-bold tracking-[-0.02em] text-foreground">
                {name}
              </DialogTitle>
            </div>
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 shrink-0 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Close automation"
              >
                <X size={16} aria-hidden="true" />
              </Button>
            </DialogClose>
          </div>
          <DialogDescription className="sr-only">
            Draw volume, pan, and effect parameter automation lanes for this track. Click a graph
            to add a point, drag a point to move it, and double-click a point to remove it.
          </DialogDescription>

          <div className="flex items-center gap-1.5">
            <select
              className={`${SELECT_CLASS} min-w-0 flex-1`}
              value={addTarget}
              onChange={(event) => setAddTarget(event.target.value)}
              disabled={disabled || unusedTargets.length === 0}
              aria-label="Add automation lane"
            >
              <option value="">
                {unusedTargets.length === 0 ? 'All targets have a lane' : 'Add automation lane...'}
              </option>
              {unusedTargets.map((info) => (
                <option key={info.target} value={info.target}>
                  {info.label}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-auto rounded-md border-border bg-surface-strong px-2 py-1.5 text-[10px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
              onClick={addLane}
              disabled={disabled || !addTarget}
            >
              <Plus size={12} strokeWidth={2} aria-hidden="true" />
              Add lane
            </Button>
          </div>

          {lanes.length === 0 ? (
            <div className="rounded-md border border-dashed border-border px-3 py-4 text-center text-[11.5px] text-muted-foreground">
              No automation yet. Add a lane, then click the graph to place points. Playback and
              export follow the drawn values.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {lanes.map((lane) => {
                const info = infoByTarget.get(lane.target);
                if (!info) return null;
                const current = lane.points[0]?.value ?? info.fallback;
                return (
                  <div
                    key={lane.target}
                    className="flex flex-col gap-1.5 rounded-md border border-border bg-surface-strong p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[11.5px] font-semibold text-foreground">
                          {info.label}
                        </div>
                        <div className="font-mono text-[8.5px] text-muted-foreground">
                          {lane.points.length} {lane.points.length === 1 ? 'point' : 'points'} · {info.format(info.min)} to {info.format(info.max)} · start {info.format(current)}
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-7 rounded-md border-border bg-transparent text-muted-foreground hover:bg-accent hover:text-[#ff9c76]"
                        onClick={() => updateLane(lane.target, [])}
                        disabled={disabled}
                        aria-label={`Remove ${info.label} automation`}
                        title="Remove lane"
                      >
                        <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
                      </Button>
                    </div>
                    <LaneGraph
                      lane={lane}
                      info={info}
                      maxTime={maxTime}
                      disabled={disabled}
                      onChange={(points) => updateLane(lane.target, points)}
                    />
                    <div className="flex justify-between font-mono text-[8px] text-muted-foreground">
                      <span>0:00</span>
                      <span>{info.format(info.min)} to {info.format(info.max)}</span>
                      <span>
                        {Math.floor(maxTime / 60)}:{String(Math.round(maxTime % 60)).padStart(2, '0')}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <span className="text-[10px] leading-snug text-muted-foreground">
            Click a graph to add a point. Drag a point to move it. Double-click a point to remove
            it. Effects added after a lane is drawn keep their lane when the effect id stays the
            same. Automation follows playback, looping, export, and auto master.
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
