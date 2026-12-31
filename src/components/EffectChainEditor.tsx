import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Bookmark,
  ClipboardPaste,
  Copy,
  Plus,
  Power,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { StudioEngine } from '../audio/engine';
import {
  BUILTIN_CHAIN_PRESETS,
  cloneInserts,
  deleteUserPreset,
  instantiateChainEffects,
  loadUserPresets,
  readChainClipboard,
  saveUserPreset,
  writeChainClipboard,
  type ChainPreset,
} from '../lib/effectPresets';
import {
  BUILTIN_EFFECTS,
  createEffectInstance,
  getEffectDefinition,
  type EffectDefinition,
} from '../lib/effects';
import { clamp } from '../lib/presets';
import { cn } from '@/lib/utils';
import { Knob } from './Knob';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import type { PluginInstance } from '../types';

export type EffectChainEditorProps = {
  heading: string;
  name: string;
  description: string;
  footerNote: string;
  inserts: PluginInstance[];
  disabled?: boolean;
  onClose: () => void;
  onUpdateInserts: (next: PluginInstance[]) => void;
  engine: StudioEngine;
  /** Track id for meters, or null for the master bus. */
  trackId: string | null;
  onBounce?: () => void;
  bouncing?: boolean;
  canBounce?: boolean;
};

const CARD_CLASS = 'flex flex-col gap-2 rounded-md border border-border bg-surface-strong p-2.5';
const ICON_BUTTON_CLASS =
  'size-7 rounded-md border-border bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground';
const SMALL_BUTTON_CLASS =
  'h-auto rounded-md border-border bg-surface-strong px-2 py-1.5 text-[10px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40';
const SELECT_CLASS =
  'h-7 min-w-0 rounded-md border border-border bg-surface-strong px-2 text-[10.5px] text-foreground outline-none focus-visible:border-orange-bright';

function EffectMeter({
  engine,
  trackId,
  instanceId,
  bypassed,
}: {
  engine: StudioEngine;
  trackId: string | null;
  instanceId: string;
  bypassed: boolean;
}) {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const level = engine.getEffectLevel(trackId, instanceId);
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${clamp(level * 1.6, 0, 1)})`;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [engine, trackId, instanceId]);

  return (
    <div
      className="h-1 w-10 flex-none overflow-hidden rounded-full bg-muted"
      aria-hidden="true"
      title="Effect output level"
    >
      <div
        ref={barRef}
        className={cn(
          'h-full w-full origin-left bg-[#8fd0b2] transition-[background-color]',
          bypassed && 'bg-muted-foreground opacity-40',
        )}
        style={{ transform: 'scaleX(0)' }}
      />
    </div>
  );
}

/** Shared editor for the built-in effect chain on a track or the master bus. */
export function EffectChainEditor({
  heading,
  name,
  description,
  footerNote,
  inserts,
  disabled = false,
  onClose,
  onUpdateInserts,
  engine,
  trackId,
  onBounce,
  bouncing = false,
  canBounce = false,
}: EffectChainEditorProps) {
  const [active, setActive] = useState<'A' | 'B'>('A');
  const [otherSlot, setOtherSlot] = useState<PluginInstance[]>(() => cloneInserts(inserts, false));
  const [presets, setPresets] = useState<ChainPreset[]>(() => [
    ...BUILTIN_CHAIN_PRESETS,
    ...loadUserPresets(),
  ]);
  const [presetId, setPresetId] = useState('');
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [hasClipboard, setHasClipboard] = useState(() => readChainClipboard() !== null);

  const commit = (next: PluginInstance[]) => {
    if (disabled) return;
    onUpdateInserts(next);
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

  const moveEffect = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= inserts.length) return;
    const next = [...inserts];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    commit(next);
  };

  const switchSlot = () => {
    if (disabled) return;
    const previous = inserts;
    onUpdateInserts(otherSlot);
    setOtherSlot(previous);
    setActive(active === 'A' ? 'B' : 'A');
  };

  const copyToOtherSlot = () => {
    setOtherSlot(cloneInserts(inserts, false));
  };

  const selectedPreset = presets.find((preset) => preset.id === presetId) ?? null;

  const applyPreset = () => {
    if (!selectedPreset) return;
    commit(instantiateChainEffects(selectedPreset.effects, true));
  };

  const savePreset = () => {
    if (!saveName.trim()) return;
    const saved = saveUserPreset(saveName, inserts);
    setPresets([...BUILTIN_CHAIN_PRESETS, ...loadUserPresets()]);
    setPresetId(saved.id);
    setSaveOpen(false);
    setSaveName('');
  };

  const removePreset = () => {
    if (!selectedPreset || selectedPreset.builtin) return;
    deleteUserPreset(selectedPreset.id);
    setPresets([...BUILTIN_CHAIN_PRESETS, ...loadUserPresets()]);
    setPresetId('');
  };

  const copyChain = () => {
    writeChainClipboard(inserts);
    setHasClipboard(true);
  };

  const pasteChain = () => {
    const effects = readChainClipboard();
    if (!effects) return;
    commit(instantiateChainEffects(effects, true));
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
                <SlidersHorizontal size={11} strokeWidth={2} aria-hidden="true" />
                {heading}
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
                aria-label={`Close ${heading.toLowerCase()}`}
              >
                <X size={16} aria-hidden="true" />
              </Button>
            </DialogClose>
          </div>
          <DialogDescription className="sr-only">{description}</DialogDescription>

          <div className="flex flex-col gap-1.5 rounded-md border border-border bg-surface-strong p-2">
            <span className="font-mono text-[8px] font-medium tracking-[0.13em] text-muted-foreground uppercase">
              Presets
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                className={cn(SELECT_CLASS, 'min-w-0 flex-1')}
                value={presetId}
                onChange={(event) => setPresetId(event.target.value)}
                disabled={disabled || presets.length === 0}
                aria-label="Effect chain presets"
              >
                <option value="">Pick a chain preset...</option>
                {BUILTIN_CHAIN_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name}
                  </option>
                ))}
                {presets
                  .filter((preset) => !preset.builtin)
                  .map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
              </select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={SMALL_BUTTON_CLASS}
                onClick={applyPreset}
                disabled={disabled || !selectedPreset}
                title={selectedPreset?.description ?? 'Pick a preset first'}
              >
                Apply
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={SMALL_BUTTON_CLASS}
                onClick={() => setSaveOpen((open) => !open)}
                disabled={disabled || inserts.length === 0}
                title="Save this chain as a preset"
              >
                <Save size={12} strokeWidth={1.9} aria-hidden="true" />
                Save
              </Button>
              {selectedPreset && !selectedPreset.builtin ? (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className={cn(ICON_BUTTON_CLASS, 'hover:text-[#ff9c76]')}
                  onClick={removePreset}
                  disabled={disabled}
                  aria-label={`Delete preset ${selectedPreset.name}`}
                  title="Delete this saved preset"
                >
                  <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
                </Button>
              ) : null}
            </div>
            {saveOpen ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={saveName}
                  maxLength={40}
                  onChange={(event) => setSaveName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') savePreset();
                    if (event.key === 'Escape') setSaveOpen(false);
                  }}
                  placeholder="Preset name"
                  aria-label="New preset name"
                  className="h-7 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-[10.5px] text-foreground outline-none focus-visible:border-orange-bright"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={SMALL_BUTTON_CLASS}
                  onClick={savePreset}
                  disabled={!saveName.trim()}
                >
                  Save preset
                </Button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={SMALL_BUTTON_CLASS}
              onClick={copyChain}
              title="Copy this chain"
            >
              <Copy size={12} strokeWidth={1.9} aria-hidden="true" />
              Copy chain
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={SMALL_BUTTON_CLASS}
              onClick={pasteChain}
              disabled={disabled || !hasClipboard}
              title="Paste the copied chain"
            >
              <ClipboardPaste size={12} strokeWidth={1.9} aria-hidden="true" />
              Paste chain
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={cn(SMALL_BUTTON_CLASS, 'text-foreground')}
              onClick={switchSlot}
              disabled={disabled}
              title={`Switch to chain ${active === 'A' ? 'B' : 'A'}`}
              aria-label={`A/B compare. Active chain ${active}. Switch to ${active === 'A' ? 'B' : 'A'}`}
            >
              <ArrowLeftRight size={12} strokeWidth={1.9} aria-hidden="true" />
              Chain {active}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={SMALL_BUTTON_CLASS}
              onClick={copyToOtherSlot}
              disabled={disabled}
              title={`Copy chain ${active} to chain ${active === 'A' ? 'B' : 'A'}`}
            >
              Copy {active} to {active === 'A' ? 'B' : 'A'}
            </Button>
            {onBounce ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={SMALL_BUTTON_CLASS}
                onClick={onBounce}
                disabled={disabled || bouncing || !canBounce}
                title={
                  canBounce
                    ? 'Write this chain into the track audio and clear the effects'
                    : 'Add audio to this track first'
                }
              >
                <Bookmark size={12} strokeWidth={1.9} aria-hidden="true" />
                {bouncing ? 'Bouncing...' : 'Bounce to audio'}
              </Button>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5" aria-label={`Effect chain for ${name}`}>
            <span className="font-mono text-[8px] font-medium tracking-[0.13em] text-muted-foreground uppercase">
              Chain
            </span>
            {inserts.length === 0 ? (
              <div className="rounded-md border border-dashed border-border px-3 py-4 text-center text-[11.5px] text-muted-foreground">
                No effects yet. Add one below, or apply a preset.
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
                          <EffectMeter
                            engine={engine}
                            trackId={trackId}
                            instanceId={instance.id}
                            bypassed={instance.bypassed}
                          />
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
                          className={ICON_BUTTON_CLASS}
                          onClick={() => moveEffect(index, -1)}
                          disabled={disabled || index === 0}
                          aria-label={`Move ${effectName} up`}
                          title="Move up in the chain"
                        >
                          <ArrowUp size={13} strokeWidth={1.9} aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className={ICON_BUTTON_CLASS}
                          onClick={() => moveEffect(index, 1)}
                          disabled={disabled || index === inserts.length - 1}
                          aria-label={`Move ${effectName} down`}
                          title="Move down in the chain"
                        >
                          <ArrowDown size={13} strokeWidth={1.9} aria-hidden="true" />
                        </Button>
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
                            instance.bypassed ? `Enable ${effectName}` : `Bypass ${effectName}`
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
                          'grid grid-cols-3 items-end justify-items-center gap-x-1 gap-y-1.5 border-t border-border pt-2',
                          instance.bypassed && 'opacity-45',
                        )}
                      >
                        {def.params.map((spec) =>
                          spec.options ? (
                            <label
                              key={spec.key}
                              className="col-span-3 flex w-full items-center gap-2"
                            >
                              <span className="font-mono text-[8px] tracking-[0.1em] text-muted-foreground uppercase">
                                {spec.label}
                              </span>
                              <select
                                className={cn(SELECT_CLASS, 'min-w-0 flex-1')}
                                value={
                                  instance.params?.[spec.key] ?? spec.defaultValue
                                }
                                onChange={(event) =>
                                  setParam(instance.id, spec.key, Number(event.target.value))
                                }
                                disabled={disabled}
                                aria-label={`${effectName} ${spec.label} for ${name}`}
                              >
                                {spec.options.map((option) => (
                                  <option key={option.value} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : (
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
                          ),
                        )}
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

          <span className="text-[10px] leading-snug text-muted-foreground">{footerNote}</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
