import { COURIER_KMH } from "./config";

interface Point {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Straight-line distance between two points on Earth (haversine formula). */
export function distanceKm(a: Point, b: Point): number {
  const h =
    Math.sin(radians(b.lat - a.lat) / 2) ** 2 +
    Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lng - a.lng) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export function travelMinutes(from: Point, to: Point): number {
  return Math.ceil((distanceKm(from, to) / COURIER_KMH) * 60);
}

/** Dishes are cooked at the same time, so the slowest one sets the pace. */
export function etaMinutes(prepMinutes: number[], travel: number): number {
  return Math.max(0, ...prepMinutes) + travel;
}
