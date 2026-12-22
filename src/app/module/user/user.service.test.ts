import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	uploadStream: vi.fn(),
	destroy: vi.fn(),
	findUnique: vi.fn(),
	update: vi.fn(),
}));

vi.mock("../../lib/cloudinary", () => ({ cloudinary: { uploader: { upload_stream: mocks.uploadStream, destroy: mocks.destroy } } }));
vi.mock("../../lib/prisma", () => ({ prisma: { user: { findUnique: mocks.findUnique, update: mocks.update } } }));

import { UserServices } from "./user.service";

describe("profile image Cloudinary lifecycle", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.findUnique.mockResolvedValue({ imagePublicId: "old-id", imageUrl: "https://old.example/image.jpg" });
		mocks.update.mockResolvedValue({ id: "user-1", name: "User", email: "user@example.com", imageUrl: "https://new.example/image.jpg", imagePublicId: "new-id" });
		mocks.uploadStream.mockImplementation((_options, callback) => ({ end: () => callback(null, { secure_url: "https://new.example/image.jpg", public_id: "new-id" }) }));
		mocks.destroy.mockResolvedValue({ result: "ok" });
	});

	it("updates the DB and removes the previous image after a successful replacement", async () => {
		await UserServices.uploadProfileImage(Buffer.from("png"), "user-1");
		expect(mocks.update).toHaveBeenCalled();
		expect(mocks.destroy).toHaveBeenCalledWith("old-id");
	});

	it("removes the new Cloudinary asset when the DB update fails", async () => {
		mocks.update.mockRejectedValue(new Error("database unavailable"));
		await expect(UserServices.uploadProfileImage(Buffer.from("png"), "user-1")).rejects.toThrow("database unavailable");
		expect(mocks.destroy).toHaveBeenCalledWith("new-id");
		expect(mocks.destroy).not.toHaveBeenCalledWith("old-id");
	});

	it("propagates an upload failure without attempting DB cleanup", async () => {
		mocks.uploadStream.mockImplementation((_options, callback) => ({ end: () => callback(new Error("cloudinary unavailable")) }));
		await expect(UserServices.uploadProfileImage(Buffer.from("png"), "user-1")).rejects.toThrow("cloudinary unavailable");
		expect(mocks.update).not.toHaveBeenCalled();
	});
});
