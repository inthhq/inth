---
packages:
  "@inth/react-native": patch
---

### iOS and Android: a save that failed is sent again when its retry delay ends

When a save failed to reach Inth, the Swift and Kotlin cores waited before they tried again: 1 second, doubling up to 1 hour. Nothing sent it when that delay ended. A foreground return, a regained network or a relaunch inside the delay found nothing due, so the save could wait until the next foreground.

The cores now set a timer for the end of the delay, as the web SDK does, and send the save then. A foreground return, a regained network or a relaunch inside the delay still sends nothing at once, and sets the timer for the time left.
