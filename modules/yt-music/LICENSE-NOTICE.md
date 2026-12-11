# Licensing notice — `modules/yt-music`

This module links **InnerTubeX**
(`com.github.MetrolistGroup.innertubex:innertubex-android`), which is licensed
under **GPL-3.0**. It is the same extraction engine used by BitChord and
Metrolist.

Consequences:

- A build that includes this module and is distributed to other people is a
  combined work under GPL-3.0. The complete corresponding source (including
  Beats' own source) must be made available under GPL-3.0.
- Beats is currently MIT. Do not ship this module in a closed or MIT-only
  build. Either relicense the app to GPL-3.0 (the simplest option for an
  already-open-source app), or replace InnerTubeX with an independently
  written extractor.
- GPL-3.0 is also awkward for App Store distribution. Android is unaffected.

The TypeScript side (`src/services/ytmusic`, `src/services/lyrics`) is
independent of InnerTubeX and can be used with the MIT `ytmusic-proxy`
instead if the native module is removed.
