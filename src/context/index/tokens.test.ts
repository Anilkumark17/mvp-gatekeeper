import { describe, expect, it } from "vitest";
import { termsFromText, tokenize } from "./tokens.js";

describe("tokenize", () => {
  it.each([
    ["loginHandler", ["login", "handler"]],
    ["user_service.findByEmail", ["user", "service", "find", "by", "email"]],
    ["/api/sign-in", ["api", "sign", "in"]],
    ["Users", ["user"]],
    ["class", ["class"]],
  ])("splits %s", (input, expected) => {
    expect(tokenize(input)).toEqual(expected);
  });

  it("removes stopwords, including ones changed by stemming", () => {
    expect(termsFromText("Add this to the login of users")).toEqual(["login", "user"]);
  });
});
