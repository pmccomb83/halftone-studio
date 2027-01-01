import type { StudioEngine } from '../audio/engine';
import type { PluginInstance, Track } from '../types';
import { EffectChainEditor } from './EffectChainEditor';

type TrackEffectsDialogProps = {
  track: Track | null;
  disabled?: boolean;
  onClose: () => void;
  onUpdateInserts: (trackId: string, inserts: PluginInstance[]) => void;
  engine: StudioEngine;
  onBounce?: (trackId: string) => void;
  bouncing?: boolean;
};

/** Chain editor for the built-in insert effects on one track. */
export function TrackEffectsDialog({
  track,
  disabled = false,
  onClose,
  onUpdateInserts,
  engine,
  onBounce,
  bouncing = false,
}: TrackEffectsDialogProps) {
  if (!track) return null;
  const inserts = track.inserts ?? [];
  const name = track.name.trim() || 'Unnamed track';
  return (
    <EffectChainEditor
      heading="Track effects"
      name={name}
      description="Add, reorder, bypass, remove, and adjust built-in effects on this track. Effects run in chain order from top to bottom. On the armed track, the chain also processes live input while monitoring."
      footerNote="Effects run in chain order and switch live while the song plays or records. Changes save with the song and support undo. Use track Automation to draw effect changes over time. Bounce writes the chain into the track audio. On the armed track, the chain also processes live input while monitoring; recorded takes stay dry."
      inserts={inserts}
      disabled={disabled}
      onClose={onClose}
      onUpdateInserts={(next) => onUpdateInserts(track.id, next)}
      engine={engine}
      trackId={track.id}
      onBounce={onBounce ? () => onBounce(track.id) : undefined}
      bouncing={bouncing}
      canBounce={track.clips.length > 0}
    />
  );
}

type MasterEffectsDialogProps = {
  open: boolean;
  inserts: PluginInstance[];
  disabled?: boolean;
  onClose: () => void;
  onUpdateInserts: (next: PluginInstance[]) => void;
  engine: StudioEngine;
};

/** Chain editor for the built-in effects on the master bus. */
export function MasterEffectsDialog({
  open,
  inserts,
  disabled = false,
  onClose,
  onUpdateInserts,
  engine,
}: MasterEffectsDialogProps) {
  if (!open) return null;
  return (
    <EffectChainEditor
      heading="Master effects"
      name="Master bus"
      description="Add, reorder, bypass, remove, and adjust built-in effects on the master bus. Effects run before the mastering chain and are included in playback, auto master, and export."
      footerNote="Master effects sit before the mastering chain and are heard on playback, auto master, and every export. Presets, copy and paste, and A/B compare work the same way as on a track."
      inserts={inserts}
      disabled={disabled}
      onClose={onClose}
      onUpdateInserts={onUpdateInserts}
      engine={engine}
      trackId={null}
    />
  );
}
