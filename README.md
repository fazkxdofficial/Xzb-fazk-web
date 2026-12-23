# Xzb - fazk · Liquid Glass Web

> app name = " Xzb - fazk " · Fazk XD0 · @copyrigth by bro seyha

Browser edition of the `Xzb.md` spec with a liquid-glass interface. All media processing happens locally in the browser — nothing is uploaded.

## Features

- **>>> choose file<<<<** — drag & drop or file picker for video/photo.
- **>>> info [ video/photo ]** — quality, frame rate (video only), path, date, codec. Uses `MediaStore`-equivalent browser APIs (`createImageBitmap`, `<video>` metadata, JPEG EXIF, and an `mp4box` container parser for exact codec/fps/rotation).
- **[] option** — `144,240,360,480,720,1080,2k,4k,8k`; `30,40,50,60,70,80,90,120,144,165,185,240`; `H.264/AVC` or `H.265/HEVC`; `JPG/PNG/WEBP` for photos.
- **>>>>>> export <<<<<** — photos: Canvas resize/rotate/compress; videos: `VideoDecoder` + `VideoEncoder` (WebCodecs), `mp4box` demux and `mp4-muxer` mux with AAC audio copy, plus a `MediaRecorder` fallback where WebCodecs is unavailable.
- **>>>>>> download <<<<** — saves `@<name>.<ext>` to your device.
- **#cofing file** — reads/writes `@zanixd0xzbfazk` config (`config name file`, `quality`, `frame rate`, `codec`, `image format`); settings also persist in `localStorage`.

## Run locally

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

No build step, no CDN at runtime — `vendor/mp4box.all.js` and `vendor/mp4-muxer.js` are bundled locally.

## Deploy

Static site: push to `main` with GitHub Pages enabled on `/` (root).

## Visitor / usage counter
1. In the Firebase console, create a project and a Realtime Database.
2. Set these rules (each write can only add 1):
```json
{"rules":{"stats":{".read":true,"$k":{".write":"$k === 'views' || $k === 'used'",".validate":"newData.isNumber() && newData.val() === (data.exists() ? data.val() : 0) + 1"}}}}
```
3. Paste the database URL into `config.js`.

`views` counts visits (once per tab session). `used` counts successful exports.
