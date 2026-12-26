# Android app assets

Source images for `npx capacitor-assets generate --android` belong here:

- `icon.png` — square app icon, preferably 1024 × 1024 pixels. The included
  icon is based on the FacheeBook logo supplied for this project.
- `splash.png` — optional splash artwork.

The Android project already contains launcher and splash resources. The GitHub
Actions APK workflow skips asset generation if `icon.png` is absent, preserving
those existing resources until custom source art is available.
