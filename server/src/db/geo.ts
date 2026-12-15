export interface GeoLocation {
  area: string;
  pincode: string;
  lat: number;
  lng: number;
}

export const SERVICE_LOCATIONS: GeoLocation[] = [
  { area: 'Indiranagar', pincode: '560038', lat: 12.9784, lng: 77.6408 },
  { area: 'Koramangala', pincode: '560034', lat: 12.9352, lng: 77.6245 },
  { area: 'Whitefield', pincode: '560066', lat: 12.9698, lng: 77.7500 },
  { area: 'Jayanagar', pincode: '560041', lat: 12.9299, lng: 77.5824 },
  { area: 'HSR Layout', pincode: '560102', lat: 12.9121, lng: 77.6446 },
  { area: 'Malleshwaram', pincode: '560003', lat: 13.0031, lng: 77.5643 },
  { area: 'BTM Layout', pincode: '560076', lat: 12.9166, lng: 77.6101 },
  { area: 'Marathahalli', pincode: '560037', lat: 12.9591, lng: 77.6974 },
  { area: 'JP Nagar', pincode: '560078', lat: 12.9063, lng: 77.5857 },
  { area: 'Hebbal', pincode: '560024', lat: 13.0358, lng: 77.5970 },
];

export function resolveCoordinates(areaName: string, pincode: string): { lat: number; lng: number } {
  const cleanPin = pincode.trim();
  const cleanArea = areaName.trim().toLowerCase();

  const byPin = SERVICE_LOCATIONS.find((l) => l.pincode === cleanPin);
  if (byPin) return { lat: byPin.lat, lng: byPin.lng };

  const byArea = SERVICE_LOCATIONS.find(
    (l) => l.area.toLowerCase() === cleanArea || l.area.toLowerCase().includes(cleanArea) || cleanArea.includes(l.area.toLowerCase())
  );
  if (byArea) return { lat: byArea.lat, lng: byArea.lng };

  // Deterministic fallback near city center based on pincode digits
  const seed = parseInt(cleanPin.replace(/\D/g, '').slice(-3) || '500', 10);
  const latOffset = ((seed % 40) - 20) * 0.004;
  const lngOffset = (((seed * 7) % 40) - 20) * 0.004;
  return {
    lat: Number((12.9716 + latOffset).toFixed(5)),
    lng: Number((77.5946 + lngOffset).toFixed(5)),
  };
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}
