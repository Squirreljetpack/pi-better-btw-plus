import { describe, expect, test } from "bun:test";
import { emitOsc52 } from "../srcs/clipboard-copy.ts";

describe("emitOsc52", () => {
  test("emits bare OSC 52 sequence when STY is unset", () => {
    const prevSty = process.env.STY;
    delete process.env.STY;
    const written: string[] = [];
    try {
      const ok = emitOsc52("hello", (s) => written.push(s));
      expect(ok).toBe(true);
      expect(written).toEqual([`\x1b]52;c;${Buffer.from("hello").toString("base64")}\x07`]);
    } finally {
      if (prevSty !== undefined) process.env.STY = prevSty;
    }
  });

  test("wraps OSC 52 in DCS passthrough when STY is set (GNU screen)", () => {
    const prevSty = process.env.STY;
    process.env.STY = "1234.pts-0";
    const written: string[] = [];
    try {
      const ok = emitOsc52("hello", (s) => written.push(s));
      expect(ok).toBe(true);
      const b64 = Buffer.from("hello").toString("base64");
      expect(written).toEqual([`\x1bP\x1b]52;c;${b64}\x07\x1b\\`]);
    } finally {
      if (prevSty === undefined) delete process.env.STY;
      else process.env.STY = prevSty;
    }
  });

  test("returns false when base64 payload exceeds 100,000 bytes", () => {
    const written: string[] = [];
    const oversized = "a".repeat(80_000);
    const ok = emitOsc52(oversized, (s) => written.push(s));
    expect(ok).toBe(false);
    expect(written).toEqual([]);
  });
});
