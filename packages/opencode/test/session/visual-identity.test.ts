import { describe, expect, test } from "bun:test"
import { teammateColorIndex } from "../../src/util/teammate-color"
import { Locale } from "../../src/util/locale"
import { RGBA } from "@opentui/core"

// Inline implementations to avoid JSX runtime issues when importing from theme.tsx
// These match the exact implementations in src/cli/cmd/tui/context/theme.tsx
function tint(base: RGBA, overlay: RGBA, alpha: number): RGBA {
  const r = base.r + (overlay.r - base.r) * alpha
  const g = base.g + (overlay.g - base.g) * alpha
  const b = base.b + (overlay.b - base.b) * alpha
  return RGBA.fromInts(Math.round(r * 255), Math.round(g * 255), Math.round(b * 255))
}

function selectedForeground(theme: { background: { a: number }; _hasSelectedListItemText?: boolean }, bg?: RGBA): RGBA {
  if (theme._hasSelectedListItemText) {
    return (theme as any).selectedListItemText
  }

  if (theme.background.a === 0) {
    const targetColor = bg ?? RGBA.fromInts(250, 178, 131)
    const { r, g, b } = targetColor
    const luminance = 0.299 * r + 0.587 * g + 0.114 * b
    return luminance > 0.5 ? RGBA.fromInts(0, 0, 0) : RGBA.fromInts(255, 255, 255)
  }

  return theme.background as any
}

describe("visual identity", () => {
  describe("hash-to-index mapping", () => {
    test("T-01: same name always produces same hash index", () => {
      const a = teammateColorIndex("researcher")
      const b = teammateColorIndex("researcher")
      const c = teammateColorIndex("researcher")
      expect(a).toBe(b)
      expect(b).toBe(c)
      expect(a).toBe(5)
    })

    test("T-02: all 7 palette indices are reachable", () => {
      const names = [
        "researcher",
        "architect",
        "planner",
        "coder",
        "reviewer",
        "designer",
        "tester",
        "analyzer",
        "builder",
        "debugger",
        "writer",
        "monitor",
        "validator",
        "optimizer",
        "executor",
        "compiler",
        "parser",
        "lexer",
        "scanner",
        "transformer",
      ]
      const indices = new Set(names.map(teammateColorIndex))
      expect(indices.size).toBe(7)
    })

    test("T-03: different names produce at least some different indices", () => {
      const names = ["researcher", "architect", "planner", "coder", "tester"]
      const indices = new Set(names.map(teammateColorIndex))
      expect(indices.size).toBeGreaterThanOrEqual(3)
    })

    test("T-04: hash index always in range [0, 6]", () => {
      const names = ["a", "Z", "researcher", "ux-researcher_v2", "a".repeat(50), "研究者", "🔬", ""]
      for (const name of names) {
        const index = teammateColorIndex(name)
        expect(typeof index).toBe("number")
        expect(Number.isInteger(index)).toBe(true)
        expect(index).toBeGreaterThanOrEqual(0)
        expect(index).toBeLessThanOrEqual(6)
      }
    })

    test("T-05: case-sensitive hashing", () => {
      const lower = Bun.hash.xxHash32("researcher")
      const title = Bun.hash.xxHash32("Researcher")
      const upper = Bun.hash.xxHash32("RESEARCHER")
      const hashes = new Set([lower, title, upper])
      expect(hashes.size).toBeGreaterThanOrEqual(2)
    })

    test("T-06: name reuse after archival produces same colour", () => {
      const first = teammateColorIndex("researcher")
      const second = teammateColorIndex("researcher")
      expect(first).toBe(second)
    })
  })

  describe("colour variants", () => {
    test("T-07: tint with alpha=0 returns base colour", () => {
      const base = RGBA.fromInts(100, 150, 200)
      const overlay = RGBA.fromInts(250, 50, 75)
      const result = tint(base, overlay, 0)
      expect(Math.round(result.r * 255)).toBe(100)
      expect(Math.round(result.g * 255)).toBe(150)
      expect(Math.round(result.b * 255)).toBe(200)
    })

    test("T-08: tint with alpha=1 returns overlay colour", () => {
      const base = RGBA.fromInts(100, 150, 200)
      const overlay = RGBA.fromInts(250, 50, 75)
      const result = tint(base, overlay, 1)
      expect(Math.round(result.r * 255)).toBe(250)
      expect(Math.round(result.g * 255)).toBe(50)
      expect(Math.round(result.b * 255)).toBe(75)
    })

    test("T-09: tint with alpha=0.3 blends correctly", () => {
      const base = RGBA.fromInts(100, 100, 100)
      const overlay = RGBA.fromInts(200, 200, 200)
      const result = tint(base, overlay, 0.3)
      expect(Math.round(result.r * 255)).toBe(130)
      expect(Math.round(result.g * 255)).toBe(130)
      expect(Math.round(result.b * 255)).toBe(130)
    })

    test("T-10: active and idle variants produce different colours", () => {
      const bg = RGBA.fromInts(30, 30, 30)
      const base = RGBA.fromInts(92, 156, 245)
      const idle = tint(bg, base, 0.3)
      expect(idle.r).not.toBe(base.r)
      expect(idle.r).toBeGreaterThan(bg.r)
      expect(idle.r).toBeLessThan(base.r)
    })
  })

  describe("text colour contrast", () => {
    test("T-11: bright background produces dark text", () => {
      const bg = RGBA.fromInts(255, 255, 255)
      const theme = { background: { a: 0 } } as any
      const result = selectedForeground(theme, bg)
      expect(Math.round(result.r * 255)).toBe(0)
      expect(Math.round(result.g * 255)).toBe(0)
      expect(Math.round(result.b * 255)).toBe(0)
    })

    test("T-12: dark background produces light text", () => {
      const bg = RGBA.fromInts(0, 0, 0)
      const theme = { background: { a: 0 } } as any
      const result = selectedForeground(theme, bg)
      expect(Math.round(result.r * 255)).toBe(255)
      expect(Math.round(result.g * 255)).toBe(255)
      expect(Math.round(result.b * 255)).toBe(255)
    })

    test("T-13: mid-tone boundary", () => {
      const below = RGBA.fromInts(127, 127, 127)
      const above = RGBA.fromInts(128, 128, 128)
      const theme = { background: { a: 0 } } as any
      const belowResult = selectedForeground(theme, below)
      const aboveResult = selectedForeground(theme, above)
      expect(Math.round(belowResult.r * 255)).toBe(255)
      expect(Math.round(aboveResult.r * 255)).toBe(0)
    })

    test("T-14: text colour differs from background", () => {
      const bg = RGBA.fromInts(92, 156, 245)
      const theme = { background: { a: 0 } } as any
      const fg = selectedForeground(theme, bg)
      const diff = Math.abs(fg.r - bg.r) + Math.abs(fg.g - bg.g) + Math.abs(fg.b - bg.b)
      expect(diff).toBeGreaterThan(0.5)
    })
  })

  describe("cross-module colour consistency", () => {
    test("T-30: colour function must receive raw name, not uppercased", () => {
      const raw = teammateColorIndex("researcher")
      const upper = teammateColorIndex("RESEARCHER")
      expect(raw).not.toBe(upper)
    })
  })

  describe("badge/chip text truncation", () => {
    test("T-15: name at 15 chars — no truncation", () => {
      const name = "123456789012345"
      const result = Locale.truncate(name, 15)
      expect(result).toBe("123456789012345")
      expect(result.length).toBe(15)
    })

    test("T-16: name at 16 chars — truncates", () => {
      const name = "1234567890123456"
      const result = Locale.truncate(name, 15)
      expect(result).toBe("12345678901234\u2026")
      expect(result.length).toBe(15)
    })

    test("T-17: long name (50 chars) truncates to exactly 15", () => {
      const name = "a".repeat(50)
      const result = Locale.truncate(name, 15)
      expect(result.length).toBe(15)
      expect(result).toBe("a".repeat(14) + "\u2026")
    })

    test("T-18: short name (1 char) — no truncation", () => {
      expect(Locale.truncate("a", 15)).toBe("a")
    })

    test("T-19: badge pipeline — uppercase then truncate at 15", () => {
      const name = "very-long-teammate"
      const result = Locale.truncate(name.toUpperCase(), 15)
      expect(result).toBe("VERY-LONG-TEAM\u2026")
      expect(result.length).toBe(15)
    })
  })
})
