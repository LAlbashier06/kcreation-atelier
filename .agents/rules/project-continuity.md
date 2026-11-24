# Project continuity

Use `PROJECT_HANDOFF.md` in the repository root to orient yourself before making changes. Check current source files and run `python -m unittest -v` as authoritative evidence before relying on historical notes.

After completing a substantive change, update `PROJECT_HANDOFF.md` with the current status, what you verified, any open blocker, and the next action. Keep established brand decisions:
- Public brand is **KCreation** (Fashion & Rentals + Makeup Artistry by **Kian Carlos Mata**).
- Confirmed GCash deposit QR recipient display name is **Jocelyn Mata**.
- Submitting the rental form or showing the QR never auto-confirms payment; Kian verifies receipt separately before recording down payment/deposit as received.
- Rental requests are labeled **Rental Request Received** before approval and **Booking Confirmed** after approval; `Event date` is optional.
- Preserve existing SQLite bookings via backward-compatible migrations.
