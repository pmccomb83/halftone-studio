import { AudioLines, Bluetooth, Headphones, Mic, Speaker, Usb } from 'lucide-react';
import type { AudioDeviceInfo } from '../types';
import { describeDevice, deviceIconKind } from '../lib/devices';
import type { DeviceIconKind } from '../lib/devices';
import { cn } from '@/lib/utils';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

function DeviceIcon({ kind }: { kind: DeviceIconKind }) {
  const props = { size: 20, strokeWidth: 1.8, 'aria-hidden': true as const };
  switch (kind) {
    case 'bluetooth':
      return <Bluetooth {...props} />;
    case 'usb':
      return <Usb {...props} />;
    case 'headphones':
      return <Headphones {...props} />;
    case 'speaker':
      return <Speaker {...props} />;
    case 'interface':
      return <AudioLines {...props} />;
    default:
      return <Mic {...props} />;
  }
}

type DeviceSelectProps = {
  kind: 'audioinput' | 'audiooutput';
  devices: AudioDeviceInfo[];
  value: string;
  onChange: (deviceId: string) => void;
  disabled?: boolean;
  placeholder: string;
  detail?: string;
  ariaLabel: string;
};

export function DeviceSelect({
  kind,
  devices,
  value,
  onChange,
  disabled = false,
  placeholder,
  detail,
  ariaLabel,
}: DeviceSelectProps) {
  const shown = devices.find((device) => device.deviceId === value) ?? (devices.length > 0 ? devices[0] : null);
  const iconKind: DeviceIconKind = shown ? deviceIconKind(shown.label, shown.kind) : kind === 'audioinput' ? 'mic' : 'speaker';
  const metaParts = [shown ? describeDevice(shown) : kind === 'audioinput' ? 'No microphone found' : 'System default output'];
  if (detail) metaParts.push(detail);
  const isDisabled = disabled || devices.length === 0;

  return (
    <Select
      value={shown ? shown.deviceId : undefined}
      onValueChange={(next) => onChange(next)}
      disabled={isDisabled}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        className={cn(
          'h-auto min-h-0 w-full min-w-0 gap-[11px] rounded-[14px] border-0 bg-transparent px-2 py-[7px] text-left whitespace-normal shadow-none transition-colors',
          'hover:bg-[rgba(28,27,24,0.045)] focus-visible:border-transparent focus-visible:bg-[var(--surface-strong)] focus-visible:ring-2 focus-visible:ring-orange',
          'disabled:opacity-70 [&>svg]:size-[18px] [&>svg]:text-muted-foreground [&>svg]:opacity-100',
        )}
      >
        <span
          className={cn(
            'grid size-10 flex-none place-items-center rounded-xl bg-[linear-gradient(160deg,#2d2b26,#161512)] text-[#f8efe2] shadow-[0_6px_12px_-6px_rgba(28,27,24,0.55),0_1px_0_rgba(255,255,255,0.12)_inset]',
            !shown && 'opacity-55',
          )}
        >
          <DeviceIcon kind={iconKind} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <SelectValue
            placeholder={placeholder}
            className="truncate text-[15.5px] leading-normal font-[650] tracking-[-0.012em] text-foreground"
          />
          <span className="truncate text-[11.5px] leading-normal text-muted-foreground">
            {metaParts.join(' · ')}
          </span>
        </span>
      </SelectTrigger>
      <SelectContent className="border-[var(--line-strong)] bg-secondary text-foreground">
        {devices.map((device) => (
          <SelectItem key={device.deviceId} value={device.deviceId}>
            {device.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
