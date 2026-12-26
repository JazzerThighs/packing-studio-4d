# Packing Studio 4D

Explore and solve 3 × 3 × 3 × 3 hypertetracube packings in a browser. Twenty sets of four units cover all 80 noncentral positions. Each packing is generated locally. The site has no server-side puzzle service, catalog download, native host or smartcube dependency.

## Run locally

Open this folder as the project root in VS Code. Use Node.js 22 or newer and a current browser.

```powershell
npm ci --ignore-scripts
npm start
```

Open [Packing Studio 4D](http://127.0.0.1:4174/). The server builds on startup. After editing source, run `npm run build` again and refresh. Set `$env:PORT` before starting if 4174 is already in use. Serve the site over HTTP or HTTPS so imports and the module worker share an origin.

## Explore a packing

- **Choose packing** sets physical fit or unrestricted 4D connectivity, mirror symmetry and minimum and maximum counts. **Apply** keeps the current puzzle. **Generate** searches immediately. **Random** uses the active filters. Each packing gets a new unsigned 32-bit seed from the browser's `crypto.getRandomValues()`, including the first packing on launch and each end of an A/B pair. A dot indicates extra constraints.
- The shape counts are checked as you edit. **Impossible bag** explains a violated rule and disables Generate. For example, 20 squares cover only 20 of the 24 corners and cell centers. Passing the check leaves open the question of whether the pieces actually fit. An unsuccessful search at the node limit is inconclusive.
- **Pin** stores the current position. **Stay in pinned family** requests another arrangement with the same piece inventories and center ownership up to proper rotation. The swap button exchanges the Explorer position with the pin. **Compare with pin in solver** sends the current position to A and the pin to B.
- **Pieces** selects buried groups, shows their 4C / 3C / 2C / 1C inventory and reconstructs their shape. **Explode** displays all twenty sets independently. A crossed-out set is loose in 4D. Select a split piece for the shortest sequence of physical regrips to show it intact, if possible.
- **Lock shape** retains that set's 4D form while allowing new positions. **Lock position** keeps its coordinates at the moment you request a packing. Either uses the current family in preference to the pin. These locks constrain new searches. Manual turns remain free. Clear locks separately in the picker.
- **Previous**, **Next** and the clock revisit up to 50 local selections in each workspace. The number after # is the search seed. Random samples can repeat. Use **Save packing** to keep a particular result.

### Shape rules and physical folds

Use **Pieces → Shape rule** to reinterpret the current puzzle without making a move. **Choose packing** has the same selector for searches. Explorer and the solver remember their choices independently. A and B use the same rule. Switching rules recalls that rule’s shape ranges, planar and spatial ranges and shape locks. Position locks, composition, cell membership and search space stay the same.

- **Extrinsic · 4D grid** is the default. It measures directions along X, Y, Z and W. Each axis has three positions, so a straight I cannot fit.
- **Intrinsic · surface** unfolds adjoining cells while keeping all distances within each cell. This makes a straight I possible across a seam. Every I uses two cell centers and two 2C units, so at most four can fit. To search for one, set the I minimum to 1.
- **Unfoldable · any seam** accepts a shape in one cell or in any unfolding of two adjoining cells covering the four units. This includes pieces that already fit in a single cell. Every 4D bond must survive.

Switching from Extrinsic to Intrinsic changes the names of 528 of the 4,336 connected placements. The other 3,808 keep their shape, including 32 Branches at three-cell junctions. At those junctions each pair of arms already makes a right angle within one cell.

| Extrinsic | Intrinsic | Placements |
| --- | --- | ---: |
| J/L | I | 48 |
| Branch | T | 96 |
| Screw | J/L | 192 |
| Screw | S/Z | 192 |

In Explorer, open **File → Shape example** and choose **Isolate**. Piece 01 follows the Inner center, Inner–Left 2C, Left center and Left–Outer 2C. Switch rules to see the J/L become a straight I. Piece 02 is a square carried onto a fin, where its four physical positions form a J/L. Pieces 03 and 04 show a Branch becoming a T and a Screw becoming an S/Z.

Enable **Models → Preserve shape at physical folds** to leave a gap in Tengen wherever joining the physical units would distort the selected shape. Turn it off to join every touching unit of the same piece as before. Physical fit still checks whether all 20 pieces are connected in a common physical layout. Changing the rendering leaves legal moves, families and physical fit unchanged.

### Unfoldable choices

In **File → Shape example**, select **Unfoldable**. Each small number in the piece grid gives the number of shapes available to that piece. Use **Count as** to change its reconstruction and see the cells used for that reading. Piece 05 has three readings. Try 04 for J/L or S/Z, 06 for I or J/L, 17 for Screw or J/L, and 20 for Branch or T. The fin on 02 hides one edge of its square, so it remains an O under every rule.

Of the 4,336 placements, 2,736 have a single reading, 1,216 have two and 384 have three. These are all the ambiguous cases.

| Possible shapes on the same four units | Placements |
| --- | ---: |
| I or J/L | 384 |
| J/L or S/Z | 192 |
| J/L or Screw | 384 |
| T or Branch | 256 |
| J/L, S/Z or Screw | 384 |

Each piece counts once. **Now** uses the displayed readings. Search can choose any legal reading to meet your ranges. **Lock shape** keeps a particular reading in a family search. A piece with no saved choice defaults to I whenever possible, then to its intrinsic shape if available. A turn can temporarily make a choice unavailable. Reconnecting the piece restores its saved choice when valid.

To build a complete **20-I** example, open **Choose packing**, clear filters and release any locks, select **Unfoldable**, **All 4D connections** and **All 20 straight**, then generate. Every such cover uses eight 4C–3C–4C–3C paths, eight 3C–2C–3C–2C paths and four 2C–1C–2C–1C paths, up to reversal. Only the last group has to span cells. **Physical fit** cannot accommodate all twenty because no single layout permits enough center pairs.

### Demo

Choose **Demo** in Explorer to build another packing from the current board, even if some pieces are loose. Demo uses the current physical or 4D filters, ignores the pin and suspends the locks for its searches. It tries to retain an intact piece in place, then to keep its shape, before relaxing that preference. It stops with a message if the search budget runs out.

**Choose packing → Search space** selects the targets. **Physical fit** and **All 4D connections** work in either view. The view at the start of Demo selects the moves, independently of the keyboard layout.

- **Physical** shows each 3to4++ action in order. Follow the move beside the piece name, including any fin flips, slides, outer-slice transfers, rolls and gyros. Each action takes one Demo interval and gets its own undo entry. A 4D target can finish with split pieces on the physical puzzle.
- **4D projection** uses the full set of 48 directed cell turns. If you stop partway through unfolding, Demo uses physical moves below 50% and 4D moves from 50% onward.

The current piece moves to the target through legal turns. Other pieces may move along the way. At each checkpoint every piece counted as placed is on its target footprint. Once all 20 are placed, Demo takes a short break and searches again.

- Demo uses Explorer’s whole and loose styles throughout playback. **Highlight** toggles emphasis on the current piece without dimming the others. You can also change it under **Settings → General** (118).
- Use **Pause** to inspect a stage. Orbit and zoom use a temporary camera. Hiding the tab pauses the tour.
- **Stop**, Escape or taking a manual turn leaves the puzzle at the last committed state. The camera, selection and locks are yours again. The clock menu’s **Demo start** entry recovers the original board and undo history during the session. **Reset** returns to the last completed target once there is one.
- **Settings → General** controls time per turn (116, 100–2,000 ms) and camera spin (117, 0–360°/s). Demo spins around the longer axis of the puzzle canvas, horizontal in a wide view and vertical in a tall one. Resizing the canvas updates the axis. Zero stops the spin. Reduced motion disables spin and turn interpolation.

### Controls and projection

In Explorer, **Keep in view** beside the expand button keeps the puzzle on screen while you scroll to the turn controls. On small screens the button shows only its icon. **Settings → General** (119) saves the same preference. On wide screens the controls already scroll separately.

Tap a unit to select its piece. In **Turn** mode, hover over the puzzle to see a cell outline and its available turn rings. Start a drag on a cubie and move in the direction you want that spot to travel. The chosen ring turns gold. Release to turn, or return to the starting point to avoid committing a turn. Right-drag or drag empty space to orbit. Scroll or pinch to zoom.

In **Physical**, the section under the pointer chooses the cell. Pin a label or hold a keyboard grip to turn a different cell sharing that cubie. Left and Right have three rings each, Inner and Outer have one, and the four fin cells allow half-turns. **Flip + 180°** means the fins will align first. One Undo restores the whole gesture. The **Turns** tab also includes gyro regrips, rolls, magnets and all 48 directed cell turns. Projected plane names use the displayed coordinate frame before visual projection. An XY+ turn sends (X, Y) to (−Y, X).

Under **View**, **Outline highlighted cell** and **Show available turn rings** start on and work independently of the floating labels. Explorer and Start A each save both preferences. Target B has the outline control only because it is read-only. The rings appear in either settled representation when turns are available.

**Cell labels** shows or hides the floating signed axes in Explorer. In the solver, the **A** and **B** tag buttons control Start A and Target B independently. Narrow screens show the toggle for the visible board. Hover or use keyboard focus to outline all 27 units in a cell, even across different pieces. Click or tap to pin an outline. Choose the same label again or press Escape to clear it. A physical cell can occupy separate parts of the puzzle. In 4D the outline follows the visible stickers for that cell, including the +W tray. Each visibility preference is saved separately under **View → Floating cell labels** (Explorer 1023, Start A 2023, Target B 3023). Edit `cellLabels` in [startup-defaults.mjs](web/ui/startup-defaults.mjs) to change the initial setting.

To follow a single piece, select it, choose **Isolate** and drag the **Physical** to **4D projection** slider. Pause around 25% to see each unit split in place into one sticker per nonzero coordinate. With **Mark units A-D** on, short lines trace the departing stickers back to their unit. Copies of that unit share its letter. Around 78% the stickers form separate 3 × 3 × 3 cells. The last part of the slider applies the configured perspective and joins touching segments. Drag backward to see which stickers belong to one physical unit.

At the default projection the seven visible cells contain 189 stickers, with 27 in the interactive +W tray. **View** changes the layout, frame, camera distance, cell separation, sticker size, XW / YW / ZW rotations and culling. The +W tray always refers to the original signed cell. Turning off culling reveals all cells when the viewing direction changes.

### Desktop keyboard

**Turns → Keyboard** and **Settings → General → Puzzle keyboard** (115) control the same preference. **Follow view** switches from 3to4++ to Hyperspeedcube at 50% of the transition. Alternatively, select either layout for both views, Hyperspeedcube RKT, or Studio shortcuts only. Open **Keyboard guide** under Turns for a reference.

Hold a cell key to preview its outline, then tap a twist key. On a QWERTY keyboard, try holding **F** and pressing **I**, then **K** to reverse. The same keys work on Start A when you are inspecting Target B. Keyboard turns participate in undo and redo.

| Hold | Cell | Tap | Local twist |
| --- | --- | --- | --- |
| W / E / R | Left / Up / Back | I / K | x / x′ |
| S / D / F | Front / Inner / Right | J / L | y / y′ |
| C / V | Down / Outer | O / U | z / z′ |

Any grip can be combined with any twist in the 4D layout. Hold a side cell and tap **Space** to bring it to Inner.

- [3to4++](https://github.com/rayzchen/3to4pp/blob/main/control.cpp) uses the physical constraints. Left and Right allow all twists. Inner and Outer take I/K. Up and Down take J/L for half turns. Front and Back take O/U for half turns. From behind, left/right and front/back swap and x and z reverse. With no grip, I/K roll and Space transfers the outer slice. M and period slide the fins, and comma flips them.
- [Hyperspeedcube 1.0.12](https://github.com/HactarCE/Hyperspeedcube/blob/v1.0.12/src/preferences/default.yaml) supports all 48 directed turns. Hold Shift for two layers, Alt or 2 for the middle slice, or any combination of 1, 2 and 3 counting from the gripped cell. Hold X in place of a cell key to rotate the whole puzzle.
- **Hyperspeedcube RKT** gives common turns dedicated keys. See the optional RKT section of the guide for the assignments. In this preset, T, H, Z and Y perform puzzle moves. Use Ctrl+Z and Ctrl+Y for history.

### Studio shortcuts

| Key | Action |
| --- | --- |
| T | Switch between Turn and Orbit |
| H | Fold or unfold |
| [ and ] | Previous or next set |
| Z / Y or Ctrl+Z / Ctrl+Y | Undo or redo |
| Home | Recenter the camera |
| Left / Right | Slide the fins |
| ? | Help |

**Settings** includes General, Explorer, Start A and Target B. Search inside a profile by label, field or ID. Hover or tap **(?)** for IDs. Change the defaults in [startup-defaults.mjs](web/ui/startup-defaults.mjs). Saved values take precedence. **Reset graphics** preserves positions and filters.

### Models, palettes and outlines

Use the shortcuts under **Pieces** for the active board or select **Explorer**, **Start A** or **Target B** in **Settings**. Each profile saves its own appearance.

**Models** has separate opacity sliders for whole and loose pieces. Turn on **Style loose pieces separately** (1027, 2027 or 3027) to give each group its own model, size, lighting, edges, solid assignments and outline styling. The first time you enable it, the loose style copies the whole style. Switching it off keeps your choices for next time. Both groups use the same palette, camera and spacing.

Four units connected in 4D form a whole piece even if a physical fold separates them. A cellbound piece lies entirely in one of the eight signed cells. **Choose packing → Placement and geometry → Across cells** with a minimum of 1 requests a packing with at least one piece that has no shared cell. All three shape rules use the same 4D grid adjacency. A turn can leave a piece loose, in which case **Explode** and the inspector show its units in their current physical arrangement.

To change the defaults for all three profiles, edit the fourth entry in each row of [startup-defaults.mjs](web/ui/startup-defaults.mjs). Look for `models` for the rendering style and `projection` for the 4D camera, cell spacing, sticker size, rotations and visibility. The `startView` row in `common` chooses whether new packings open in `physical` or `projection`. After rebuilding and reloading, **Reset profile** applies the new values to the selected profile and replaces its custom settings.

- **Models** defaults to **Angular (Tengen)**. It joins touching units at zero physical gap and has controls for cubie size, bevel width, O rings and the opening. **Blocks** and **Gameboy** remain selectable. Gameboy puts raised patterns on individual cubies. Each family alternates in ascending piece number order, starting with S, J and left screw. Five S/Z pieces display S, Z, S, Z, S. The same motif follows all four units, repeated stickers, the inspector and Explode.
- **Balls & Solids** in **Models** gives each piece a visual identity across splits, turns and projected copies. Choose a numbered preview, then select a sphere or one of the 31 Platonic, Archimedean and Catalan solids. Repeat any model, use one for all 20, reset the assignments or copy another profile’s assignments. Choose piece colors, grayscale or a uniform color and optionally keep orientation fixed during turns.
- **Transparency** applies to the joined surface of a piece. Physical gaps and disconnected ends stay visible. If individual borders are still visible, check the independent outline and wireframe settings.
- **Palette** lets you edit a numbered swatch with the picker or a hex value. **Studio** uses 20 OKLCH hues at 18° intervals, with lightness 74% and chroma 0.115. Adjust the sliders and select **Even spacing** for a different wheel. **Maximize contrast** searches for a large minimum distance between any pair of colors in OKLab. The closest pair and its distance update after each edit. **Keep color** protects a swatch during generation and copying. **Copy piece colors from** brings another profile's colors into this one. Use **Undo** while the editor is open to reverse a color change.
- **Outlines** controls whole pieces and disconnected units independently. Adjust color, thickness, opacity and shading. Reduce the corresponding model opacity under **Models** to zero to show just the silhouettes. Merge whole pieces to remove their internal borders. **Merge within the same set** also handles disconnected units. It enables **Merge across sets** for a shared perimeter. **Merge across projected cell views** joins overlapping cells in a single projection.

## Solve A to B

Choose **A to B Solver** and **New pair**. Both generated positions must meet the filters and share a family. Choose an individual endpoint in the picker to replace just that position. To generate against the other endpoint, enable its family checkbox. Independent or imported positions can be compared even if they are incompatible.

Turn A until it matches B up to a proper whole rotation. B is the reference. On narrow screens use the A and B tabs. **Demonstrate** constructs and verifies a path from the actual working position. Pause, step, scrub or save the path as JSON. Endpoints can be hundreds of turns apart along the constructed path. It does not guarantee an optimal solution. **Scramble A** starts from B and applies 20 random quarter-turns. **Reset** restores the loaded A checkpoint.

**Match piece IDs** defaults to on. Turning it off permits whole sets of equivalent composition and center ownership to exchange identities. Colors may differ at an unlabeled solution. The model tracks positions and group membership. It omits sticker twists, hardware collisions and bandaging constraints. Intermediate turns may separate groups.

## Save and restore

A launch or reload starts the active mode with a new packing or a compatible A/B pair. **Previous** immediately restores the last session, including moves, undo and redo, locks, cameras and both solver boards. You can also use **File → Recent packings → Previous session**. Earlier positions stay in the normal history. Switching modes during a session keeps both puzzles in place.

Startup tries the saved filters with piece locks released. If the search fails, the app opens a fresh physical packing or pair and keeps those filters for your next search. Cancel a startup search to stay on the saved puzzle.

The browser keeps both workspaces, reset checkpoints, up to 1,024 undo entries per board, cameras, settings, filters and selections under `packing-studio-4d.v1`. Playback resumes manually from the last committed position. Use **File → Back up workspace** before changing browsers or origins. Open a workspace JSON to restore both modes. **Save packing** exports the selected board as a compatible `fold-1` record. **Open JSON** also accepts a single original Rust packing record or a 20 × 4 array. Extract one line first for a JSONL stream.

## Test and deploy to GitHub Pages

```powershell
npm run check
```

This runs the same build, engine tests and headless browser checks used by the workflow. `npm test` builds and runs the engine and state checks. `npm run test:browser` runs Chrome or Edge against the finished build at a repository subpath. Set `BROWSER_PATH` if the executable is elsewhere. The browser tests use a disposable profile.

This directory is the Git root. The [Pages workflow](.github/workflows/pages.yml) validates pull requests to `main`. A successful push or manual workflow run on `main` deploys only `dist/`. Paths are relative, so both a project subpath and a custom domain work. The workflow excludes the Rust search tools, examples, tests and original HTML from the uploaded artifact.

1. Create an empty repository for this project on GitHub. Select **Settings → Pages → Build and deployment → GitHub Actions** as its publishing source. If the repository needs a first push before that setting appears, select it after pushing and rerun the workflow.
2. In this folder, make the first commit and attach the repository URL. For example, for an empty repository named `packing-studio-4d` under JazzerThighs use the following commands. Replace the URL if you chose another location.

```powershell
git add .github .gitattributes .gitignore package.json package-lock.json README.md docs physical-packing tools tests web
git commit -m "Build browser-based Packing Studio 4D explorer and solver"
git remote add origin https://github.com/JazzerThighs/packing-studio-4d.git
git push -u origin main
```

3. Open the address from the completed **deploy** job. Future pushes to `main` repeat validation and deployment.

## Project guide

The [implementation plan](docs/IMPLEMENTATION_PLAN.md) covers the bag prover, transparent pieces, Balls & Solids and the same-family Explorer Demo.

See [Architecture and search](docs/ARCHITECTURE.md) for mode extension, settings, sampling and path construction. [physical-packing/](physical-packing/) contains the original simulator and independent exhaustive Rust tool. Its [geometry notes](physical-packing/README.md), [NOTICE](physical-packing/NOTICE) and [Apache 2.0 license](physical-packing/LICENSE) describe the underlying reference data and credits.
