import { GeofenceStatus } from '@prisma/client';

export const MAX_ACCURACY_METERS = 200;

export interface Coordinates {
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
}

export interface GeofenceCandidate {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
}

export type GeofenceReason =
  | 'LOCATION_REQUIRED'
  | 'LOCATION_ACCURACY_TOO_LOW'
  | 'OUTSIDE_GEOFENCE';

export interface GeofenceEvaluation {
  status: GeofenceStatus;
  officeId: string | null;
  officeName: string | null;
  distanceMeters: number | null;
  reason?: GeofenceReason;
}

function empty(status: GeofenceStatus = GeofenceStatus.NOT_APPLICABLE): GeofenceEvaluation {
  return { status, officeId: null, officeName: null, distanceMeters: null };
}

export function haversineMeters(
  from: Pick<Coordinates, 'latitude' | 'longitude'>,
  to: Pick<Coordinates, 'latitude' | 'longitude'>
): number {
  const earthRadiusMeters = 6_371_000;
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const deltaLat = toRadians(to.latitude - from.latitude);
  const deltaLon = toRadians(to.longitude - from.longitude);
  const lat1 = toRadians(from.latitude);
  const lat2 = toRadians(to.latitude);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;

  return 2 * earthRadiusMeters * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function evaluateGeofence(input: {
  location?: Coordinates | null;
  candidates: readonly GeofenceCandidate[];
  enforcementEnabled: boolean;
}): GeofenceEvaluation {
  const { location, candidates, enforcementEnabled } = input;

  if (candidates.length === 0) {
    return empty();
  }

  if (!location) {
    return enforcementEnabled ? { ...empty(), reason: 'LOCATION_REQUIRED' } : empty();
  }

  if (location.accuracyMeters != null && location.accuracyMeters > MAX_ACCURACY_METERS) {
    return enforcementEnabled
      ? { ...empty(), reason: 'LOCATION_ACCURACY_TOO_LOW' }
      : empty();
  }

  let nearest = candidates[0];
  let nearestDistance = haversineMeters(location, nearest);

  for (const candidate of candidates.slice(1)) {
    const distance = haversineMeters(location, candidate);
    if (distance < nearestDistance) {
      nearest = candidate;
      nearestDistance = distance;
    }
  }

  const inside = nearestDistance <= nearest.radiusMeters;
  return {
    status: inside ? GeofenceStatus.INSIDE : GeofenceStatus.OUTSIDE,
    officeId: nearest.id,
    officeName: nearest.name,
    distanceMeters: Math.round(nearestDistance * 100) / 100,
    reason: !inside && enforcementEnabled ? 'OUTSIDE_GEOFENCE' : undefined,
  };
}
