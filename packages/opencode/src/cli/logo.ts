export const logo = {
  left: ["                   ", "█▀▀█ █▀▀█ █▀▀█ █▀▀▄", "█__█ █__█ █^^^ █__█", "▀▀▀▀ █▀▀▀ ▀▀▀▀ ▀~~▀"],
  right: ["             ▄     ", "█▀▀▀ █▀▀█ █▀▀█ █▀▀█", "█___ █__█ █__█ █^^^", "▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀"],
}

export const marks = "_^~"

// FIGlet-style "renkei" with interior fill markers
// # = interior space (rendered with background color fill)
// % = non-strippable transparent space (rendered as braille blank \u2800)
// Regular spaces = exterior (no color)
// All other chars = line art (foreground + background color)
export const renkei = [
  "%%%%%%%%%%%%%%%%%%__%%%%%%%%%%__%",
  ".────.─────.─────|##|──.─────|__|",
  "|###─|##───|#####|####<|##───|##|",
  "|──| |─────|──|──|──|──|─────|──|",
]
