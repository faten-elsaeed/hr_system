// Pure geofence + manager-tree logic (no I/O) so it is unit-testable.

export interface LatLng { latitude: number; longitude: number }

export function validCoords(lat: unknown, lng: unknown): LatLng | null {
  const latitude = Number(lat), longitude = Number(lng);
  if (lat === "" || lat === null || lat === undefined ||
      lng === "" || lng === null || lng === undefined) return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

// Great-circle distance in meters.
export function haversineM(a: LatLng, b: LatLng): number {
  const R = 6371000, rad = (d: number) => d * Math.PI / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(s))));
}

export type GeofenceVerdict =
  | { status: "inside"; distance_m: number; radius_m: number }
  | { status: "outside"; distance_m: number; radius_m: number }
  | { status: "unverified"; distance_m: null; radius_m: number | null };

// Missing device coords or a branch without coords never blocks the punch
// (legacy behavior); it is only marked unverified.
export function evaluateGeofence(
  device: LatLng | null,
  branch: { latitude?: unknown; longitude?: unknown; geofence_radius_m?: unknown } | null,
): GeofenceVerdict {
  const branchCoords = branch ? validCoords(branch.latitude, branch.longitude) : null;
  const radius = Number(branch?.geofence_radius_m);
  const radius_m = Number.isFinite(radius) && radius > 0 ? Math.round(radius) : 200;
  if (!device || !branchCoords) {
    return { status: "unverified", distance_m: null, radius_m: branchCoords ? radius_m : null };
  }
  const distance_m = haversineM(device, branchCoords);
  return distance_m <= radius_m
    ? { status: "inside", distance_m, radius_m }
    : { status: "outside", distance_m, radius_m };
}

// Walk manager links upward from `managerId`; true if `employeeId` is met
// (assigning would create a cycle) or the chain loops/too deep.
export function createsManagerCycle(
  employeeId: string,
  managerId: string,
  managerOf: (id: string) => string | null | undefined,
  maxDepth = 50,
): boolean {
  if (!employeeId || !managerId) return false;
  if (employeeId === managerId) return true;
  const seen = new Set<string>();
  let cur: string | null | undefined = managerId;
  for (let i = 0; i < maxDepth && cur; i++) {
    if (cur === employeeId) return true;
    if (seen.has(cur)) return true; // pre-existing loop above: refuse to attach
    seen.add(cur);
    cur = managerOf(cur);
  }
  return !!cur; // exceeded maxDepth: treat as cycle rather than walk forever
}
