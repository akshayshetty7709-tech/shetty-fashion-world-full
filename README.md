# Shetty Fashion World - backend

Online store for clothes, accessories and footwear (men, women, kids, unisex).
A store website (nginx), six Node.js (Express) microservices and PostgreSQL. Each of the seven apps is its own Docker image pushed to Harbor.

| Service | Port | What it does | Database |
|---|---|---|---|
| frontend | 80 | The store website (nginx). It calls the API through its own `/api` path, so no CORS setup is needed | none |
| api-gateway | 3000 | API entry point: login check, admin protection, CORS, `/health/all` | none |
| user-service | 3001 | Customers, addresses, OTP login (issues the JWT) | `users_db` |
| order-service | 3002 | Checkout, order tracking, cancellation | `orders_db` |
| product-service | 3003 | Catalog (42 seed products), search, filters, stock | `products_db` |
| cart-service | 3004 | Cart, live pricing, coupons, shipping | `carts_db` |
| payment-service | 3005 | Credit card, debit card, UPI, pay on delivery | `payments_db` |
| postgres | - | One PostgreSQL server, one database per service, data kept in the `pgdata` volume | |

Only the website (80) and the gateway (3000) are published. The other services and the database are reachable only inside the compose network.

## Configuration (the `.env` file)

Locally: `cp .env.example .env`. On the server, your Jenkins file credential `backend-sample` must contain the same lines
(the pipeline copies it to the server as `.env`). Deploy stops with a clear message if `POSTGRES_PASSWORD` or `JWT_SECRET` is missing.

| Variable | Needed | Meaning |
|---|---|---|
| `POSTGRES_PASSWORD` | yes | Database password (letters and numbers only) |
| `JWT_SECRET` | yes | Secret that signs login tokens. Generate: `openssl rand -hex 32` |
| `ADMIN_API_KEY` | for admin calls | Sent as header `x-admin-key` |
| `OTP_DEV_MODE` | no (default `true`) | `true`: OTP is printed in the user-service log and returned as `devOtp`. Set `false` in production and add an SMS provider in `user-service/index.js` (`sendOtp`) |
| `CORS_ORIGIN` | no | Other websites allowed to call the API directly (default: any). The store website does not need it |
| `FRONTEND_PORT` | no (default `80`) | Port where the store website is published |

## Run locally

    cp .env.example .env
    docker compose up --build
    curl localhost:3000/health/all

Then open **http://localhost** in your browser for the store. (If port 80 is busy, put `FRONTEND_PORT=8080` in `.env` and open http://localhost:8080.)

## Login (OTP -> token)

A JWT is a signed "login pass". The customer proves their phone number once with an OTP, gets a token,
and sends it with every later request. It is valid for 24 hours.

    API=http://localhost:3000

    # 1. ask for an OTP (in dev mode the reply contains "devOtp")
    curl -X POST $API/auth/request-otp -H 'Content-Type: application/json' -d '{"phone":"9876543210"}'

    # 2. verify it -> returns "token". A new phone number creates the account (optional name, email)
    curl -X POST $API/auth/verify-otp -H 'Content-Type: application/json' \
         -d '{"phone":"9876543210","otp":"123456"}'

    # 3. send the token on every request
    curl $API/cart/1 -H "Authorization: Bearer <token>"

Sample customers: phone `9876543210` (user 1) and `9123456780` (user 2).
OTP rules: valid 5 minutes, one resend per 30 seconds, 5 wrong tries lock the OTP.

## The website

Open the server address in a browser (`http://52.66.201.222`). It is a plain HTML/CSS/JavaScript site in `frontend/public`
(no build step), served by nginx. nginx forwards everything under `/api/` to the gateway.

| Page | What the customer can do |
|---|---|
| Home / shop | Browse by Clothing, Accessories, Footwear, Men, Women, Kids; filter by type; sort; search; pages of 12 |
| Product | See price, discount and stock; choose a size and quantity; add to cart |
| Log in | Mobile number, then the one-time code. A new number creates the account. In test mode the code is shown on screen |
| Cart | Change quantity, remove items, apply a coupon, see savings and delivery charge |
| Checkout | Pick or add a delivery address, pay by credit card, debit card, UPI or on delivery |
| My orders | Order history, progress tracker, cancel before shipping (online payments are refunded) |

To try it quickly: log in with `9876543210` (sample customer), add something to the cart and check out with UPI `ananya@okaxis`.
The page works on phones and follows the device's light or dark setting.

Changing the site: edit the files in `frontend/public` (`index.html`, `styles.css`, `app.js`). Products without a photo show a coloured icon tile; as soon as a photo is added, it replaces the tile (see "Product photos").

## Product photos

The project ships **without photos** (I cannot download or create real clothing photos). You add them yourself with the photo manager:

1. Open `http://<server>/admin.html` and enter your `ADMIN_API_KEY` (from `.env`).
2. **One product:** click "Add photos" on its card and pick one or more files. The first photo is the main one ("Make main" changes it, "Delete" removes one).
3. **Many at once:** click "Upload many photos". Name each file after the product number shown on the card: `12.jpg` is photo 1 of product 12, `12-2.jpg` is photo 2, `12-3.jpg` photo 3. Files that do not match a product are listed as skipped.
4. Filter "only products without photos" shows what is still missing.

Good to know:
- Use your own photos or free-licence stock (for example Unsplash or Pexels; check each licence). Do not copy photos from other shops.
- Best shape is portrait 4:5 (for example 800 x 1000). JPEG, PNG and WebP work; at most 6 photos per product.
- Your browser shrinks big photos to 1000 px wide before upload, so phone photos are fine.
- Photos are stored in PostgreSQL, so `pg_dumpall` backups include them and no extra volume or Jenkins change is needed.
- `admin.html` is public but useless without the key. To hide it completely, restrict `location = /admin.html` to your office IP in `frontend/nginx.conf`.

## API (through the gateway)

No login needed: `GET /`, `GET /health/all`, `GET /categories`, `GET /products...`, `GET /payments/methods`, `/auth/*`.
Everything else needs `Authorization: Bearer <token>`. A customer can only see their own cart, profile and orders.

| Method & path | Purpose |
|---|---|
| `GET /products?category=&type=&gender=&brand=&minPrice=&maxPrice=&q=&sort=&page=&limit=` | Browse / search. `sort`: `price_asc`, `price_desc`, `discount`, `rating` |
| `GET /products/:id`, `GET /categories` | Product detail, category tree |
| `GET` / `PATCH /users/:id` | Own profile |
| `GET` / `POST /users/:id/addresses`, `DELETE /users/:id/addresses/:addressId` | Delivery addresses |
| `GET /cart/:userId` | Cart with live prices and totals |
| `POST /cart/:userId/items` | `{productId, size, quantity}` |
| `PATCH` / `DELETE /cart/:userId/items/:itemId` | Change quantity / remove |
| `POST` / `DELETE /cart/:userId/coupon` | `{code}`: `WELCOME10`, `FESTIVE20` |
| `POST /orders` | Checkout (the order is always placed for the logged-in customer) |
| `GET /orders` / `GET /orders/:id` | Own order history / tracking |
| `POST /orders/:id/cancel` | Cancel before shipping (online payments are refunded) |

Shipping is Rs 79 below Rs 999 (free above). Pay on Delivery is limited to Rs 50,000.

## Admin endpoints (header `x-admin-key: <ADMIN_API_KEY>`)

`GET`/`POST /users`, `POST /products`, `POST /products/:id/reserve|release`,
`PATCH /orders/:id/status` (`SHIPPED` -> `OUT_FOR_DELIVERY` -> `DELIVERED`; delivering a COD order records the cash as collected),
`POST /products/:id/images` (raw JPEG/PNG/WebP body), `DELETE /images/:id`, `POST /images/:id/main`, `GET /admin/check`
(`GET /images/:id` is public),
and everything under `/payments` except `/payments/methods`.

## Checkout examples

    # Pay by UPI
    curl -X POST $API/orders -H "Authorization: Bearer <token>" -H 'Content-Type: application/json' -d '{
      "addressId":1, "payment":{"method":"UPI","details":{"vpa":"ananya@okaxis"}}}'

    # Pay by card (CREDIT_CARD or DEBIT_CARD)
    ... "payment":{"method":"DEBIT_CARD","details":{"cardNumber":"4111 1111 1111 1111",
        "expiryMonth":12,"expiryYear":2030,"cvv":"123","nameOnCard":"Ananya Rao"}}

    # Pay on delivery
    ... "payment":{"method":"COD"}

### Test payment behaviour (simulated gateway)

| Input | Result |
|---|---|
| Card `4111 1111 1111 1111` | Paid |
| Card ending `0002` | Declined by issuer (HTTP 402) |
| Card ending `9995` | Insufficient funds (HTTP 402) |
| UPI `name@okaxis` | Paid |
| UPI starting with `fail` | Declined (HTTP 402) |
| COD | Order confirmed, payment `COD_PENDING` until delivered |

A declined payment releases the reserved stock and the order is kept as `PAYMENT_FAILED`.
Invalid details (bad card number, wrong UPI ID) are rejected with HTTP 400 and no order is kept.

## Database notes

- Tables are created automatically on first start; the catalog and the two sample customers are seeded once.
- `db/init.sql` (creates the five databases) only runs when the `pgdata` volume is empty. To start from scratch: `docker compose down -v` (this deletes all data).
- Backup: `docker compose exec postgres pg_dumpall -U sfw > backup.sql`
- Stock changes are single atomic SQL updates, so two customers can never buy the last item at the same time, and an order can never have two live payments.

## Step-by-step: first deployment (Jenkins -> Harbor -> server)

Do these once, in order. Server = `52.66.201.222` (user `ubuntu`), as used in the Jenkinsfile.

**A. Deploy server**
1. Install Docker with the compose plugin: `docker --version` and `docker compose version` must both work.
2. Let the `ubuntu` user run Docker: `sudo usermod -aG docker ubuntu`, then log out and in again.
3. AWS security group: open port **80** (the website). Open **3000** only if you also want to call the API directly. Keep 5432 (database) closed.
4. If Harbor uses plain HTTP, add it to Docker: create `/etc/docker/daemon.json` with
   `{ "insecure-registries": ["52.66.201.222"] }` and run `sudo systemctl restart docker`.
5. Make sure the server can reach the internet (it pulls `postgres:16-alpine` and `node:20-alpine` once).

**B. Harbor**
1. Log in to Harbor -> Projects -> New Project -> name **`shetty-fashion-world`**.
2. Use an account that can push to it (or create a robot account) and note the username and password.

**C. SonarQube**
1. Create a token (My Account -> Security) for Jenkins.
2. Administration -> Configuration -> Webhooks -> Create: URL `<JENKINS_URL>/sonarqube-webhook/`.

**D. Jenkins**
1. Plugins: Pipeline, SSH Agent, Credentials Binding, SonarQube Scanner.
2. Manage Jenkins -> Tools -> add a SonarQube Scanner named **`SonarScanner`**.
3. Manage Jenkins -> System -> SonarQube servers -> add a server named **`SonarQube`** (URL + the token from C).
4. Manage Jenkins -> Credentials -> add three credentials with exactly these IDs:

   | ID | Kind | Content |
   |---|---|---|
   | `backend-sample-key` | SSH Username with private key | Private key that logs in to `ubuntu@52.66.201.222` |
   | `backend-sample` | Secret file | Your `.env` (see Configuration above: `POSTGRES_PASSWORD`, `JWT_SECRET`, `ADMIN_API_KEY`, `OTP_DEV_MODE`) |
   | `harbor-creds` | Username with password | Harbor username and password from B |

5. New Item -> Pipeline -> "Pipeline script from SCM" (or paste the `Jenkinsfile`) -> Save.

**E. Code**
1. Push this project to the repo and branch the Jenkinsfile clones (`Backend-sample`, branch `adding/Harbor`). Change the URL/branch in the Jenkinsfile if you use another. The clone uses an https URL, so the repo must be public, or switch it to the SSH URL.

**F. Run and check**
1. Jenkins -> Build Now. Stages run in order: Checkout, Sonar, Quality Gate, Copy Source, Add Environment File, Build Images, Push to Harbor, Deploy, Smoke Test.
2. In Harbor, `shetty-fashion-world` should now list seven repositories: frontend, api-gateway, user-service, product-service, cart-service, order-service, payment-service.
3. On the server: `docker ps` shows eight containers (frontend, six backend services and postgres).
4. From your laptop: `curl http://52.66.201.222/api/health/all` must return `"status":"ok"`.
5. Open `http://52.66.201.222` in a browser. You should see the store. Log in, add to cart and place a test order.
6. To try the API directly (curl examples above) use `http://52.66.201.222:3000` as `API`, or `http://52.66.201.222/api`.

**Common problems**

| Symptom | Fix |
|---|---|
| Build Images stage: "POSTGRES_PASSWORD is missing" | Add it to the `backend-sample` secret file |
| Push stage: "http: server gave HTTP response to HTTPS client" | Step A4 (insecure-registries) |
| Push stage: "project not found" or "unauthorized" | Create the Harbor project (B1), check `harbor-creds` |
| Quality Gate stage waits 5 minutes then fails | Sonar webhook missing (C2) |
| Smoke Test fails | On the server run `docker compose logs <service>` in `/home/ubuntu/Backend` |
| Website does not open from outside | Open port 80 in the security group (A3) |
| Deploy fails: "port is already allocated" for 80 | Another program uses port 80 on the server. Stop it, or add `FRONTEND_PORT=8080` to the `.env` credential and open port 8080 |
| Website loads but shows "Could not reach the store" | The gateway is not healthy yet. Run `docker compose logs api-gateway` and check `/api/health/all` |
| Cannot reach port 3000 from outside | Security group (A3) |

## CI/CD (Jenkinsfile)

Sonar scan -> Quality Gate -> copy source to server -> `.env` -> build all images ->
push all seven images to Harbor (`<build number>` tag + `latest`) -> deploy -> smoke test (every backend service via `/health/all`, and the website reaching the gateway via `/api/health`).
PostgreSQL uses the public `postgres:16-alpine` image, so the server needs internet access to pull it once.

Create the Harbor project `shetty-fashion-world` before the first run.
To add a service: new folder + Dockerfile, add it to `docker-compose.yml`, append it to `SERVICES` in the Jenkinsfile.

## Before real customers

- Set `OTP_DEV_MODE=false` and connect an SMS provider (in India this needs DLT registration), or send the OTP by email.
- The payment gateway is simulated. Integrate Razorpay/Cashfree/PayU and use their client-side tokenisation so card data never reaches your servers (PCI-DSS).
- Real UPI is asynchronous (collect request / intent + webhook); here it succeeds instantly.
- Put HTTPS in front of the website (an AWS load balancer with a certificate, or Caddy/Certbot with nginx). Without it, logins and card details travel unencrypted.
- Add real product photos with `/admin.html` (see "Product photos"). Until then the site shows coloured icon tiles.
