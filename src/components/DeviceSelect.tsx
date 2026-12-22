import {
  AudioLines,
  Bluetooth,
  ChevronDown,
  Headphones,
  Mic,
  Speaker,
  Usb,
} from 'lucide-react';
import type { AudioDeviceInfo } from '../types';
import { describeDevice, deviceIconKind } from '../lib/devices';
import type { DeviceIconKind } from '../lib/devices';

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

  return (
    <div className={`device-picker${disabled ? ' is-disabled' : ''}`}>
      <span className={`device-icon${shown ? '' : ' is-idle'}`}>
        <DeviceIcon kind={iconKind} />
      </span>
      <span className="device-copy">
        <span className="device-name">{shown ? shown.label : placeholder}</span>
        <span className="device-meta">{metaParts.join(' · ')}</span>
      </span>
      <ChevronDown className="device-chevron" size={18} strokeWidth={1.8} aria-hidden="true" />
      <select
        className="device-native"
        aria-label={ariaLabel}
        value={shown ? shown.deviceId : ''}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled || devices.length === 0}
      >
        {!shown ? <option value="">{placeholder}</option> : null}
        {devices.map((device) => (
          <option key={device.deviceId} value={device.deviceId}>
            {device.label}
          </option>
        ))}
      </select>
    </div>
  );
}
