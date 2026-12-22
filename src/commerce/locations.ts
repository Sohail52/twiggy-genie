import { CommerceError } from "./errors";
import type { Address } from "./types";

interface Point {
  lat: number;
  lng: number;
}

export const CITY_CENTRE = "City centre";

/**
 * The six cities, each with a few well-known areas a user can pick as their
 * address. Coordinates are approximate. Every city centre is the average
 * position of that city's 20 restaurants, and is what test users get when they
 * give only a city.
 */
const CITIES: Record<string, Record<string, Point>> = {
  Bengaluru: {
    [CITY_CENTRE]: { lat: 12.968, lng: 77.5871 },
    Indiranagar: { lat: 12.9784, lng: 77.6408 },
    Koramangala: { lat: 12.9352, lng: 77.6245 },
    Jayanagar: { lat: 12.925, lng: 77.5938 },
    Malleshwaram: { lat: 13.0035, lng: 77.571 },
  },
  Mumbai: {
    [CITY_CENTRE]: { lat: 19.059, lng: 72.8782 },
    Andheri: { lat: 19.1136, lng: 72.8697 },
    Bandra: { lat: 19.0596, lng: 72.8295 },
    Dadar: { lat: 19.0178, lng: 72.8478 },
    Powai: { lat: 19.1176, lng: 72.906 },
  },
  Delhi: {
    [CITY_CENTRE]: { lat: 28.6225, lng: 77.2146 },
    "Connaught Place": { lat: 28.6315, lng: 77.2167 },
    "Hauz Khas": { lat: 28.5494, lng: 77.2001 },
    "Karol Bagh": { lat: 28.6514, lng: 77.1907 },
    "Lajpat Nagar": { lat: 28.5677, lng: 77.2433 },
  },
  Hyderabad: {
    [CITY_CENTRE]: { lat: 17.3892, lng: 78.4804 },
    "Banjara Hills": { lat: 17.4126, lng: 78.4392 },
    Charminar: { lat: 17.3616, lng: 78.4747 },
    "Jubilee Hills": { lat: 17.4319, lng: 78.4073 },
    Secunderabad: { lat: 17.4399, lng: 78.4983 },
  },
  Chennai: {
    [CITY_CENTRE]: { lat: 13.0689, lng: 80.2747 },
    Adyar: { lat: 13.0067, lng: 80.2571 },
    "Anna Nagar": { lat: 13.085, lng: 80.2101 },
    "T. Nagar": { lat: 13.0418, lng: 80.2341 },
    Mylapore: { lat: 13.0339, lng: 80.2696 },
  },
  Pune: {
    [CITY_CENTRE]: { lat: 18.5116, lng: 73.8745 },
    Kothrud: { lat: 18.5074, lng: 73.8077 },
    "Koregaon Park": { lat: 18.5362, lng: 73.894 },
    Shivajinagar: { lat: 18.5308, lng: 73.8475 },
    "Viman Nagar": { lat: 18.5679, lng: 73.9143 },
  },
};

export const CITY_NAMES = Object.keys(CITIES);

export function areasByCity(): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(CITIES).map(([city, areas]) => [city, Object.keys(areas)]),
  );
}

/** Finds the official spelling of a city, ignoring case and old names. */
export function parseCity(input: string): string {
  const wanted = input.trim().toLowerCase();
  const alias: Record<string, string> = {
    bangalore: "Bengaluru",
    bombay: "Mumbai",
    madras: "Chennai",
    "new delhi": "Delhi",
  };
  const city = alias[wanted] ?? CITY_NAMES.find((name) => name.toLowerCase() === wanted);
  if (!city) {
    throw new CommerceError(
      "UNKNOWN_CITY",
      `Twiggy delivers in ${CITY_NAMES.join(", ")}. "${input}" is not one of them.`,
    );
  }
  return city;
}

/** Turns a city and area into an address with coordinates. */
export function resolveAddress(input: { city: string; area?: string; line?: string }): Address {
  const city = parseCity(input.city);
  const area = input.area ?? CITY_CENTRE;
  const point = Object.hasOwn(CITIES[city], area) ? CITIES[city][area] : undefined;
  if (!point) {
    throw new CommerceError("INVALID_INPUT", `"${area}" is not an area we know in ${city}.`);
  }
  return { line: input.line?.trim() || area, area, city, ...point };
}
