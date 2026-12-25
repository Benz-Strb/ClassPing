import { expect, it } from "vitest";
import { reach } from "./login-drop";

it("วงแตกออกคลุมถึงมุมไกลสุด", () => {
  expect(reach({ x: 0, y: 0 }, 300, 400)).toBe(500);
  expect(reach({ x: 300, y: 400 }, 300, 400)).toBe(500);
});
