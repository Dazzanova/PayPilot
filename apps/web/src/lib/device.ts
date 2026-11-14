import type { PunchLocationInput } from '../types';

const DEVICE_ID_KEY = 'paypilot.device.id';
const DEVICE_LABEL_KEY = 'paypilot.device.label';

function randomDeviceId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `device-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
}

function browserName(): string {
  const agent = navigator.userAgent;
  if (agent.includes('Edg/')) return 'Edge';
  if (agent.includes('Firefox')) return 'Firefox';
  if (agent.includes('Chrome')) return 'Chrome';
  if (agent.includes('Safari')) return 'Safari';
  return 'Browser';
}

export function getDeviceIdentity(): { id: string; label: string } {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = randomDeviceId();
    localStorage.setItem(DEVICE_ID_KEY, id);
  }

  let label = localStorage.getItem(DEVICE_LABEL_KEY);
  if (!label) {
    const platform = navigator.userAgent.includes('Mobile') ? 'Mobile' : 'Desktop';
    label = `${platform} · ${browserName()}`;
    localStorage.setItem(DEVICE_LABEL_KEY, label);
  }

  return { id, label };
}

export function requestLocation(): Promise<PunchLocationInput | null> {
  if (!('geolocation' in navigator)) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
        }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  });
}
