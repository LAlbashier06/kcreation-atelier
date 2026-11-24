# KCreation Atelier — Project Handoff

Use **KCreation** as the public brand. The site covers **Fashion & Rentals** (Modern Barong, Classic Barong, Formal Wear, Statement & Creative Wear, Accessories) and **Makeup Artistry** by **Kian Carlos Mata**. Booking starts with a request that Kian confirms.

- **Run locally:** `python studio.py --open --port 0` or `Preview.cmd`
- **Run unit tests:** `python -m unittest -v`
- **Shared Google Drive media folder:** `https://drive.google.com/drive/folders/1vn-MWYaEQSbqmbP4kbCWmVGykSK98wjx` (contains `Modern Barong`, `Classic Barong`, `Formal Wear`, `Creative Wear`, `Accessories`, and `Before & After Makeup Videos`)

## Current status (2026-11-24)

- **Rental form & policy (`index.html`, `app.js`, `style.css`, `studio.py`):**
  - Displays the verbatim rental policy near the booking summary (₱500 down payment to reserve, separate ₱1,000 refundable security deposit returned once all items are returned, 3-calendar-day return window after event, confirmed bookings cannot be cancelled).
  - Separates rental price, down payment (`₱500`), remaining rental balance (calculated from rental price where available, left uncalculated when unknown), and refundable security deposit (`₱1,000`).
  - `Event date` is optional across backend, customer form, and Studio desk.
  - Rental status labels: `Rental Request Received` (before approval) → `Booking Confirmed` (after approval).
- **GCash deposit QR (`assets/gcash-deposit-qr.png`):**
  - `₱1,000 Refundable Security Deposit` section displays cropped lossless `assets/gcash-deposit-qr.png` (332×332) with confirmed recipient display name `Jocelyn Mata` and explicit notice that submitting the form or viewing the QR does not confirm payment.
- **Studio desk & database (`studio.py`, `owner.html`, `owner.js`, `owner.css`):**
  - Backward-compatible SQLite columns on `requests`: `booked_on`, `rental_price`, `down_payment_status`, `deposit_status`, `handed_over`.
  - Customer submissions never auto-confirm payment; Kian verifies receipt before recording down payment/deposit as received. Items show `Rented now` on the wardrobe only when `handed_over = 1`.
- **Accessories collection & 3D showcase (`catalog.json`, `model.js`, `assets/acc1*`–`acc8*`):**
  - 8 accessories (`acc1`–`acc8`, `One size`) with studio cutouts, reverse textures, uncut views, descriptions, rigid sculpted 3D geometry with metallic specular sheen, continuous 3D studio showcase animation, 24 verified loupe detail pins, and a dedicated **Accessories** section in `#wardrobe`, hero `#filters`, `#collection-rail`, and `<nav>`.
- **Couture Atelier UI, Collection Rail & Order Folios (`index.html`, `app.js`, `style.css`):**
  - Interactive **Atelier Collection Rail** (`#collection-rail`, synced with `#collection-choice`) with miniature silhouette medallions, live piece counts, spring-gliding obsidian/gold pill indicator, and mobile horizontal scroll-snap.
  - Unified `.atelier-btn` Couture CTA system across `#makeup-book`, `#plan-your-look` (`Browse rentals`, `Book makeup`).
  - Redesigned `#rent` and `#makeup-dialog` as **Atelier Order Folios** (`Cormorant Garamond` + `DM Sans`, obsidian mastheads, miniature piece specimen plate, Roman-numeral sections, Makeup party-size stepper) with tactile **Slide-to-Confirm** clasps (`[data-slide-confirm]`) that prevent accidental clicks/partial drags and validate fields before locking.
- **Verified:**
  - `python -m unittest -v`: 13/13 tests pass.
  - Live desktop (`1280×800`) and mobile (`390×844`) verification passed with zero console/network errors.

## Next action

- After Kian is comfortable with the local preview, build the **private online test** with Kian's owner sign-in (Studio Desk locked to Kian only) and instant phone notifications (Gmail / Telegram / push).
