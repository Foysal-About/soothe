/** a destination's land stands in for the meadow's while you are there (src/three/realms; set by Travel). null = home.
 *  Its own tiny module so terrain.ts and ridge.ts can both read it without importing each other. */
export const REALM: { land: { height(x: number, z: number): number; water(x: number, z: number): number } | null } = { land: null }
