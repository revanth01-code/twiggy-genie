import { readEnvironment } from "../config/env.js";
import { haversineDistanceKm } from "./distance.js";

export function travelMinutes(
  distanceKm: number,
  speedKmh = readEnvironment().deliverySpeedKmh
): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    throw new Error("Distance must be a finite non-negative number");
  }
  if (!Number.isFinite(speedKmh) || speedKmh <= 0) {
    throw new Error("Delivery speed must be a positive number");
  }
  return Math.ceil(distanceKm / speedKmh * 60);
}

export function estimatedEtaMinutes(
  restaurantLatitude: number,
  restaurantLongitude: number,
  userLatitude: number,
  userLongitude: number,
  preparationMinutes: number
): number {
  const distanceKm = haversineDistanceKm(
    restaurantLatitude,
    restaurantLongitude,
    userLatitude,
    userLongitude
  );
  return preparationMinutes + travelMinutes(distanceKm);
}
