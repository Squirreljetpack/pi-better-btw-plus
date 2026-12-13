import { describe, expect, test } from "bun:test";
import type { OverlayOptions } from "@earendil-works/pi-tui";
import {
  FRAME_HEADER_LINES,
  FRAME_SIDE_PADDING,
  LAYOUT,
  computeChatGeometry,
  computeOverlayViewport,
  computeSideChatHeight,
  getOverlayOptions,
  resolveLayout,
} from "../srcs/overlay-layout.ts";

describe("LAYOUT (single source for overlay options)", () => {
  test("pins the side chat's default overlay options", () => {
    expect(LAYOUT).toEqual({
      width: "100%",
      maxHeight: "100%",
      anchor: "top-center",
      margin: 0,
    });
    expect(getOverlayOptions("full")).toEqual({
      width: "100%",
      maxHeight: "100%",
      anchor: "top-center",
      margin: 0,
    });
  });
});

describe("resolveLayout mirror contract", () => {
  const cases: {
    name: string;
    termWidth: number;
    termHeight: number;
    frameHeight: number;
    options?: OverlayOptions;
    expected: { width: number; row: number; col: number; maxHeight: number | undefined };
  }[] = [
    {
      name: "LAYOUT at 120x40: full width, 100% maxHeight, top-center, zero margin",
      termWidth: 120,
      termHeight: 40,
      frameHeight: 20,
      expected: { width: 120, row: 0, col: 0, maxHeight: 40 },
    },
    {
      name: "LAYOUT at 80x24: smaller terminal",
      termWidth: 80,
      termHeight: 24,
      frameHeight: 12,
      expected: { width: 80, row: 0, col: 0, maxHeight: 24 },
    },
    {
      name: "center anchor + decimal percent + number margin",
      termWidth: 80,
      termHeight: 24,
      frameHeight: 10,
      options: { width: "12.5%", maxHeight: "50%", anchor: "center", margin: 0 },
      // width = floor(80*0.125)=10, maxHeight = floor(24*0.5)=12,
      // row = floor((24-10)/2)=7, col = floor((80-10)/2)=35
      expected: { width: 10, row: 7, col: 35, maxHeight: 12 },
    },
    {
      name: "negative margins clamp to zero",
      termWidth: 100,
      termHeight: 30,
      frameHeight: 5,
      options: {
        width: "50%",
        maxHeight: "100%",
        anchor: "center",
        margin: { top: -5, left: -2, right: 4, bottom: 3 },
      },
      // margins -> {top:0, right:4, bottom:3, left:0}; avail 96x27;
      // width = 50, maxHeight = min(30, 27) = 27, row = floor((27-5)/2) = 11,
      // col = floor((96-50)/2) = 23
      expected: { width: 50, row: 11, col: 23, maxHeight: 27 },
    },
    {
      name: "width percent over 100% clamps to available space",
      termWidth: 40,
      termHeight: 20,
      frameHeight: 5,
      options: { width: "300%", maxHeight: "50%", anchor: "center" },
      // width = floor(40*3)=120 -> clamped to availWidth 40
      expected: { width: 40, row: 7, col: 0, maxHeight: 10 },
    },
    {
      name: "maxHeight percent over 100% clamps to available height",
      termWidth: 40,
      termHeight: 20,
      frameHeight: 5,
      options: { width: "50%", maxHeight: "500%" },
      // maxHeight = floor(20*5)=100 -> clamped to availHeight 20
      expected: { width: 20, row: 7, col: 10, maxHeight: 20 },
    },
    {
      name: "top-center anchor pins row to marginTop",
      termWidth: 100,
      termHeight: 30,
      frameHeight: 8,
      options: {
        width: "60%",
        maxHeight: "80%",
        anchor: "top-center",
        margin: { top: 2, left: 3, right: 3, bottom: 2 },
      },
      // avail 94x26; width=60, maxHeight=min(24,26)=24; row = 2,
      // col = 3 + floor((94-60)/2) = 20
      expected: { width: 60, row: 2, col: 20, maxHeight: 24 },
    },
    {
      name: "bottom-center anchor pushes row to the bottom",
      termWidth: 100,
      termHeight: 30,
      frameHeight: 8,
      options: {
        width: "60%",
        maxHeight: "80%",
        anchor: "bottom-center",
        margin: { top: 2, left: 3, right: 3, bottom: 2 },
      },
      // row = 2 + (26 - 8) = 20
      expected: { width: 60, row: 20, col: 20, maxHeight: 24 },
    },
    {
      name: "omitted anchor defaults to center",
      termWidth: 80,
      termHeight: 24,
      frameHeight: 10,
      options: { width: "50%", maxHeight: "50%" },
      // row = floor((24-10)/2) = 7, col = floor((80-40)/2) = 20
      expected: { width: 40, row: 7, col: 20, maxHeight: 12 },
    },
    {
      name: "row percent: 100% pins to the bottom edge of available space",
      termWidth: 80,
      termHeight: 24,
      frameHeight: 10,
      options: { width: "50%", maxHeight: "50%", row: "100%" },
      // maxRow = max(0, 24-10) = 14; row = 0 + floor(14*1.0) = 14
      expected: { width: 40, row: 14, col: 20, maxHeight: 12 },
    },
    {
      name: "col percent: 100% pins to the right edge",
      termWidth: 80,
      termHeight: 24,
      frameHeight: 10,
      options: { width: "50%", maxHeight: "50%", col: "100%" },
      // maxCol = max(0, 80-40) = 40; col = 0 + floor(40*1.0) = 40
      expected: { width: 40, row: 7, col: 40, maxHeight: 12 },
    },
    {
      name: "offsetX/offsetY shift after anchor resolution",
      termWidth: 80,
      termHeight: 24,
      frameHeight: 10,
      options: {
        width: "50%",
        maxHeight: "50%",
        anchor: "center",
        offsetX: 3,
        offsetY: -2,
      },
      // row = 7 - 2 = 5, col = 20 + 3 = 23
      expected: { width: 40, row: 5, col: 23, maxHeight: 12 },
    },
  ];

  for (const c of cases) {
    test(c.name, () => {
      expect(
        resolveLayout(c.termWidth, c.termHeight, c.frameHeight, c.options),
      ).toEqual(c.expected);
    });
  }

  test("3-arg form resolves the default LAYOUT (used by the geometry functions)", () => {
    expect(resolveLayout(120, 40, 20)).toEqual({
      width: 120,
      row: 0,
      col: 0,
      maxHeight: 40,
    });
  });
});

describe("computeChatGeometry invariants", () => {
  const cases: {
    termCols: number;
    termRows: number;
    msgHeight: number;
    editorHeight: number;
    exact: { msgTopRow: number; contentCol: number; innerWidth: number; editorTopRow: number };
  }[] = [
    {
      termCols: 120,
      termRows: 40,
      msgHeight: 6,
      editorHeight: 2,
      exact: { msgTopRow: 2, contentCol: 1, innerWidth: 118, editorTopRow: 9 },
    },
    {
      termCols: 120,
      termRows: 40,
      msgHeight: 10,
      editorHeight: 3,
      exact: { msgTopRow: 2, contentCol: 1, innerWidth: 118, editorTopRow: 13 },
    },
    {
      termCols: 80,
      termRows: 24,
      msgHeight: 4,
      editorHeight: 2,
      exact: { msgTopRow: 2, contentCol: 1, innerWidth: 78, editorTopRow: 7 },
    },
    {
      termCols: 60,
      termRows: 16,
      msgHeight: 3,
      editorHeight: 2,
      exact: { msgTopRow: 2, contentCol: 1, innerWidth: 58, editorTopRow: 6 },
    },
  ];

  for (const c of cases) {
    test(`${c.termCols}x${c.termRows} msg=${c.msgHeight} editor=${c.editorHeight}`, () => {
      const g = computeChatGeometry(c.termCols, c.termRows, c.msgHeight, c.editorHeight);
      const frameHeight = c.msgHeight + c.editorHeight + FRAME_HEADER_LINES + 3;
      const layout = resolveLayout(c.termCols, c.termRows, frameHeight);

      expect(g.msgTopRow).toBe(layout.row + FRAME_HEADER_LINES);
      expect(g.contentCol).toBe(layout.col + FRAME_SIDE_PADDING);
      expect(g.editorCol).toBe(layout.col + FRAME_SIDE_PADDING + 2);
      expect(g.innerWidth).toBe(layout.width - 2);
      expect(g.editorTopRow).toBe(g.msgTopRow + g.msgHeight + 1);
      expect(g.editorHeight).toBe(c.editorHeight);

      expect(g.msgTopRow).toBe(c.exact.msgTopRow);
      expect(g.contentCol).toBe(c.exact.contentCol);
      expect(g.innerWidth).toBe(c.exact.innerWidth);
      expect(g.editorTopRow).toBe(c.exact.editorTopRow);
    });
  }
});

describe("computeSideChatHeight (half vs full)", () => {
  const halfCases: [number, number][] = [
    [5, 6],
    [10, 6],
    [24, 6],
    [40, 14],
    [60, 24],
  ];

  for (const [rows, expected] of halfCases) {
    test(`half: rows=${rows} → ${expected}`, () => {
      expect(computeSideChatHeight(rows, "half")).toBe(expected);
    });
  }

  test("full: fills rows minus chrome", () => {
    expect(computeSideChatHeight(40, "full")).toBe(34);
    expect(computeSideChatHeight(24, "full")).toBe(18);
    expect(computeSideChatHeight(5, "full")).toBe(3);
  });
});

describe("computeOverlayViewport clamp", () => {
  const cases: [number, number, "half" | "full", { topRow: number; height: number }][] = [
    [40, 20, "half", { topRow: 0, height: 20 }],
    [40, 30, "half", { topRow: 0, height: 30 }],
    [40, 30, "full", { topRow: 0, height: 30 }],
    [40, 50, "full", { topRow: 0, height: 40 }],
    [12, 5, "half", { topRow: 0, height: 5 }],
    [12, 20, "half", { topRow: 0, height: 12 }],
    [4, 4, "half", { topRow: 0, height: 4 }],
    [4, 1, "half", { topRow: 0, height: 1 }],
  ];

  for (const [termRows, lastRenderHeight, mode, expected] of cases) {
    test(`rows=${termRows} rendered=${lastRenderHeight} mode=${mode} → ${expected.height}`, () => {
      expect(computeOverlayViewport(termRows, lastRenderHeight, mode)).toEqual(expected);
    });
  }

  test("topRow is always pinned to 0 (edge-to-edge)", () => {
    for (let rows = 2; rows <= 200; rows++) {
      expect(computeOverlayViewport(rows, 1).topRow).toBe(0);
    }
  });
});
