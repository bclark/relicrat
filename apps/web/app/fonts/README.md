# Archivo for headings

`archivo-bold-latin.woff2` is served by RelicRat itself. No page asks another site for a font, while it is built or while it runs.

- Source: `ofl/archivo/Archivo[wdth,wght].ttf` in [google/fonts](https://github.com/google/fonts) at commit `56384eb502e39b51e8f286b4655f1414241b9e93`, which takes it from the [Archivo project](https://github.com/Omnibus-Type/Archivo) at commit `b5d63988ce19d044d3e10362de730af00526b672`
- Version: 2.001
- SHA-256 of the source: `0e094a7d3c7c4c25cf1310c4b30014f1dae9332220b1c2c88f4fa996f0b05053`
- SHA-256 of `archivo-bold-latin.woff2`: `dfc4a99978b9e93b6f65a517042def793452107e7bbf0b80e65137d4d7caa4f3`
- License: SIL Open Font License 1.1, in `OFL-Archivo.txt`, copied unchanged from the same commit

To keep it small (17 KB), the file holds one weight (700) at one width (108) and only Latin letters, including Vietnamese. A heading in another script uses the system font. It was made with fontTools 4.60.1 and Brotli 1.2.1:

```sh
fonttools varLib.instancer --no-recalc-timestamp 'Archivo[wdth,wght].ttf' wght=700 wdth=108 -o bold.ttf
pyftsubset bold.ttf --flavor=woff2 --no-hinting --no-recalc-timestamp \
  --layout-features=kern,liga,mark,mkmk,ccmp,locl,tnum --name-IDs=0,1,2,3,4,5,6,13,14 \
  --unicodes=U+20-7E,U+A0-17F,U+18F,U+192,U+218-21B,U+259,U+1E80-1E85,U+1E9E,U+1EA0-1EF9,U+2010-2026,U+2030,U+2032-2033,U+2039-203A,U+2044,U+20AC,U+2116,U+2122,U+2190-2193,U+2212,U+2215 \
  --output-file=archivo-bold-latin.woff2
```
