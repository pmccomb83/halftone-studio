import type { AudioDeviceInfo } from '../types';

export type DeviceIconKind = 'mic' | 'usb' | 'bluetooth' | 'headphones' | 'speaker' | 'interface';

const BLUETOOTH = /bluetooth|airpods|buds|beats|jbl|bose|soundcore|galaxy buds|pixel buds|wh-?1000|wf-?1000/i;
const USB = /usb|scarlett|focusrite|audient|rode|yeti|blue snowball|presonus|motu|steinberg|behringer|arturia|minifuse|volt \d|ur\d+|audio ?box|apollo|interface/i;
const HEADPHONES = /headphone|earphone|headset|earbuds/i;
const BUILTIN = /built-in|built in|internal|macbook|iphone|ipad|realtek|internal speakers|display audio/i;

export function deviceIconKind(label: string, kind: 'audioinput' | 'audiooutput'): DeviceIconKind {
  if (BLUETOOTH.test(label)) return 'bluetooth';
  if (USB.test(label)) return kind === 'audioinput' ? 'usb' : 'interface';
  if (kind === 'audiooutput' && HEADPHONES.test(label)) return 'headphones';
  if (kind === 'audioinput' && HEADPHONES.test(label)) return 'mic';
  return kind === 'audioinput' ? 'mic' : 'speaker';
}

export function describeDevice(device: AudioDeviceInfo): string {
  const label = device.label;
  const kind = device.kind;
  if (device.unnamed) return kind === 'audioinput' ? 'Microphone' : 'Audio output';
  if (BLUETOOTH.test(label)) {
    if (kind === 'audioinput') return 'Bluetooth microphone';
    return HEADPHONES.test(label) || /airpods|buds|headset/i.test(label)
      ? 'Bluetooth headphones'
      : 'Bluetooth speaker';
  }
  if (USB.test(label)) return kind === 'audioinput' ? 'USB microphone / interface' : 'USB audio device';
  if (kind === 'audiooutput' && HEADPHONES.test(label)) return 'Headphones';
  if (kind === 'audioinput' && HEADPHONES.test(label)) return 'Headset microphone';
  if (BUILTIN.test(label)) return kind === 'audioinput' ? 'Built-in microphone' : 'Built-in speakers';
  if (kind === 'audioinput') return 'Microphone';
  if (/speaker|monitor|line out|hdmi/i.test(label)) return 'Speakers';
  return 'Audio output';
}

export function cleanDeviceLabel(label: string): string {
  return label.replace(/\s+/g, ' ').trim();
}

export function mapDevices(devices: MediaDeviceInfo[], kind: 'audioinput' | 'audiooutput'): AudioDeviceInfo[] {
  const filtered = devices.filter((device) => device.kind === kind && device.deviceId);
  const seen = new Set<string>();
  const mapped: AudioDeviceInfo[] = [];
  let unnamedCount = 0;

  for (const device of filtered) {
    if (seen.has(device.deviceId)) continue;
    seen.add(device.deviceId);
    const rawLabel = cleanDeviceLabel(device.label || '');
    const unnamed = rawLabel.length === 0;
    let label = rawLabel;
    if (unnamed) {
      unnamedCount += 1;
      label = kind === 'audioinput' ? `Microphone ${unnamedCount}` : `Audio output ${unnamedCount}`;
    }
    mapped.push({ deviceId: device.deviceId, label, kind, unnamed });
  }

  return mapped.sort((a, b) => {
    const aDefault = a.deviceId === 'default' ? 0 : 1;
    const bDefault = b.deviceId === 'default' ? 0 : 1;
    if (aDefault !== bDefault) return aDefault - bDefault;
    return a.label.localeCompare(b.label);
  });
}

export function sortOutputsForDisplay(devices: AudioDeviceInfo[]): AudioDeviceInfo[] {
  return [...devices].sort((a, b) => {
    if (a.deviceId === 'default') return -1;
    if (b.deviceId === 'default') return 1;
    return a.label.localeCompare(b.label);
  });
}
