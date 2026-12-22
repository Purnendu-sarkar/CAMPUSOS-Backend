import { describe, expect, it } from "vitest";
import { originIsAllowedFor } from "./originPolicy";

describe("origin check", () => {
	it("requires an exact configured origin", () => {
		expect(originIsAllowedFor("http://localhost:3000.evil.example", ["http://localhost:3000"])).toBe(false);
		expect(originIsAllowedFor("http://localhost:3000/path", ["http://localhost:3000"])).toBe(true);
		expect(originIsAllowedFor(undefined, ["http://localhost:3000"])).toBe(false);
	});
});
