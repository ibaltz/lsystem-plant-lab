# L-System Plant Lab

An interactive 3D teaching tool for L-systems and functional–structural plant models (FSPM).
Grow a plant from a few rewriting rules, measure the light its canopy catches, and follow
the dry matter into leaves, stems, roots and yield.

**[Open the app](https://ibaltz.github.io/lsystem-plant-lab/)**

[![A potato plant in L-System Plant Lab](docs/preview.jpg)](https://ibaltz.github.io/lsystem-plant-lab/)

It is a single HTML file with no dependencies to load, so it also works offline:
[download `index.html`](https://github.com/ibaltz/lsystem-plant-lab/raw/main/docs/index.html)
and double-click it.

## What you can do

- **Grow 18 models.** Fourteen follow figures in *The Algorithmic Beauty of Plants*
  (Prusinkiewicz & Lindenmayer 1990). Potato, maize, tomato and a phyllotaxis explorer are
  original constructions.
- **Edit the rules** and see the plant change. Parametric, stochastic and context-sensitive
  L-systems are supported.
- **Measure light interception** on the 3D canopy, and compare it with a random canopy that
  has the same leaf area and leaf angles (clumping index Ω, G-function).
- **Simulate a season** for the three crops: Beer–Lambert interception, radiation use
  efficiency, and source–sink allocation with limited reserves.
- **Learn** from short lessons, with the equations, references and limits inside the app.

## What it is not

The crop models are illustrative, not calibrated cultivars. They assume potential production
under constant weather: no water, nutrient or disease limitation, and no heat or cold response
beyond thermal time. Leaves and stems grow at their programmed size even when assimilate is
short. The full list is under **Learn → Methods**.

## How it is checked

`npm test` runs 61 tests without a browser. Among other things they

- draw Figs 1.24 a–f and 1.31 a–e of the book and compare them with the printed plates;
- check that the carbon balance closes at every step and that results do not depend on the time step;
- tie potato leaf expansion to Kirk & Marshall (1992), and maize radiation use efficiency and
  biomass to Kiniry et al. (2025) and Lindquist et al. (2005).

Fig. 1.31 e is printed with n = 26, but its plate matches the string at n = 30, so the test uses 30.

## Build

Needs [Node.js](https://nodejs.org). No install step is needed to build or test.

```bash
npm test          # model and engine tests
npm run check     # size of every model and a season summary for each crop
npm run build     # assemble src/ into dist/ and docs/index.html
```

| Path | What |
|---|---|
| `src/lsystem.js` | Rewriting engine: parser, derivation, context matching |
| `src/turtle.js` | 3D turtle: string to geometry, areas and volumes |
| `src/crop.js` | Crop physiology: light, supply, demand, allocation |
| `src/render.js` | three.js scene and the light measurement |
| `src/presets.js` | The 18 models |
| `src/ui.js`, `src/index.tpl.html` | Interface, charts, lessons and methods |
| `tests/`, `tools/` | Tests and command-line checks |

## Privacy

The online page counts visits with Cloudflare Web Analytics, which uses no cookies. A downloaded
copy contains the same snippet but does not run it, so it makes no network requests.

## Credits

By Ioannis Baltzakis. Built with [three.js](https://threejs.org) r159 (MIT licence, see
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)). The L-system figures are from
Prusinkiewicz P, Lindenmayer A (1990) *The Algorithmic Beauty of Plants*, Springer, available at
[algorithmicbotany.org](http://algorithmicbotany.org/papers/#abop). All other references are in the app.

## Licence

[MIT](LICENSE): free to use, adapt and share, as long as the copyright notice stays with it.
