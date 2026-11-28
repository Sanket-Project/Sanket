import { expect, it } from "vitest";
import { isCatchAll, styleNoun } from "@/utils/catalog";

it("calls a product family a style in fashion and a product group elsewhere", () => {
  expect(styleNoun("fashion")).toBe("style");
  expect(styleNoun("fashion", true)).toBe("styles");
  expect(styleNoun("hardware")).toBe("product group");
  expect(styleNoun("pharma", true)).toBe("product groups");
});

it("recognises the Imported items holding product", () => {
  expect(isCatchAll({ external_id: "__imported__" })).toBe(true);
  expect(isCatchAll({ external_id: "style:kora tee" })).toBe(false);
  expect(isCatchAll({ external_id: null })).toBe(false);
});
