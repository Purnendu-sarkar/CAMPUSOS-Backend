export const originIsAllowedFor = (source: string | undefined, allowedOrigins: readonly string[]) => {
	if (!source) return true;
	try {
		return allowedOrigins.includes(new URL(source).origin);
	} catch {
		return false;
	}
};
