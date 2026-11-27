# Fit Visualiser

A browser tool for seeing how a graded garment fits a real body, built from the
garment's spec sheet, the body's measurements and (optionally) photos of the
actual sample and the model.

No install or server is needed: open `index.html` in Chrome, Edge, Safari or Firefox.
Your data is saved in the browser automatically. Use **Export** / **Import** to back it
up or share it with the team.

## What it does

| | |
|---|---|
| **Body profiles** | Height, chest/bust, waist, hip, shoulder, neck, arm, upper arm, wrist, inseam, thigh, knee, calf, ankle. Blank fields are estimated from height. Womenswear and menswear proportion blocks. |
| **Mannequin** | Human-like figure drawn from the measurements: muscle contours, hands, feet, head with optional face and hair, with 3D lighting (rounded limbs, highlights, arm and floor shadows). Garments get softer lighting to match. Choose a skin tone per body, or a matte white or stone grey mannequin finish. **Show → Body only** hides the garment. |
| **Garment grading** | Tops (tees, shirts, hoodies, jackets, dresses-as-long-tops) and bottoms (trousers, jeans, shorts). Enter or paste your spec sheet (½ = flat width). Add, rename or remove sizes; "+ Size" continues the last grade step. |
| **Fabric drape** | Per garment: presets (Fluid, Soft, Medium, Crisp) plus a slider. Fluid fabric clings, falls straight from the bust/seat and forms soft folds with a wavy hem. Crisp fabric holds its cut shape and stands away from the body. Drape changes the drawing only, never the fit ratings. Too-tight areas show pull (drag) lines, and over-long sleeves bunch at the cuff. |
| **Fit analysis** | Ease (garment circumference − body circumference) at chest, waist, hem, shoulder, armhole, bicep, sleeve opening, waistband, hip, thigh, knee, leg opening. Each is rated *too tight → fitted → regular → relaxed → oversized*. Fabric stretch % is taken into account. |
| **Where things land** | Hem position (cropped, mid-hip, low hip, tunic…), sleeve length (short, elbow, ¾, wrist, covers hand), rise (high, mid, low), trouser length (cropped, ankle, break, stacks). |
| **Size recommendation** | ★ marks the best size for each body for the garment's *intended fit* (slim / regular / relaxed / oversized). |
| **Views** | **Single fit**: one size on one body, with labelled fit lines. **Compare sizes**: every size overlaid on one body, plus a colour-coded ease matrix. **Body line-up**: one size on every body profile side by side. |
| **3D view** | Rotatable 3D model (drag to rotate, scroll or pinch to zoom, Front / ¾ / Side / Back buttons, auto-rotate). The body is built from the measured cross-sections, so its circumferences equal the body measurements. Garments are built from the spec and the drape setting: fabric rests on the shoulders, falls from the bust and seat, and fluid fabric forms folds that deepen towards the hem. Includes a fit-colour overlay, a garment colour picker, the calibrated flat-lay photo projected onto the front, soft shadows and fabric sheen. Works on phones. |
| **Garment photo** | Upload a flat-lay photo of the real sample, click two points with a known measurement (pit-to-pit), and the centre point at HPS / waistband. The photo is then shown on the body at true scale and graded to the other sizes. A built-in background remover clears plain backdrops. |
| **Model photo** | Upload a front-facing full-length photo, click the top of the head and the floor, and it's scaled to that body's height. Garments then draw on top, giving a simple virtual try-on. |
| **Output** | PNG of the current view (to send to a factory or for line reviews), CSV export of the grading, JSON export of everything. |

## Spec sheet import

**Paste from sheet** accepts a range copied straight from Excel / Google Sheets.
**Import CSV** takes a `.csv`/`.tsv` file. The layout is:

```
POM            XS   S    M    L
Body length    66   68   70   72
Chest 1/2      47   50   53   56
Sleeve length  19   20   21   22
```

Rows are matched by name (chest/bust/pit-to-pit, body length/HPS, shoulder,
sleeve, bicep/upper arm, cuff/opening, armhole, neck, neck drop, waist, hip/seat,
rise, inseam/inside leg, thigh, knee, leg opening/hem). Rows labelled
*full*/*circumference* are halved automatically. Tolerance columns are ignored.
Fractions like `8 1/2` and `8½` are understood. Values are read in the units
selected at the top.

## How the model works (and its limits)

- The body is a 2D front view. Each cross-section (chest, waist, hip…) is
  treated as an ellipse, so a circumference gives a visible front width. The
  depth/width ratio differs per body area and per block.
- The garment is placed from its measurements: HPS and neck width, shoulder seam
  (dropped onto the arm if it's wider than the body), armhole depth, side seam
  chest → waist → hem, sleeves along the arm, trouser rise from the crotch.
  Wherever the garment is smaller than the body it is drawn at body size and
  flagged as tight.
- The ease bands that decide fitted / regular / relaxed are in `BANDS` in
  `js/engine.js`. Tune them to your own block standards.
- The 3D view uses rule-based drape, not physics: folds look natural rather than physically exact, there's no movement or posing, and the photo is projected onto the front only.
- This is a fit-and-grading aid, not a cloth simulation. It doesn't model
  true cloth physics: drape is an approximation from the drape setting, with no fabric weight simulation, back view or poses. For photo-real try-on, the next step
  would be to feed these measurements and photos into a 3D tool (CLO3D /
  Browzwear) or an image-based virtual try-on model.

## Tips for good photos

- **Garment:** lay it flat and smooth on a plain, contrasting background, shot from
  directly above (not at an angle), with sleeves angled down about 45° like arms
  hanging. Photograph one known size and select it as the "sample size" when calibrating.
- **Model:** full length, front-facing, camera at about waist height, arms slightly
  away from the body, fitted clothing.

## Files

```
index.html        page layout
styles.css
js/engine.js      body model, garment placement, fit analysis (no DOM; unit-tested)
js/render.js      SVG drawing
js/mannequin.js   human-like figure drawing (visual only, doesn't affect fit maths)
js/model3d.js     3D body and garment geometry (plain maths; unit-tested)
js/viewer3d.js    3D scene, lighting, materials and controls (three.js)
vendor/           three.js r158 (MIT licence, see three.LICENSE), bundled so the tool works offline
js/spec-io.js     CSV / pasted spec parsing
js/samples.js     sample bodies and garments
js/app.js         UI, state, photos, calibration
test/             node test/engine.test.js && node test/spec-io.test.js && node test/model3d.test.js
```
