# Loupe — HD Photo Grabber for Etsy

A Chrome/Edge/Brave extension that scans the Etsy listing page you're on and
downloads every product photo at its **original full resolution** — not the
compressed thumbnail size shown on the page — with one click.

## What it does

- Reads the currently open Etsy listing page (no other pages, no crawling).
- Scans **only the current product's own photo gallery** — the main image
  and its carousel/thumbnail strip. It deliberately ignores reviews, "You
  may also like," "More from this shop," and any other related/suggested
  listings elsewhere on the page.
- Converts each photo from Etsy's compressed preview size (e.g. `il_570xN`)
  to Etsy's original upload size (`il_fullxfull`), which is the actual HD
  file the seller uploaded.
- Removes duplicates automatically, so you see one entry per unique photo.
- Lets you preview and deselect any photo before downloading, as a final
  safety net.
- Saves the chosen photos into a `Downloads/Etsy-<listing-name>/` folder,
  numbered in order.

Everything runs locally in your browser. Loupe does not send your browsing
data anywhere, does not require sign-in, and doesn't talk to any server of
its own — the only network requests it makes are the direct image downloads
that Etsy already serves publicly on the listing page.

## Install (unpacked / developer mode)

Chrome doesn't let you install a custom extension from a random zip file
without a couple of clicks in developer mode — that's a Chrome safety
feature, not a limitation of this extension:

1. Unzip this folder somewhere permanent (don't delete it after installing —
   Chrome loads the extension from these files each time).
2. Open `chrome://extensions` in your browser (works the same in Edge/Brave
   at `edge://extensions` / `brave://extensions`).
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the unzipped `loupe-extension` folder.
5. Pin the Loupe icon (the loupe/magnifier mark) to your toolbar for quick
   access.

## Use it

1. Open any Etsy listing page, e.g. `etsy.com/listing/.../product-name`.
2. Click the Loupe icon.
3. Click **Scan This Listing**.
4. Review the contact sheet of photos found — click any photo to
   deselect it, or use **Select all / Deselect all**.
5. Click **Download N Photos**. Watch the progress bar; when it's done
   you'll see the folder name the files were saved to.

## Notes

- If a listing's images haven't finished loading yet (e.g. you scanned
  immediately after the page opened), scroll through the photo carousel once
  and scan again — Etsy loads some images lazily.
- Loupe finds the gallery either by matching known Etsy gallery markup, or
  — if Etsy has changed its layout — by scanning the page but stopping
  before the first "You may also like" / "More from this shop" /
  reviews-style section it detects. If it ever pulls in a photo that isn't
  really from the product gallery, just deselect it in the contact sheet
  before downloading.
- Photos are for your personal reference; please respect sellers' copyright
  and Etsy's terms when reusing images commercially.

## Files

```
loupe-extension/
├── manifest.json     Extension configuration (Manifest V3)
├── popup.html         Popup markup
├── popup.css           Visual design (dark charcoal / darkroom theme)
├── popup.js             Scanning + download logic
└── icons/               Toolbar and store icons (16/32/48/128 px)
```
