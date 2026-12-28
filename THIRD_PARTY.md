# Third-party licences

What Chess Replay includes from others, and under which licence. The project's own code is GPL-3.0-or-later: see the [README](README.md#licence). Where each file came from, with its SHA-256, is in [LAYOUT.md](LAYOUT.md).

**Non-commercial parts**, marked **NC** below, are not covered by the GPL. They are separate works shipped alongside, under their own licences, and may not be used commercially: [14 piece sets](#piece-sets), the [lisp move sounds](#boards-sounds-and-openings), the [Cello Suite recording](#background-music) and the [board reader's model](#board-reader). A video exported with one of those piece sets or with the lisp sounds may not be used commercially either, as the Share and export dialog says.

## Engine and libraries

Built into the page or served with it.

| Part | Used for | By | Licence |
| --- | --- | --- | --- |
| [Stockfish](https://stockfishchess.org/) 19, as [stockfish.js](https://github.com/nmrugg/stockfish.js) | Analysis and Play vs computer | The Stockfish developers; stockfish.js by Nathan Rugg | [GPL-3.0](LICENSE) |
| [chasolver](https://github.com/miguel-ambrona/chasolver) 3.0.0, built to WebAssembly here (`tools/chasolver-wasm/`) | Proving dead positions | Miguel Ambrona | [MIT](vendor/chasolver.LICENSE) |
| [chess](https://crates.io/crates/chess) crate, built into chasolver | Proving dead positions | See its page | MIT |
| [Mediabunny](https://github.com/Vanilagy/mediabunny) 1.66.8 | MP4 and WebM export | Vanilagy | [MPL-2.0](vendor/mediabunny.LICENSE) |
| [libwebp](https://chromium.googlesource.com/webm/libwebp) | WebP export | Google | [BSD-3-Clause](vendor/webp_enc_simd.LICENSE) |
| [Squoosh](https://github.com/GoogleChromeLabs/squoosh)'s WebAssembly build of libwebp, packaged by [jSquash](https://github.com/jamsinclair/jSquash) | WebP export | The Squoosh and jSquash authors | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) |

## Loaded from CDNs

Fetched when the page runs, not in this repo.

| Part | Used for | By | Licence |
| --- | --- | --- | --- |
| [React](https://react.dev/) 18.3.1 | The interface | Meta | [MIT](https://opensource.org/license/mit) |
| [html2canvas-pro](https://github.com/yorickshan/html2canvas-pro) 2.5.0 | The parts of an export frame the page's own painter can't draw | yorickshan | [MIT](https://opensource.org/license/mit) |
| [IBM Plex Sans](https://fonts.google.com/specimen/IBM+Plex+Sans), [Instrument Serif](https://fonts.google.com/specimen/Instrument+Serif), [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono), [Noto Sans Symbols 2](https://fonts.google.com/noto/specimen/Noto+Sans+Symbols+2) | Fonts, from Google Fonts | Their authors | [SIL Open Font License](https://openfontlicense.org/) |

## Build tool

| Part | Used for | Licence |
| --- | --- | --- |
| [@babel/standalone](https://babeljs.io/docs/babel-standalone) 7.29.0 | Compiling the JSX | [MIT](https://opensource.org/license/mit) |

## Board reader

Position from image (`vision/`). Notices, the model's Required Notice included: [vision/NOTICE](vision/NOTICE).

| Part | Used for | By | Licence |
| --- | --- | --- | --- |
| ChessQ Lite V4 from [ChessQueries](https://github.com/JSeytre/chessqueries) (arXiv 2608.30762), the int8 ONNX export in [Lichess's source](https://github.com/lichess-org/lila) | Reading a position from a picture | Joël Seytre | [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0/) ([copy](vision/LICENSE)) **NC** |
| [DINOv2](https://github.com/facebookresearch/dinov2) | The encoder the model is built on | Meta AI | [Apache-2.0](vision/dinov2.LICENSE) |
| [onnxruntime-web](https://github.com/microsoft/onnxruntime) 1.30.0 | Running the model | Microsoft | [MIT](vision/ort.LICENSE) |

## Piece sets

Cburnett, the default, is built into the page (`src/pieces/cburnett/`). The other 26 are unchanged from [Lichess's source](https://github.com/lichess-org/lila) (`vendor/pieces/`) and chosen in Settings › View › Pieces.

| Set | By | Licence |
| --- | --- | --- |
| cburnett | [Colin M.L. Burnett](https://en.wikipedia.org/wiki/User:Cburnett) | [GPL-2.0-or-later](https://www.gnu.org/licenses/gpl-2.0.txt) |
| merida | Armando Hernandez Marroquin | [GPL-2.0-or-later](https://www.gnu.org/licenses/gpl-2.0.txt) |
| mpchess | [Maxime Chupin](https://github.com/chupinmaxime) | [GPL-3.0-or-later](https://www.gnu.org/licenses/gpl-3.0.html) |
| letter | [usolando](https://lichess.org/@/usolando) | [AGPL-3.0-or-later](https://www.gnu.org/licenses/agpl-3.0.html) |
| pirouetti | [pirouetti](https://lichess.org/@/pirouetti) | [AGPL-3.0-or-later](https://www.gnu.org/licenses/agpl-3.0.html) |
| pixel | therealqtpi | [AGPL-3.0-or-later](https://www.gnu.org/licenses/agpl-3.0.html) |
| chessnut | [Alexis Luengas](https://github.com/LexLuengas/chessnut-pieces) | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| fantasy, spatial, celtic | [Maurizio Monge](https://github.com/maurimo/chess-art) | [MIT](https://opensource.org/license/mit) |
| rhosgfx | [RhosGFX](https://rhosgfx.itch.io/) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| kiwen-suwi | [neverRare](https://github.com/neverRare) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| firi | [James Faure](https://github.com/jfaure/Firi-pieceset) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| staunty, maestro, fresca, cardinal, icpieces, gioco, tatiana, dubrovny | sadsnake1 | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) **NC** |
| california | [Jerry S.](https://sites.google.com/view/jerrychess/home) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) **NC** |
| caliente | [avi](https://github.com/avi-0/caliente) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) **NC** |
| cooke | [fejfar](https://github.com/fejfar) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) **NC** |
| minimal-warmth | [blunder_reign](https://lichess.org/@/blunder_reign) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) **NC** |
| anarcandy | [caderek](https://github.com/caderek) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) **NC** |
| xkcd | [Randall Munroe](https://xkcd.com/about) | [CC BY-NC-SA 2.5](https://xkcd.com/license.html) **NC** |

## Boards, sounds and openings

Unchanged from [Lichess's source](https://github.com/lichess-org/lila), the openings from their own repo.

| Part | Files | By | Licence |
| --- | --- | --- | --- |
| 20 board pictures and the board menu's tiles | `vendor/boards/` | The lila authors and [pirouetti](https://lichess.org/@/pirouetti) | [AGPL-3.0-or-later](https://www.gnu.org/licenses/agpl-3.0.html) |
| futuristic, nes, piano and sfx move sounds | `vendor/sounds/` | [Enigmahack](https://github.com/Enigmahack) | [AGPL-3.0-or-later](https://www.gnu.org/licenses/agpl-3.0.html) |
| lisp move sounds | `vendor/sounds/lisp/` | [EdinburghCollective](https://lichess.org/@/EdinburghCollective) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) **NC** |
| [chess-openings](https://github.com/lichess-org/chess-openings) tables | `openings/` | Lichess | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

## Background music

In `vendor/music/`, re-encoded to 128 kbps MP3 with nothing else changed. None of it is covered by the GPL: each recording is a separate work shipped alongside.

| Piece | Performer | Licence |
| --- | --- | --- |
| Bach, Goldberg Variations, Var. 29 | [Kimiko Ishizaka](https://kimikoishizaka.bandcamp.com/album/j-s-bach-open-goldberg-variations-bwv-988-piano) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Satie, Gymnopédie No. 1 | [Agathe Laforge](https://musopen.org/music/8010-3-gymnopedies/) | [Public Domain Mark 1.0](https://creativecommons.org/publicdomain/mark/1.0/) |
| Beethoven, Moonlight Sonata, I. | [Paul Pitman](https://musopen.org/music/2547-piano-sonata-no-14-in-c-sharp-minor-moonlight-sonata-op-27-no-2/) | [Public Domain Mark 1.0](https://creativecommons.org/publicdomain/mark/1.0/) |
| Bach, English Suite No. 3, II. Allemande | [Martha Goldstein](https://imslp.org/wiki/English_Suite_No.3_in_G_minor%2C_BWV_808_%28Bach%2C_Johann_Sebastian%29) | [EFF Open Audio License](https://web.archive.org/web/20040202095416/http://www.eff.org/IP/Open_licenses/eff_oal.php) |
| Bach, Cello Suite No. 1 | [Colin Carr](https://musopen.org/music/3998-cello-suite-no-1-in-g-major-bwv-1007/) | [CC BY-NC-ND 3.0](https://creativecommons.org/licenses/by-nc-nd/3.0/) **NC**, and no changes beyond the re-encoding |

## Combining with the GPL

The piece sets not marked **NC**, the WebP encoder, chasolver and onnxruntime-web are under licences that can be combined with the GPL-3.0. The AGPL-3.0-or-later parts (the boards, Enigmahack's sounds and three piece sets) keep their own licence, which section 13 of the GPL-3.0 allows.
