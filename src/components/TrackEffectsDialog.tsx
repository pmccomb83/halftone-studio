import { Plus, Power, SlidersHorizontal, X } from 'lucide-react';
import { Knob } from './Knob';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  BUILTIN_EFFECTS,
  createEffectInstance,
  getEffectDefinition,
  type EffectDefinition,
} from '../lib/effects';
import { cn } from '@/lib/utils';
import type { PluginInstance, Track } from '../types';

type TrackEffectsDialogProps = {
  track: Track | null;
  disabled?: boolean;
  onClose: () => void;
  onUpdateInserts: (trackId: string, inserts: PluginInstance[]) => void;
};

const CARD_CLASS = 'flex flex-col gap-2 rounded-md border border-border bg-surface-strong p-2.5';
const ICON_BUTTON_CLASS =
  'size-7 rounded-md border-border bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground';

/** Chain editor for the built-in insert effects on one track. */
export function TrackEffectsDialog({
  track,
  disabled = false,
  onClose,
  onUpdateInserts,
}: TrackEffectsDialogProps) {
  if (!track) return null;
  const inserts = track.inserts ?? [];
  const name = track.name.trim() || 'Unnamed track';

  const commit = (next: PluginInstance[]) => {
    if (disabled) return;
    onUpdateInserts(track.id, next);
  };

  const addEffect = (def: EffectDefinition) => {
    commit([...inserts, createEffectInstance(def)]);
  };

  const removeEffect = (instanceId: string) => {
    commit(inserts.filter((item) => item.id !== instanceId));
  };

  const toggleBypass = (instanceId: string) => {
    commit(
      inserts.map((item) =>
        item.id === instanceId ? { ...item, bypassed: !item.bypassed } : item,
      ),
    );
  };

  const setParam = (instanceId: string, key: string, value: number) => {
    commit(
      inserts.map((item) =>
        item.id === instanceId ? { ...item, params: { ...item.params, [key]: value } } : item,
      ),
    );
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
        className="max-h-[calc(100svh-44px)] w-[min(440px,100%)] max-w-[calc(100%-2rem)] gap-0 overflow-y-auto rounded-[10px] border-border bg-surface p-0 text-foreground shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:max-w-[440px]"
      >
        <div className="relative flex flex-col gap-3 rounded-[10px] bg-surface p-3 text-foreground">
          <div data-modal-drag-handle className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-2 font-mono text-[9.5px] leading-none font-medium tracking-[0.14em] text-muted-foreground uppercase">
                <SlidersHorizontal size={11} strokeWidth={2} aria-hidden="true" />
                Track effects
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
                aria-label="Close track effects"
              >
                <X size={16} aria-hidden="true" />
              </Button>
            </DialogClose>
          </div>
          <DialogDescription className="sr-only">
            Add, bypass, remove, and adjust built-in effects on this track. Effects run in chain
            order from top to bottom. On the armed track, the chain also processes live input
            while monitoring.
          </DialogDescription>

          <div className="flex flex-col gap-1.5" aria-label={`Effect chain for ${name}`}>
            <span className="font-mono text-[8px] font-medium tracking-[0.13em] text-muted-foreground uppercase">
              Chain
            </span>
            {inserts.length === 0 ? (
              <div className="rounded-md border border-dashed border-border px-3 py-4 text-center text-[11.5px] text-muted-foreground">
                No effects on this track yet. Add one below.
              </div>
            ) : (
              inserts.map((instance, index) => {
                const def = getEffectDefinition(instance.pluginId, instance.processor);
                const effectName = def?.name ?? 'Unavailable effect';
                return (
                  <div className={CARD_CLASS} key={instance.id}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[9px] text-muted-foreground">
                            {String(index + 1).padStart(2, '0')}
                          </span>
                          <span
                            className={cn(
                              'truncate text-[12px] font-semibold text-foreground',
                              instance.bypassed && 'opacity-55',
                            )}
                          >
                            {effectName}
                          </span>
                          {instance.bypassed ? (
                            <span className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[8px] tracking-[0.08em] text-muted-foreground uppercase">
                              Bypassed
                            </span>
                          ) : null}
                        </div>
                        {def ? (
                          <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                            {def.description}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className={cn(
                            ICON_BUTTON_CLASS,
                            !instance.bypassed && 'text-[#8fd0b2]',
                          )}
                          onClick={() => toggleBypass(instance.id)}
                          disabled={disabled}
                          aria-pressed={!instance.bypassed}
                          aria-label={
                            instance.bypassed
                              ? `Enable ${effectName}`
                              : `Bypass ${effectName}`
                          }
                          title={instance.bypassed ? 'Enable effect' : 'Bypass effect'}
                        >
                          <Power size={13} strokeWidth={1.9} aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className={cn(ICON_BUTTON_CLASS, 'hover:text-[#ff9c76]')}
                          onClick={() => removeEffect(instance.id)}
                          disabled={disabled}
                          aria-label={`Remove ${effectName}`}
                          title="Remove effect"
                        >
                          <X size={14} strokeWidth={1.9} aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                    {def ? (
                      <div
                        className={cn(
                          'grid grid-cols-3 justify-items-center gap-x-1 gap-y-1.5 border-t border-border pt-2',
                          instance.bypassed && 'opacity-45',
                        )}
                      >
                        {def.params.map((spec) => (
                          <Knob
                            key={spec.key}
                            label={spec.label}
                            hint={spec.hint}
                            value={instance.params?.[spec.key] ?? spec.defaultValue}
                            min={spec.min}
                            max={spec.max}
                            step={spec.step}
                            defaultValue={spec.defaultValue}
                            formatValue={spec.format}
                            onChange={(value) => setParam(instance.id, spec.key, value)}
                            ariaLabel={`${effectName} ${spec.label} for ${name}`}
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="font-mono text-[8px] font-medium tracking-[0.13em] text-muted-foreground uppercase">
              Add effect
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {BUILTIN_EFFECTS.map((def) => (
                <Button
                  key={def.id}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-auto justify-start gap-1.5 rounded-md border-border bg-surface-strong px-2.5 py-2 text-left text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={() => addEffect(def)}
                  disabled={disabled}
                  title={def.description}
                  aria-label={`Add ${def.name} to ${name}`}
                >
                  <Plus size={13} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">{def.name}</span>
                </Button>
              ))}
            </div>
          </div>

          <span className="text-[10px] leading-snug text-muted-foreground">
            Effects run in chain order. Adding, bypassing, or removing an effect while the song plays or records switches the chain without stopping playback. Changes save with the song. On the armed track, the chain also processes live input while monitoring.
            Recorded takes stay dry and play back through the chain.
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
