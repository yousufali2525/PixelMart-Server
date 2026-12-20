# PixelMart Server – Digital Product Marketplace API

REST API for **PixelMart**, a multi-vendor digital product marketplace. It handles authentication, role-based access, products, orders, Stripe payments, private file storage, reviews, coupons, wishlist, dashboards, and AI product recommendations.

## Live Links

- **Live Website:** https://pixel-mart-client.vercel.app
- **Client Repository:** https://github.com/yousufali2525/PixelMart-Client

## Project Purpose

This backend powers the PixelMart marketplace. It lets buyers purchase and download digital products, sellers manage their products and earnings, and admins moderate users, products, orders, payments, and reviews, all with server-side role and ownership checks.

## Key Features

- Authentication with **Better Auth** (email and password, Google) using the MongoDB adapter.
- **Role-based access control** for Admin, Seller, and Buyer. New users are Buyers by default.
- Account status management: blocked users lose access to protected actions.
- **Products:** create, update, archive, and delete with an admin approval workflow (Pending, Approved, Rejected, Archived) and a required rejection reason.
- **Server-side search, filtering, and sorting:** search by name, description, and tags; filter by category, price range, rating, and file type; sort by price, recent, and best selling.
- **Pagination** on list endpoints, returning `total`, `page`, `limit`, and `totalPages`.
- **Stripe Checkout:** payments are created and verified by the server, and a webhook confirms paid orders.
- **Private file storage:** product files are stored in a private Supabase bucket. Only buyers with a paid order can download.
- **Seller applications:** admin approves or rejects, and approval changes the role from Buyer to Seller.
- **Earnings:** 10% platform commission and 90% seller earnings on every paid order.
- **Reviews:** only verified purchasers can review, with one review per product, and admins can remove reviews with a reason.
- **MongoDB aggregation pipelines** for dashboard statistics, plus indexes on frequently queried fields.
- **AI product recommendations** using the Google Gemini API through the backend.
- **Optional features:** wishlist, product comparison (up to 3 products), and a coupon system validated at checkout.

## Tech Stack

- Node.js
- Express.js 5
- TypeScript
- MongoDB
- Better Auth
- Stripe
- Supabase Storage
- Google Gemini API

## NPM Packages

**Dependencies:**
- `@supabase/supabase-js`
- `bcryptjs`
- `better-auth`
- `cookie-parser`
- `cors`
- `dotenv`
- `express`
- `jsonwebtoken`
- `mongodb`
- `mongoose`
- `multer`
- `stripe`
- `zod`

**Development Dependencies:**
- `@types/bcryptjs`
- `@types/cookie-parser`
- `@types/cors`
- `@types/express`
- `@types/jsonwebtoken`
- `@types/multer`
- `@types/node`
- `tsx`
- `typescript`

## Project Structure

```
src/
  config/          database connection
  modules/
    ai/            AI recommendation
    auth/          Better Auth setup
    categories/
    coupons/
    dashboard/     statistics (aggregation)
    health/
    orders/        checkout, payment verification, downloads
    products/      CRUD, upload, private storage
    reviews/
    sellers/       applications, sales, earnings
    users/
    wishlist/
  server.ts
scripts/
  seedCategories.ts
```

Each module follows a modular pattern with `route.ts`, `controller.ts`, and `service.ts`.

## API Overview

All endpoints are prefixed with `/api`.

| Module | Endpoints |
|---|---|
| Health | `GET /health` |
| Auth (Better Auth) | `/auth/*` |
| Products (public) | `GET /products`, `/products/featured`, `/products/trending`, `/products/recent`, `/products/creators`, `/products/:id`, `POST /products/compare` |
| Products (seller) | `POST /products`, `GET /products/seller/mine`, `GET`, `PUT`, `DELETE /products/seller/:id` |
| Products (admin) | `GET /products/admin/all`, `PATCH /products/admin/:id/:action`, `DELETE /products/admin/:id` |
| Categories | `GET /categories` |
| Orders (buyer) | `POST /orders/checkout`, `POST /orders/verify`, `GET /orders/my`, `GET /orders/my/:id`, `GET /orders/downloads`, `GET /orders/download/:productId` |
| Orders (admin) | `GET /orders/admin/all` |
| Reviews | `GET /reviews/latest`, `GET` and `POST /reviews/product/:productId`, `GET /reviews/my`, `PUT` and `DELETE /reviews/:id`, `GET /reviews/admin/all`, `DELETE /reviews/admin/:id` |
| Sellers | `POST /sellers/apply`, `GET /sellers/application`, `GET /sellers/sales`, `GET /sellers/earnings`, `GET /sellers/:id`, `GET /sellers/:id/products` |
| Seller applications (admin) | `GET /sellers/applications`, `PATCH /sellers/applications/:id/:action` |
| Users | `GET` and `PUT /users/me`, `GET /users`, `GET /users/:id`, `PATCH /users/:id/role`, `PATCH /users/:id/block`, `PATCH /users/:id/unblock` |
| Dashboards | `GET /dashboard/buyer`, `/dashboard/seller`, `/dashboard/admin` |
| Wishlist | `GET /wishlist`, `POST` and `DELETE /wishlist/:productId` |
| Coupons | `GET` and `POST /coupons`, `PATCH /coupons/:code/disable` |
| AI | `POST /ai/recommend` |

List endpoints accept query parameters such as `search`, `category`, `minPrice`, `maxPrice`, `rating`, `fileType`, `sort`, `page`, and `limit`.

## Authentication and Authorization

- Authentication is handled by **Better Auth** with the MongoDB adapter.
- Protected routes read the logged-in user and role from the verified session on the server. User IDs and roles sent by the client are never trusted.
- Ownership is checked on the server, for example a seller can only edit their own products and a buyer can only view their own orders.
- Users cannot give themselves the Admin or Seller role. Sellers are created only through admin approval of an application.
- Blocked users cannot use protected actions.

## Payment and Private Downloads

1. The buyer starts checkout. The server calculates the total (discount and coupon included) and creates a Stripe Checkout session.
2. After payment, the server verifies the session with Stripe before marking the order as paid. A Stripe webhook also confirms payments.
3. Only paid orders can download a file. The file is read from a private Supabase bucket and sent through the server. No public file link exists.
4. The storage key is saved in MongoDB, and it is never returned by the public product APIs.

## Installation and Setup

### Prerequisites

- Node.js
- npm
- MongoDB Atlas account
- Stripe account
- Supabase project with a private storage bucket
- Google Gemini API key
- Google OAuth credentials

### 1. Clone and install

```bash
git clone https://github.com/yousufali2525/PixelMart-Server.git
cd PixelMart-Server
npm install
```

### 2. Environment variables

Create a `.env` file in the project root:

```env
PORT=5000
NODE_ENV=development

CLIENT_URL=http://localhost:3000
BETTER_AUTH_URL=http://localhost:3000
BETTER_AUTH_SECRET=your_better_auth_secret

MONGODB_URI=your_mongodb_connection_string
DB_NAME=your_database_name

GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret

STRIPE_SECRET_KEY=your_stripe_secret_key
STRIPE_WEBHOOK_SECRET=your_stripe_webhook_secret

AI_PROVIDER=gemini
AI_API_KEY=your_gemini_api_key
AI_MODEL=gemini-3.5-flash-lite

SUPABASE_URL=your_supabase_project_url
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
SUPABASE_BUCKET=product-files

UPLOAD_DIR=uploads
MAX_FILE_SIZE=20971520
```

Never commit real keys or `.env` files to GitHub. In production, `BETTER_AUTH_URL` is the client domain, because the client proxies `/api` requests to this server.

### 3. Seed categories

```bash
npm run seed:categories
```

### 4. Run

```bash
npm run dev
```

The API runs at `http://localhost:5000`.

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the development server with `tsx watch` |
| `npm run build` | Compile TypeScript to `dist` |
| `npm start` | Start the compiled production server |
| `npm run seed:categories` | Insert the default product categories |

## Deployment

- **Backend:** Render (`npm run build`, then `npm run start`)
- **Database:** MongoDB Atlas
- **File storage:** Supabase Storage
- **Frontend:** Vercel

Production environment variables are configured in the Render dashboard.

## Author

**Yousuf Ali**

- [GitHub](https://github.com/yousufali2525)
- [LinkedIn](https://www.linkedin.com/in/yousufali2525/)

---

© 2026 PixelMart. All Rights Reserved.