import { createClient } from "redis";
import config from "../config";

const redisUrl = config.redis_url?.trim();
const useTls =
	!!redisUrl &&
	(redisUrl.startsWith("rediss://") || redisUrl.includes(".upstash.io"));

const normalizedUrl =
	useTls && redisUrl?.startsWith("redis://")
		? redisUrl.replace(/^redis:\/\//, "rediss://")
		: redisUrl;

export const redisClient = normalizedUrl
	? createClient({
			url: normalizedUrl,
		})
	: createClient({
			username: config.redis_user || "default",
			password: config.redis_password || undefined,
			socket: {
				host: config.redis_host || "localhost",
				port: Number(config.redis_port) || 6379,
			},
		});

redisClient.on("error", (err) => {
	console.error("Redis Client Error:", err.message);
});
