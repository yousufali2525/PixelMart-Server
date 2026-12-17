# PixelMart Server

## Project Name
PixelMart - Digital Product Marketplace (Backend)

## Purpose
Express + TypeScript + MongoDB API for PixelMart. It handles authentication integration, user and seller management, product moderation, Stripe checkout and payment verification, protected digital downloads, reviews, dashboards, and AI-powered product recommendations.

## Live URL
- Server: Set this to the deployed backend URL from your hosting dashboard
- Client: configured with `CLIENT_URL`

## Key Features
- Better Auth session verification in Express with role-based access control (`admin`, `seller`, `buyer`)
- Secure user profile and admin user management (role change, block/unblock, last-admin protection)
- Seller application workflow (pending/approved/rejected) with automatic role promotion on approval
- Product CRUD for sellers with ownership checks, moderation workflow, and private file storage
- Public product catalog with search, filters, sorting, and pagination
- Stripe checkout, backend payment verification, webhook handling, and paid-order-only downloads
- Buyer reviews with purchase/ownership checks and admin moderation
- Buyer, seller, and admin dashboard stats using MongoDB aggregation pipelines
- AI recommendation endpoint with graceful failure handling
- MongoDB indexes for frequent queries, including product text search

## npm Packages
- Runtime: express, better-auth, mongodb, stripe, cors, cookie-parser, dotenv, multer, zod, bcryptjs, jsonwebtoken
- Dev: typescript, tsx, @types/node, @types/express, @types/cors, @types/cookie-parser, @types/multer, @types/jsonwebtoken, @types/bcryptjs

## How Better Auth Is Verified in Express
1. Better Auth is mounted in Express at `/api/auth/*` using `toNodeHandler(getAuth())`.
2. Protected routes use reusable middleware (`verifyToken`, `verifyAdmin`, `verifySeller`, `verifyBuyer`).
3. The middleware reads the incoming request headers with `fromNodeHeaders(req.headers)` and resolves the session using `auth.api.getSession(...)` with `disableCookieCache: true`.
4. The middleware extracts the session user id from the verified Better Auth session (not from client-sent role/userId).
5. It loads the user from MongoDB, rejects missing/invalid/expired sessions with `401`, rejects blocked users or wrong roles with `403`, and attaches the verified identity (`id`, `role`, `status`) to `req.user`.

## Environment Variables
See `.env.example` for required variable names. Configure real values in your hosting dashboard or local `.env` (do not commit secrets).

## Scripts
- `npm run dev` - start development server
- `npm run build` - type-check and compile TypeScript
- `npm start` - run compiled server
