export function teammateColorIndex(name: string) {
  return Bun.hash.xxHash32(name) % 7
}
