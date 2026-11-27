# CampusOS — Backend

REST API for **CampusOS** ("One Platform. Your Entire Campus Life.") — a centralized university management & campus ecosystem platform.

**Stack:** Node.js · Express 5 · TypeScript · Prisma 7 · PostgreSQL · Redis · BullMQ · JWT auth

## Prerequisites

| Tool           | Version | Check with |
| -------------- | ------- | ---------- |
| **Node.js**    | 20+     | `node -v`  |
| **PostgreSQL** | 14+     | `psql -V`  |
| **Redis**      | 7+      | `redis-cli ping` |

## Getting started

**1. Install dependencies**

```bash
npm install
```

**2. Set up your environment file**

```bash
cp .env.example .env
```

Open `.env` and configure `DATABASE_URL`, JWT secrets, Redis, SMTP, Cloudinary, Google OAuth, and Super Admin values:

```
DATABASE_URL="postgresql://YOUR_USERNAME:YOUR_PASSWORD@localhost:5432/campusos?schema=public"
```

**3. Generate the Prisma client & run migrations**

```bash
npm run db:generate
npm run db:migrate
```

**4. Start the server**

```bash
npm run dev
```

Confirm it's up:

```bash
curl http://localhost:5000/
# {"success":true,"message":"Welcome to CampusOS Backend"}
```

## Scripts

```bash
npm run dev          # Start server with auto-reload (tsx watch)
npm run build        # Typecheck and emit to dist/
npm run start        # Run server via tsx
npm run db:generate  # Generate Prisma client
npm run db:migrate   # Run Prisma migrations
npm run db:push      # Push schema to DB
npm run db:studio    # Open Prisma Studio
```
