# PixelMart Server – Digital Product Marketplace API

REST API for **PixelMart**, a multi-vendor digital product marketplace. It handles authentication, role-based access control, product management, orders, Stripe payments, private digital file storage, reviews, coupons, wishlist, dashboards, and AI-powered product recommendations.

## Live Links

- **Live Website:** https://pixel-mart-client.vercel.app
- **Live Backend API:** https://pixelmart-server.onrender.com
- **Backend Health Check:** https://pixelmart-server.onrender.com/api/health
- **Client Repository:** https://github.com/yousufali2525/PixelMart-Client
- **Server Repository:** https://github.com/yousufali2525/PixelMart-Server

## Project Purpose

PixelMart is a digital product marketplace where buyers can purchase and download digital products, sellers can manage their products and earnings, and administrators can manage users, seller applications, products, orders, payments, and reviews.

This backend provides secure REST APIs with server-side authentication, role-based authorization, ownership validation, payment verification, and private file access.

## Key Features

- **Authentication:** Better Auth with email/password authentication and Google OAuth using the MongoDB adapter.
- **Role-Based Access Control:** Three roles: Admin, Seller, and Buyer. New users are assigned the Buyer role by default.
- **JWT Authentication:** Verified JWT Bearer token authentication and Better Auth session authentication.
- **Account Management:** Admins can manage user roles and block or unblock accounts.
- **Product Management:** Sellers can create, update, archive, and manage their products.
- **Product Moderation:** Admins can approve, reject, or manage products with moderation status and rejection reasons.
- **Server-Side Search:** Search products by name, description, and tags.
- **Filtering:** Filter products by category, price range, rating, and file type.
- **Sorting:** Sort products by price, recent additions, and best-selling performance.
- **Pagination:** List APIs provide pagination information, including total, page, limit, and totalPages.
- **Stripe Payments:** Server-created Stripe Checkout sessions, payment verification, and webhook handling.
- **Private File Storage:** Digital product files are stored privately using MongoDB GridFS.
- **Secure Downloads:** Only eligible buyers with paid orders can download purchased products.
- **Seller Applications:** Buyers can apply to become sellers. Admin approval grants Seller access.
- **Seller Earnings:** Automatic 10% platform commission and 90% seller earnings on paid orders.
- **Reviews:** Only verified purchasers can review products, with one review per product per buyer.
- **Admin Review Moderation:** Admins can remove reviews with a reason.
- **Dashboard Statistics:** MongoDB aggregation pipelines power buyer, seller, and admin dashboard statistics.
- **Database Indexing:** MongoDB indexes optimize frequently queried fields.
- **AI Recommendations:** Google Gemini API integration through the Express backend.
- **Additional Features:** Wishlist, product comparison (up to three products), and coupon validation during checkout.

## Technology Stack

- Node.js
- Express.js 5
- TypeScript
- MongoDB
- MongoDB GridFS
- Mongoose
- Better Auth
- JWT
- Stripe
- Google Gemini API

## NPM Packages

### Dependencies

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

### Development Dependencies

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

```text
server/
├── scripts/
│   ├── lib/
│   ├── migrateIndexes.ts
│   └── seedCategories.ts
├── src/
│   ├── config/
│   ├── constants/
│   ├── helpers/
│   ├── interfaces/
│   ├── middlewares/
│   ├── modules/
│   │   ├── ai/
│   │   ├── auth/
│   │   ├── categories/
│   │   ├── coupons/
│   │   ├── dashboard/
│   │   ├── health/
│   │   ├── orders/
│   │   ├── payments/
│   │   ├── products/
│   │   ├── recommendations/
│   │   ├── reviews/
│   │   ├── sellers/
│   │   ├── users/
│   │   └── wishlist/
│   ├── routes/
│   ├── services/
│   ├── types/
│   ├── utils/
│   └── server.ts
├── tests/
│   └── jwt-auth.test.ts
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
├── tsconfig.json
└── README.md
```

The backend follows a modular architecture. Feature modules organize related API functionality, while shared configuration, middleware, routes, services, types, and utilities keep the application maintainable.

## API Overview

All application API endpoints use the `/api` prefix.

| Module | Main Endpoints |
|---|---|
| Health | `GET /api/health` |
| Authentication | `/api/auth/*` |
| Products | `/api/products` |
| Featured Products | `/api/products/featured` |
| Trending Products | `/api/products/trending` |
| Recently Added Products | `/api/products/recent` |
| Product Creators | `/api/products/creators` |
| Product Details | `/api/products/:id` |
| Product Comparison | `/api/products/compare` |
| Seller Products | `/api/products/seller/mine` |
| Admin Products | `/api/products/admin/all` |
| Categories | `/api/categories` |
| Buyer Orders | `/api/orders` |
| Reviews | `/api/reviews` |
| Sellers | `/api/sellers` |
| Users | `/api/users` |
| Dashboards | `/api/dashboard` |
| Wishlist | `/api/wishlist` |
| Coupons | `/api/coupons` |
| AI Recommendations | `/api/ai/recommend` |

List endpoints support relevant query parameters such as:

- `search`
- `category`
- `minPrice`
- `maxPrice`
- `rating`
- `fileType`
- `sort`
- `page`
- `limit`

## Authentication and Authorization

- Better Auth manages authentication using the MongoDB adapter.
- Email/password authentication and Google OAuth are supported.
- Protected routes support Better Auth session authentication and verified JWT Bearer authentication.
- JWT tokens are verified on the server before protected access is granted.
- User information, role, and account status are validated on the server.
- Client-provided user IDs and roles are not trusted.
- Role-based middleware restricts access to Admin, Seller, and Buyer routes.
- Ownership checks prevent sellers from modifying other sellers' products and buyers from accessing other buyers' orders.
- Seller access is granted through administrator approval of seller applications.
- Blocked accounts cannot perform protected actions.

## Payment and Private File Downloads

1. Buyers select products and start checkout.
2. The backend calculates the order total, including applicable discounts and coupons.
3. The backend creates a Stripe Checkout session.
4. Payment status is verified with Stripe before an order is marked as paid.
5. Stripe webhooks confirm payment events.
6. Purchased product files are stored privately using MongoDB GridFS.
7. Only eligible buyers with paid orders can download purchased files through protected backend endpoints.
8. Private storage keys are not exposed through public product APIs.

## Installation and Setup

### Prerequisites

- Node.js
- npm
- MongoDB Atlas account
- Stripe account
- Google OAuth credentials
- Google Gemini API key

### 1. Clone the Repository

```bash
git clone https://github.com/yousufali2525/PixelMart-Server.git
cd PixelMart-Server
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the project root using `.env.example` as a reference.

```env
# Server
NODE_ENV=development
PORT=5000

# Frontend
CLIENT_URL=http://localhost:3000

# MongoDB
MONGODB_URI=your_mongodb_connection_string
DB_NAME=pixelmart

# Better Auth
BETTER_AUTH_SECRET=your_better_auth_secret
BETTER_AUTH_URL=http://localhost:5000

# Google OAuth
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret

# JWT
JWT_SECRET=your_jwt_secret
JWT_EXPIRES_IN=your_jwt_expiration

# Stripe Payment
STRIPE_SECRET_KEY=your_stripe_secret_key
STRIPE_WEBHOOK_SECRET=your_stripe_webhook_secret

# AI Recommendation
AI_PROVIDER=gemini
AI_API_KEY=your_gemini_api_key
AI_MODEL=your_gemini_model

# Private File Upload
UPLOAD_DIR=uploads
MAX_FILE_SIZE=your_max_file_size

# Admin Account
ADMIN_EMAIL=your_admin_email
ADMIN_PASSWORD=your_secure_admin_password

# Supabase (if required by configured integrations)
SUPABASE_URL=your_supabase_project_url
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
SUPABASE_BUCKET=your_supabase_bucket
```

**Important:**

- Never commit `.env` files or real API credentials to GitHub.
- Configure production environment variables securely in the Render dashboard.
- Use the correct production URLs and OAuth callback configuration when deploying.
- Keep database credentials, authentication secrets, Stripe keys, and AI API keys private.
- Private product downloads use MongoDB GridFS.

### 4. Seed Categories

```bash
npm run seed:categories
```

### 5. Start Development Server

```bash
npm run dev
```

The backend runs at:

```text
http://localhost:5000
```

Health endpoint:

```text
http://localhost:5000/api/health
```

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the development server using tsx watch |
| `npm run build` | Compile TypeScript into the dist directory |
| `npm start` | Start the compiled production server |
| `npm run seed:categories` | Insert default product categories |
| `npm test` | Run JWT authentication and authorization tests |
| `npm run migrate:indexes` | Run the MongoDB index migration script |

## Testing

The backend includes automated JWT authentication and authorization tests.

Run the tests:

```bash
npm test
```

The tests cover:

- Valid JWT authentication
- Better Auth session authentication
- Tampered JWT rejection
- Expired JWT rejection
- Missing user rejection
- Blocked account rejection
- Missing credentials
- Admin, Seller, and Buyer role-based access control

## Database Indexing

MongoDB indexes are configured through the backend index configuration.

The migration script ensures required indexes exist and removes selected obsolete indexes after checking their definitions.

Run the migration manually when required:

```bash
npm run migrate:indexes
```

The migration is not automatically executed by the normal server startup command.

## Deployment

| Service | Platform |
|---|---|
| Frontend | Vercel |
| Backend API | Render |
| Database | MongoDB Atlas |
| Private File Storage | MongoDB GridFS |
| Payment Gateway | Stripe |
| AI Recommendations | Google Gemini |

Backend deployment commands:

```bash
npm run build
npm start
```

Production environment variables are configured in the Render dashboard.

## Author

**Yousuf Ali**

- GitHub: https://github.com/yousufali2525
- LinkedIn: https://www.linkedin.com/in/yousufali2525/

---

© 2026 PixelMart. All Rights Reserved.