export const originIsAllowedFor = (source: string | undefined, allowedOrigins: readonly string[]) => {
	if (!source) return false;
	try {
		return allowedOrigins.includes(new URL(source).origin);
	} catch {
		return false;
	}
};
