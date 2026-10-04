import { isInRomania } from "@/lib/romania";

/** Cities that must sit inside the simplified border. */
const INSIDE: readonly (readonly [string, number, number])[] = [
  ["Timișoara", 45.7489, 21.2087],
  ["Arad", 46.1866, 21.3123],
  ["Oradea", 47.0465, 21.9189],
  ["Satu Mare", 47.792, 22.8749],
  ["Suceava", 47.6514, 26.2556],
  ["Iași", 47.1585, 27.6014],
  ["Galați", 45.4353, 28.008],
  ["Tulcea", 45.1786, 28.8056],
  ["Sulina", 45.159, 29.653],
  ["Constanța", 44.1598, 28.6348],
  ["Mangalia", 43.817, 28.583],
  ["Giurgiu", 43.9037, 25.9699],
  ["Drobeta-Turnu Severin", 44.6369, 22.6597],
  ["Ciorani", 44.8333, 26.4],
  ["Sinaia", 45.3493, 25.5514],
  ["București", 44.4268, 26.1025],
];

/** Cities that must sit outside. */
const OUTSIDE: readonly (readonly [string, number, number])[] = [
  ["Chișinău", 47.01, 28.86],
  ["Ruse", 43.85, 25.97],
  ["Debrecen", 47.53, 21.63],
  ["Szeged", 46.25, 20.15],
  ["Novi Sad", 45.27, 19.83],
  ["Chernivtsi", 48.29, 25.94],
  ["Varna", 43.21, 27.91],
  ["Vidin", 43.99, 22.88],
];

let failed = 0;

for (const [name, latitude, longitude] of INSIDE) {
  const inside = isInRomania(latitude, longitude);
  console.log(`${inside ? "inside " : "OUTSIDE"}  ${name} (${latitude}, ${longitude})`);
  if (!inside) {
    failed += 1;
  }
}

for (const [name, latitude, longitude] of OUTSIDE) {
  const inside = isInRomania(latitude, longitude);
  console.log(`${inside ? "INSIDE " : "outside"}  ${name} (${latitude}, ${longitude})`);
  if (inside) {
    failed += 1;
  }
}

if (failed > 0) {
  console.error(`${failed} point(s) failed.`);
  process.exit(1);
}

console.log("Romania border check passed.");
