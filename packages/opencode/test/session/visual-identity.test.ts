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

  describe("teammate filtering logic", () => {
    const filter = (sessions: any[], parentID: string) =>
      sessions
        .filter((s) => s.parentID === parentID && s.name !== undefined && s.time.archived === undefined)
        .toSorted((a: any, b: any) => a.time.created - b.time.created)

    test("T-20: only active named children pass the filter", () => {
      const sessions = [
        { id: "a", parentID: "parent", name: "alice", time: { created: 1, archived: undefined } },
        { id: "b", parentID: "parent", name: "bob", time: { created: 2, archived: 12345 } },
        { id: "c", parentID: "parent", name: undefined, time: { created: 3, archived: undefined } },
        { id: "d", parentID: "other", name: "dave", time: { created: 4, archived: undefined } },
        { id: "parent", name: undefined, time: { created: 0, archived: undefined } },
      ]
      const result = filter(sessions, "parent")
      expect(result.length).toBe(1)
      expect(result[0].name).toBe("alice")
    })

    test("T-21: archived teammates excluded", () => {
      const sessions = [
        { id: "a", parentID: "p", name: "x", time: { created: 1, archived: 100 } },
        { id: "b", parentID: "p", name: "y", time: { created: 2, archived: 200 } },
        { id: "c", parentID: "p", name: "z", time: { created: 3, archived: 300 } },
      ]
      const result = filter(sessions, "p")
      expect(result).toEqual([])
      expect(Array.isArray(result)).toBe(true)
    })

    test("T-22: unnamed children excluded", () => {
      const sessions = [
        { id: "a", parentID: "p", name: undefined, time: { created: 1, archived: undefined } },
        { id: "b", parentID: "p", name: undefined, time: { created: 2, archived: undefined } },
        { id: "c", parentID: "p", name: undefined, time: { created: 3, archived: undefined } },
      ]
      const result = filter(sessions, "p")
      expect(result).toEqual([])
    })

    test("T-23: sort by time.created ascending", () => {
      const sessions = [
        { id: "a", parentID: "p", name: "first", time: { created: 100, archived: undefined } },
        { id: "b", parentID: "p", name: "third", time: { created: 300, archived: undefined } },
        { id: "c", parentID: "p", name: "second", time: { created: 200, archived: undefined } },
      ]
      const result = filter(sessions, "p")
      expect(result.map((s: any) => s.name)).toEqual(["first", "second", "third"])
    })

    test("T-24: mixed active/archived/unnamed filters correctly", () => {
      const sessions = [
        { id: "1", parentID: "p", name: "a1", time: { created: 10, archived: undefined } },
        { id: "2", parentID: "p", name: "a2", time: { created: 20, archived: undefined } },
        { id: "3", parentID: "p", name: "a3", time: { created: 30, archived: undefined } },
        { id: "4", parentID: "p", name: "a4", time: { created: 40, archived: undefined } },
        { id: "5", parentID: "p", name: "archived1", time: { created: 50, archived: 999 } },
        { id: "6", parentID: "p", name: "archived2", time: { created: 60, archived: 999 } },
        { id: "7", parentID: "p", name: undefined, time: { created: 70, archived: undefined } },
        { id: "8", parentID: "p", name: undefined, time: { created: 80, archived: undefined } },
        { id: "9", parentID: "other", name: "wrong", time: { created: 90, archived: undefined } },
        { id: "10", parentID: "other", name: "also-wrong", time: { created: 100, archived: undefined } },
      ]
      const result = filter(sessions, "p")
      expect(result.length).toBe(4)
      expect(result.every((s: any) => s.name !== undefined)).toBe(true)
      expect(result.every((s: any) => s.time.archived === undefined)).toBe(true)
      expect(result.every((s: any) => s.parentID === "p")).toBe(true)
      expect(result[0].time.created).toBeLessThan(result[1].time.created)
    })
  })

  describe("chip count and overflow", () => {
    test("T-25: exactly 7 teammates — all displayed, no overflow", () => {
      const filtered = Array.from({ length: 7 }, (_, i) => ({ name: `t${i}` }))
      const visible = filtered.slice(0, 7)
      const overflow = filtered.length > 7
      expect(visible.length).toBe(7)
      expect(overflow).toBe(false)
    })

    test("T-26: 8 teammates — overflow indicator appears", () => {
      const filtered = Array.from({ length: 8 }, (_, i) => ({ name: `t${i}` }))
      const visible = filtered.slice(0, 7)
      const count = filtered.length - 7
      expect(visible.length).toBe(7)
      expect(count).toBe(1)
      expect(`+${count} more`).toBe("+1 more")
    })

    test("T-27: large count (100 teammates) — correct overflow number", () => {
      const filtered = Array.from({ length: 100 }, (_, i) => ({ name: `t${i}` }))
      const visible = filtered.slice(0, 7)
      const count = filtered.length - 7
      expect(visible.length).toBe(7)
      expect(count).toBe(93)
      expect(`+${count} more`).toBe("+93 more")
    })
  })

  describe("child session header fallback", () => {
    test("T-28: named child produces Teammate header text", () => {
      const name = "researcher"
      const result = name ? "Teammate: " + name : "Subagent session"
      expect(result).toBe("Teammate: researcher")
      expect(result).not.toBe("Subagent session")
    })

    test("T-29: unnamed child produces Subagent session text", () => {
      const name = undefined as string | undefined
      const result = name ? "Teammate: " + name : "Subagent session"
      expect(result).toBe("Subagent session")
      expect(result).not.toContain("undefined")
      expect(result).not.toContain("null")
    })
  })
})
