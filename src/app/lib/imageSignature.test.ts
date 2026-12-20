import { describe, expect, it } from "vitest";
import { hasSupportedImageSignature } from "./imageSignature";

describe("profile image signatures", () => {
	it("accepts matching JPEG, PNG and WebP signatures", () => {
		expect(hasSupportedImageSignature(Buffer.from([0xff, 0xd8, 0xff]), "image/jpeg")).toBe(true);
		expect(hasSupportedImageSignature(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png")).toBe(true);
		expect(hasSupportedImageSignature(Buffer.from("RIFFxxxxWEBP"), "image/webp")).toBe(true);
	});
	it("rejects fake signatures", () => {
		expect(hasSupportedImageSignature(Buffer.from("not-an-image"), "image/png")).toBe(false);
		expect(hasSupportedImageSignature(Buffer.from("RIFFxxxxPNG!"), "image/webp")).toBe(false);
	});
});
