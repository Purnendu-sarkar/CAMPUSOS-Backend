import { seedSuperAdmin } from "./seed";

seedSuperAdmin().then(() => process.exit(0)).catch(() => process.exit(1));
