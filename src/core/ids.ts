let counter = 0;

/** Short, collision-resistant id. Works in browsers, Workers and Node (no crypto requirement). */
export function newId(prefix = 'id'): string {
  counter = (counter + 1) % 0x100000;
  const rand = Math.random().toString(36).slice(2, 8);
  const time = Date.now().toString(36);
  return `${prefix}_${time}${counter.toString(36)}${rand}`;
}

/** Deterministic 32-bit hash (FNV-1a) for seeding. */
export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function newSeed(): number {
  return (Math.floor(Math.random() * 0xffffffff) ^ Date.now()) >>> 0;
}
