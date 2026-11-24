# Project continuity

Use `PROJECT_HANDOFF.md` in the repository root to orient yourself before making changes. Check current source files and run `python -m unittest -v` as authoritative evidence before relying on historical notes.

After completing a substantive change, update `PROJECT_HANDOFF.md` with the current status, what you verified, any open blocker, and the next action. Keep established brand decisions:
- Public brand is KCreation (Fashion & Rentals + Makeup Artistry by Kian Carlos Mata).
- Confirmed GCash deposit QR recipient display name is Jocelyn Mata.
- Submitting the rental form or showing the QR never auto-confirms payment; Kian verifies receipt separately before recording down payment/deposit as received.
- Rental requests are labeled `Rental Request Received` before approval and `Booking Confirmed` after approval; `Event date` is optional.
- Preserve existing SQLite bookings via backward-compatible migrations.

## Response tone, formatting, and workflow mindset

- Never use em-dashes in any response or session. Use plain commas, periods, colons, or parentheses instead.
- Do not overuse asterisks (bold or italics) or bullet dots. Write in clean, natural sentences and short paragraphs by default, using bolding or lists only when genuinely needed for clarity.
- Default to concise Caveman lite for ordinary chat, Ponytail full for coding (smallest clean maintainable diff without code bloat), and Unslop crisp-human for human-facing prose. Keep normal prose in formal artifacts and commit messages.
- Think innovatively, creatively, uniquely, and ambitiously on designs, workflows, and builds, aiming for high-craft upgrades rather than bare-minimum output while keeping code disciplined and bloat-free.
- Do not start subagents, swarms, teams, or parallel agents unless the user explicitly requests delegation or parallel work.
- Verify changes before claiming completion and report what was tested.

