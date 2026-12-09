# Vault: Cardhoarder prices (browser extension)

Cardhoarder's bot protection refuses lookups from the Vault's server and from the home
runner, and MTGJSON's nightly file has their sell prices but not what they'd pay you. This
extension gets their **live** buy and sell prices for the sell page (`/mtgo/chest/sell`)
from your own browser: when you click **Load Cardhoarder prices** there, it opens a
Cardhoarder tab in the background (or uses one you have open), runs the same search their
site runs when you type a card name, one card at a time with a short pause, and hands the
results to the page. Nothing runs unless you click.

## Install (Chrome or Edge)

1. Open `chrome://extensions` (Edge: `edge://extensions`).
2. Turn on **Developer mode**.
3. **Load unpacked** → choose `C:\Git\HobbySite\extension`.

After a `git pull` that changes it, click the extension's ↻ (reload) button on that page.

If Cardhoarder still refuses (HTTP 403), open https://www.cardhoarder.com in that browser
once (so it can do its usual browser check), then click the button again.
