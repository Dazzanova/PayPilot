import test from 'node:test';
import assert from 'node:assert/strict';
import { GeofenceStatus } from '@prisma/client';
import {
  evaluateGeofence,
  haversineMeters,
  MAX_ACCURACY_METERS,
  type GeofenceCandidate,
} from './attendance.geo';

const mumbai: GeofenceCandidate = {
  id: 'office-mumbai',
  name: 'Mumbai HQ',
  latitude: 19.07609,
  longitude: 72.877426,
  radiusMeters: 200,
};

test('haversineMeters returns zero for the same point', () => {
  assert.equal(
    haversineMeters(
      { latitude: 19.07609, longitude: 72.877426 },
      { latitude: 19.07609, longitude: 72.877426 }
    ),
    0
  );
});

test('haversineMeters approximates one thousandth of a degree of latitude', () => {
  const distance = haversineMeters(
    { latitude: 19.07609, longitude: 72.877426 },
    { latitude: 19.07709, longitude: 72.877426 }
  );
  assert.ok(distance > 110 && distance < 113, `unexpected distance ${distance}`);
});

test('evaluateGeofence marks a location inside the nearest office', () => {
  const result = evaluateGeofence({
    location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 10 },
    candidates: [mumbai],
    enforcementEnabled: true,
  });
  assert.equal(result.status, GeofenceStatus.INSIDE);
  assert.equal(result.officeId, 'office-mumbai');
  assert.equal(result.officeName, 'Mumbai HQ');
  assert.equal(result.reason, undefined);
});

test('evaluateGeofence marks a location outside and reports rejection under enforcement', () => {
  const result = evaluateGeofence({
    location: { latitude: 19.08, longitude: 72.877426, accuracyMeters: 10 },
    candidates: [mumbai],
    enforcementEnabled: true,
  });
  assert.equal(result.status, GeofenceStatus.OUTSIDE);
  assert.equal(result.reason, 'OUTSIDE_GEOFENCE');
  assert.ok((result.distanceMeters ?? 0) > 200);
});

test('evaluateGeofence accepts outside locations when enforcement is off', () => {
  const result = evaluateGeofence({
    location: { latitude: 0, longitude: 0, accuracyMeters: 10 },
    candidates: [mumbai],
    enforcementEnabled: false,
  });
  assert.equal(result.status, GeofenceStatus.OUTSIDE);
  assert.equal(result.reason, undefined);
});

test('evaluateGeofence selects the nearest of several offices', () => {
  const nearby: GeofenceCandidate = {
    id: 'office-nearby',
    name: 'Nearby Office',
    latitude: 19.077,
    longitude: 72.877426,
    radiusMeters: 200,
  };
  const result = evaluateGeofence({
    location: { latitude: 19.0768, longitude: 72.877426, accuracyMeters: 10 },
    candidates: [mumbai, nearby],
    enforcementEnabled: true,
  });
  assert.equal(result.officeId, 'office-nearby');
  assert.equal(result.status, GeofenceStatus.INSIDE);
});

test('evaluateGeofence requires a location when enforcement is on', () => {
  const result = evaluateGeofence({
    location: null,
    candidates: [mumbai],
    enforcementEnabled: true,
  });
  assert.equal(result.status, GeofenceStatus.NOT_APPLICABLE);
  assert.equal(result.reason, 'LOCATION_REQUIRED');
});

test('evaluateGeofence rejects poor accuracy only when enforcement is on', () => {
  const enforced = evaluateGeofence({
    location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: MAX_ACCURACY_METERS + 1 },
    candidates: [mumbai],
    enforcementEnabled: true,
  });
  assert.equal(enforced.reason, 'LOCATION_ACCURACY_TOO_LOW');

  const permissive = evaluateGeofence({
    location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: MAX_ACCURACY_METERS + 1 },
    candidates: [mumbai],
    enforcementEnabled: false,
  });
  assert.equal(permissive.status, GeofenceStatus.NOT_APPLICABLE);
  assert.equal(permissive.reason, undefined);
});

test('evaluateGeofence is not applicable when no office exists', () => {
  const result = evaluateGeofence({
    location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 10 },
    candidates: [],
    enforcementEnabled: true,
  });
  assert.equal(result.status, GeofenceStatus.NOT_APPLICABLE);
  assert.equal(result.reason, undefined);
});
