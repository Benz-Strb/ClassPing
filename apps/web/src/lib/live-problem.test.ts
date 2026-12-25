import { expect, it } from "vitest";
import { liveProblem } from "./live-problem";

it.each([
  ["Error: stream not found, retrying in some seconds", "กล้องยังไม่ส่งภาพมา"],
  ["TypeError: Failed to fetch, retrying in some seconds", "ต่อเซิร์ฟเวอร์วิดีโอไม่ได้"],
  ["TypeError: NetworkError when attempting to fetch resource.", "ต่อเซิร์ฟเวอร์วิดีโอไม่ได้"],
  ["TypeError: Load failed", "ต่อเซิร์ฟเวอร์วิดีโอไม่ได้"],
  ["peer connection closed, retrying in some seconds", "ภาพหลุด"],
])("%s", (error, message) => {
  expect(liveProblem(error)).toBe(message);
});
