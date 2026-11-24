# KCreation Atelier

Portfolio and booking preview for Kian Carlos Mata, with a wardrobe viewer, a makeup lookbook, and a local Studio desk.

## Run locally

Install Python 3.10 or newer. The project uses the Python standard library.

On Windows, double-click **Preview.cmd**. From an editor terminal, run:

```sh
python studio.py --open --port 0
```

Use `python3` on systems where that is the command for Python 3. Keep the server running while previewing.

## Open in Antigravity

Clone this private repository while signed in to a GitHub account with access. Open the cloned `kcreation-atelier` folder as your Antigravity workspace, then run the preview command in its terminal.

## Tests

```sh
python -m unittest -v
```

## Try the booking flow

1. On the customer site, open **Wardrobe** and submit a rental request with sample contact details.
2. In the Studio desk, open **New requests**, then **Review and confirm**. Kian can agree on arrangements by chat or text before confirming.
3. Check the wardrobe. A current booking shows **Rented now** and the next available date. The rental form shows all reserved date ranges. The return date stays reserved through the end of the day unless Kian marks the item returned early.
4. In the Studio desk, use **Add rental** or **Add makeup appointment** for a booking made through Messenger, text, or in person. For makeup, enter the number of people and the confirmed start and end times. An overlapping appointment is rejected. Adjacent appointments are allowed.
5. In **Calendar**, change the dates or time, cancel the booking, or mark a rental returned. **History** shows closed and past bookings.

The desktop launcher grants access to the Studio desk in its own tab. If you close that tab, rerun the launcher to open a new one. The SQLite file is stored under `%LOCALAPPDATA%/KCreationPreview/requests.sqlite`. Use sample details while testing. Customers and Kian must use the same local preview to see the same requests. Confirmations and replies are sent manually through Kian’s usual channels.

## Portfolio
The 18 catalog entries group 21 source photographs. Sizes follow Kian’s filenames. Outfit names are descriptive working titles. The interactive viewer projects the original fabric onto a curved front mesh with depth estimated from the garment’s outline. Drag to rotate through 360 degrees. Three garments use a photographed back. The remaining reverse views approximate fabric and volume. The sculpted torso has an open back held by a black ribbon. The Photos button shows each uncut source view.
Drag the portrait to compare two frames from the same film, or tap it to play. Book a makeup appointment saves the preferred date, time, and group size locally.

The ten supplied makeup clips are included in portrait H.264 at 1080 × 1920. Film 10 was upscaled from 720 × 1280. The other nine were Full HD or higher.
