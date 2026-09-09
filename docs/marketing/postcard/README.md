# Heart & Hustle print postcard

Updated for **100% return to your program** (no 90/10 split). Hero photo uses high-school–age teens (Unsplash, free to use).

## Files

| File | Purpose |
|------|---------|
| `postcard.html` | Editable source — open in Chrome |
| `postcard.png` | Flat export for print shops / Canva import |
| `assets/logo.png` | Shield logo |
| `assets/postcard-teens.jpg` | Hero photo |

## Print or export PDF

1. Open `postcard.html` in **Chrome** (double-click or drag into browser).
2. **File → Print**
3. Destination: **Save as PDF**
4. Paper size: **Custom 10 × 4.25 in** (or closest landscape postcard size your printer supports)
5. Margins: **None**
6. Scale: **100%**
7. Enable **Background graphics**

Standard USPS postcard max is 4.25″ high × 6″ long for machinable mail; this layout is **10″ × 4.25″** (wide flyer / handout). Adjust `@page` in the HTML if your vendor needs 6×4.

## Photo credit

Hero: [Unsplash — group of friends](https://unsplash.com/photos/49953e39b3ac) (teen / young adult). Replace `assets/postcard-teens.jpg` anytime; keep similar aspect (~3:2 landscape crop on the right).

## Regenerate PNG (optional)

From repo root, if Google Chrome is installed:

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless --disable-gpu \
  --screenshot="docs/marketing/postcard/postcard.png" \
  --window-size=3000,1275 \
  "file://$(pwd)/docs/marketing/postcard/postcard.html"
```
