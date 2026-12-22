import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { LoaderCircle, Plus, Power, Upload, X } from 'lucide-react';
import type { PluginDefinition, PluginInstance, Track } from '../types';

type FxRackProps = {
  tracks: Track[];
  target: string;
  masterInserts: PluginInstance[];
  plugins: PluginDefinition[];
  importing: boolean;
  disabled: boolean;
  onTargetChange: (target: string) => void;
  onAddInsert: (target: string, pluginId: string, processor: string) => void;
  onRemoveInsert: (target: string, instanceId: string) => void;
  onUpdateInsert: (
    target: string,
    instanceId: string,
    patch: { bypassed?: boolean; params?: Record<string, number> },
  ) => void;
  onDeletePlugin: (pluginId: string) => void;
  onImportClick: () => void;
};

function formatParamValue(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 100) return value.toFixed(0);
  if (abs >= 10) return value.toFixed(1);
  return (Math.round(value * 100) / 100).toString();
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function FxRack({
  tracks,
  target,
  masterInserts,
  plugins,
  importing,
  disabled,
  onTargetChange,
  onAddInsert,
  onRemoveInsert,
  onUpdateInsert,
  onDeletePlugin,
  onImportClick,
}: FxRackProps) {
  const options = useMemo(
    () =>
      plugins.flatMap((def) =>
        def.processors.map((processor) => ({
          value: `${def.id}::${processor}`,
          label: def.processors.length > 1 ? `${def.name} · ${processor}` : def.name,
        })),
      ),
    [plugins],
  );
  const [selected, setSelected] = useState('');

  useEffect(() => {
    if (selected && options.some((option) => option.value === selected)) return;
    setSelected(options[0]?.value ?? '');
  }, [options, selected]);

  const track = tracks.find((item) => item.id === target) ?? null;
  const effectiveTarget = track ? track.id : 'master';
  const chain = track ? (track.inserts ?? []) : masterInserts;
  const targetName =
    track ? track.name.trim() || 'Unnamed track' : 'the master bus';

  const addSelected = () => {
    if (!selected) return;
    const [pluginId, processor] = selected.split('::');
    if (!pluginId || !processor) return;
    onAddInsert(effectiveTarget, pluginId, processor);
  };

  return (
    <section className="fx-rack" aria-label="Insert effects">
      <header className="fx-head">
        <div className="fx-title">
          <span className="eyebrow">
            <span className="accent-dot" aria-hidden="true" />
            Insert effects
          </span>
          <span className="fx-note">
            Plug-ins run as Web Audio modules (AudioWorklet .js). Native VST/VST3 files cannot run in a browser.
          </span>
        </div>
        <div className="fx-controls">
          <label className="fx-field fx-target">
            <span>Chain</span>
            <select
              value={effectiveTarget}
              onChange={(event) => onTargetChange(event.target.value)}
              aria-label="Insert chain target"
            >
              <option value="master">
                Master bus{masterInserts.length > 0 ? ` (${masterInserts.length})` : ''}
              </option>
              {tracks.map((item, index) => {
                const count = item.inserts?.length ?? 0;
                return (
                  <option key={item.id} value={item.id}>
                    {String(index + 1).padStart(2, '0')} · {item.name.trim() || `Track ${index + 1}`}
                    {count > 0 ? ` (${count})` : ''}
                  </option>
                );
              })}
            </select>
          </label>
          <label className="fx-field fx-add">
            <span>Plug-in</span>
            <select
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
              disabled={options.length === 0 || disabled}
              aria-label="Choose plug-in to add"
            >
              {options.length === 0 ? (
                <option value="">No plug-ins imported yet</option>
              ) : (
                options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))
              )}
            </select>
          </label>
          <button
            type="button"
            className="fx-add-btn"
            onClick={addSelected}
            disabled={!selected || disabled}
            title="Add the chosen plug-in to this chain"
          >
            <Plus size={13} strokeWidth={2.1} aria-hidden="true" />
            Add
          </button>
          <button
            type="button"
            className="fx-import-btn"
            onClick={onImportClick}
            disabled={disabled || importing}
            title="Import a .js AudioWorklet plugin file"
          >
            {importing ? (
              <LoaderCircle size={13} className="spin" aria-hidden="true" />
            ) : (
              <Upload size={13} strokeWidth={2.1} aria-hidden="true" />
            )}
            <span>{importing ? 'Loading plug-in…' : 'Import plug-in (.js)'}</span>
          </button>
        </div>
      </header>

      {plugins.length > 0 ? (
        <div className="fx-installed" aria-label="Imported plug-ins">
          <span className="fx-installed-label">Imported</span>
          {plugins.map((def) => (
            <span className="fx-chip" key={def.id}>
              <span>{def.name}</span>
              <button
                type="button"
                onClick={() => onDeletePlugin(def.id)}
                disabled={disabled}
                aria-label={`Remove plug-in ${def.name}`}
                title="Remove plug-in from the library and from every chain"
              >
                <X size={11} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="fx-chain">
        {chain.length === 0 ? (
          <span className="fx-empty">
            {plugins.length === 0
              ? `No inserts on ${targetName}. Import a plug-in file, then add it here.`
              : `No inserts on ${targetName}. Choose a plug-in above and press Add.`}
          </span>
        ) : (
          chain.map((instance, index) => {
            const def = plugins.find((item) => item.id === instance.pluginId);
            const params = def?.params[instance.processor] ?? [];
            const displayName = def
              ? def.processors.length > 1
                ? `${def.name} · ${instance.processor}`
                : def.name
              : 'Missing plug-in';
            return (
              <div
                className={`fx-slot${instance.bypassed ? ' is-bypassed' : ''}`}
                key={instance.id}
              >
                <div className="fx-slot-head">
                  <span className="fx-slot-index">{String(index + 1).padStart(2, '0')}</span>
                  <button
                    type="button"
                    className={`fx-power${instance.bypassed ? '' : ' is-on'}`}
                    onClick={() =>
                      onUpdateInsert(effectiveTarget, instance.id, { bypassed: !instance.bypassed })
                    }
                    disabled={disabled}
                    aria-pressed={!instance.bypassed}
                    aria-label={`${instance.bypassed ? 'Enable' : 'Bypass'} ${displayName}`}
                    title={instance.bypassed ? 'Enable insert' : 'Bypass insert'}
                  >
                    <Power size={12} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                  <span className="fx-slot-name">{displayName}</span>
                  <button
                    type="button"
                    className="fx-remove"
                    onClick={() => onRemoveInsert(effectiveTarget, instance.id)}
                    disabled={disabled}
                    aria-label={`Remove ${displayName} from ${targetName}`}
                    title="Remove insert"
                  >
                    <X size={13} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                </div>
                {!def ? (
                  <span className="fx-no-params">
                    This plug-in is not in the library. Remove the slot or import it again.
                  </span>
                ) : params.length > 0 ? (
                  <div className="fx-params">
                    {params.map((param) => {
                      const value = instance.params?.[param.name] ?? param.defaultValue;
                      const span = Math.max(0.0001, param.maxValue - param.minValue);
                      const fill = `${clamp01((value - param.minValue) / span) * 100}%`;
                      return (
                        <label className="fx-param" key={param.name}>
                          <span>
                            {param.label}
                            <b>{formatParamValue(value)}</b>
                          </span>
                          <input
                            type="range"
                            min={param.minValue}
                            max={param.maxValue}
                            step="any"
                            value={value}
                            disabled={disabled || instance.bypassed}
                            onChange={(event) =>
                              onUpdateInsert(effectiveTarget, instance.id, {
                                params: { [param.name]: Number(event.target.value) },
                              })
                            }
                            aria-label={`${displayName} ${param.label}`}
                            style={{ '--fill': fill } as CSSProperties}
                          />
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <span className="fx-no-params">No adjustable parameters.</span>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
