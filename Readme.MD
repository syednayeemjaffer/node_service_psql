# Node Auth Service — PostgreSQL, Drizzle ORM, and Express

A small demo backend with user authentication, products, and orders. PostgreSQL stores application data. Drizzle ORM defines the database schema and performs queries. Redis stores refresh-session token hashes.

## 1. Set up Drizzle ORM and PostgreSQL

### Requirements

- Node.js and npm
- PostgreSQL
- Redis

### Install the project dependencies

From this project directory, run:

```bash
npm install
```

The project already lists the required packages:

- `drizzle-orm` provides the ORM used by the app.
- `drizzle-kit` generates and runs schema migrations.
- `pg` is the PostgreSQL driver used by Drizzle.

### Create a PostgreSQL database

Create a database in pgAdmin, for example `ecommerce_auth`, or run this in a PostgreSQL query tool:

```sql
CREATE DATABASE ecommerce_auth;
```

### Configure environment variables

Create a `.env` file in the project root. `.env` is already listed in `.gitignore`; do not commit real passwords or secrets.

```env
PORT=3000
NODE_ENV=development

DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/ecommerce_auth
REDIS_URL=redis://localhost:6379

ACCESS_TOKEN_SECRET=replace_with_a_long_random_secret
ACCESS_TOKEN_TTL=15m
REFRESH_TOKEN_SECRET=replace_with_a_different_long_random_secret
REFRESH_TOKEN_TTL_SECONDS=604800

REGISTRATION_OTP_TTL_SECONDS=600
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-username
SMTP_PASSWORD=your-smtp-password
SMTP_FROM="Auth Demo <your-sender@example.com>"

COOKIE_SECURE=false
COOKIE_SAME_SITE=lax
FRONTEND_ORIGIN=http://localhost:5173
```

Generate each token secret separately:

```bash
openssl rand -base64 32
```

Paste the generated values into the two secret settings. `604800` seconds is seven days. `COOKIE_SECURE=false` is suitable for local HTTP development; use `true` when the API is served over HTTPS. Change `FRONTEND_ORIGIN` to your frontend's origin if it uses a different address.

Configure the SMTP values with the credentials from your email provider. Port `587` normally uses `SMTP_SECURE=false`; port `465` normally uses `SMTP_SECURE=true`. Registration OTPs expire after 10 minutes by default. The API stores only the OTP hash in Redis.

If your PostgreSQL password contains URL-special characters, URL-encode them in `DATABASE_URL`.

### Understand the Drizzle files

- `db/schema.ts` defines the `users`, `products`, and `orders` tables.
- `drizzle.config.ts` tells Drizzle Kit where the schema, migrations, and database URL are.
- `db/index.js` creates a PostgreSQL connection pool and the Drizzle `db` instance used in controllers.
- `drizzle/` contains generated SQL migration files.

The migration flow is code-first: edit `db/schema.ts`, generate a SQL migration, then apply it. This project already includes an initial migration for the three tables.

### Apply the initial database migration

Make sure PostgreSQL is running and `DATABASE_URL` points to the database you created. Then run:

```bash
npm run db:migrate
```

This applies pending SQL migrations. Drizzle also records applied migrations in its `__drizzle_migrations` log table, in the `drizzle` schema by default. That table tracks schema changes; it is not an application data table. [Drizzle migration guide](https://orm.drizzle.team/docs/drizzle-kit-migrate)

In pgAdmin, refresh the database tree. The `public` schema should contain `users`, `products`, and `orders`.

### Update the schema later

After changing `db/schema.ts`, create and apply a migration:

```bash
npm run db:generate -- --name describe_your_change
npm run db:migrate
```

For example:

```bash
npm run db:generate -- --name add_product_category
npm run db:migrate
```

Commit generated migration files with your code so another environment can apply the same database changes. `npm run db:push` is also available for quick local schema syncing, but this project uses generated migrations as its normal workflow.

### Start the backend

Start PostgreSQL and Redis, then run:

```bash
npm run dev
```

The server checks both database connections before listening at `http://localhost:3000`. `GET /health` reports whether the API process is responding.

### Build and start the production app

Create the production bundle and run it with Node.js:

```bash
npm run build
npm start
```

The build bundles the server and local Drizzle schema into `dist/server.js`. The `dist/` folder is generated output and should not be committed.

### Build and run with Docker

Build the production image from this directory:

```bash
docker build -t node_service_psql:v1 .
```

Run it with the environment variables from `.env`. Make sure `DATABASE_URL` and `REDIS_URL` point to services the container can reach:

```bash
docker run -d \
  --name node_service_psql \
  -p 3000:3000 \
  --env-file .env \
  node_service_psql:v1
```

The Docker image runs the built `dist/server.js` and installs production dependencies only. PostgreSQL and Redis must be running separately; inside Docker, `localhost` refers to the API container, so use the database/cache container names or reachable host addresses in their URLs.

## 2. API request guide

Use `http://localhost:3000` as the base URL. For JSON request bodies, set `Content-Type: application/json`.

### Authentication

#### Register

Registration has two requests. First, ask the server to email a verification code:

`POST /api/auth/request-registration-otp`

```json
{
  "email": "nayeem@example.com"
}
```

Then provide the six-digit code from the email when registering:

`POST /api/auth/register`

```json
{
  "name": "Nayeem",
  "address": "12 Sample Street",
  "email": "nayeem@example.com",
  "password": "a-long-demo-password",
  "otp": "123456"
}
```

Passwords must be at least 12 characters. The verification code is one-time use and expires according to `REGISTRATION_OTP_TTL_SECONDS`. On success, the response confirms account creation; log in afterward to receive tokens.

#### Log in

`POST /api/auth/login`

```json
{
  "email": "nayeem@example.com",
  "password": "a-long-demo-password"
}
```

The response contains an `accessToken`. The `refreshToken` is set as an HttpOnly cookie, so frontend JavaScript cannot read it. Keep the access token for authorized requests.

#### Get the current user

`GET /api/auth/me`

Send this header:

```text
Authorization: Bearer <accessToken>
```

#### Refresh the access token

`POST /api/auth/refresh`

The client must send the refresh-token cookie. In a browser `fetch` request, include `credentials: "include"`; in Axios, use `withCredentials: true`. The response returns a new access token and sets a rotated refresh cookie.

#### Log out

`POST /api/auth/logout`

Send the refresh-token cookie. The server removes its Redis session and clears the cookie.

OTP requests, registration, and login share a limit of 10 requests per IP address in a 15-minute window.

### Products

Product browsing is public. Product creation, update, and deletion require an admin access token.

#### List products

`GET /api/products`

#### Get one product

`GET /api/products/<product-id>`

#### Create a product (admin)

`POST /api/products`

Header: `Authorization: Bearer <adminAccessToken>`

```json
{
  "name": "Demo Backpack",
  "description": "A sample product",
  "price": "49.99",
  "stock": 10
}
```

#### Update a product (admin)

`PATCH /api/products/<product-id>`

Header: `Authorization: Bearer <adminAccessToken>`

Send only the fields to update:

```json
{
  "price": "44.99",
  "stock": 8
}
```

#### Delete a product (admin)

`DELETE /api/products/<product-id>`

Header: `Authorization: Bearer <adminAccessToken>`

To give a demo account the admin role, update it manually in pgAdmin, then log in or refresh its token so the token includes the updated role:

```sql
UPDATE users
SET role = 'admin'
WHERE email = 'nayeem@example.com';
```

### Orders

All order routes require an access token. A user can view and cancel only their own orders.

#### Place an order

`POST /api/orders`

Header: `Authorization: Bearer <accessToken>`

```json
{
  "productId": "<product-id>",
  "quantity": 2
}
```

The server checks stock, reduces it, and creates the order in one PostgreSQL transaction. If there is not enough stock, the request returns a conflict and no order is created.

#### List your orders

`GET /api/orders`

Header: `Authorization: Bearer <accessToken>`

#### Cancel an order

`PATCH /api/orders/<order-id>/cancel`

Header: `Authorization: Bearer <accessToken>`

Only orders with status `placed` can be cancelled. Cancelling restores the product stock.

## Notes

- `401 Unauthorized` means authentication is missing, invalid, or expired. Refresh the access token if it has expired.
- `403 Forbidden` means the user is authenticated but does not have permission for that operation.
- Redis stores refresh-token hashes with an expiry; PostgreSQL stores users, products, and orders.
- This is a learning/demo project. It does not process payments.
