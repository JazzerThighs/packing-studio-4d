# Packing Studio 4D

Play Stack It Up or paint, explore and solve 3 × 3 × 3 × 3 hypertetracube packings in a browser. A full packing covers all 80 noncentral positions with twenty sets of four units. Packings are created locally. The site runs locally in the browser without a puzzle server, catalog download or native host. Bluetooth smartcube input is optional.

## Run locally

Open this folder as the project root in VS Code. Use Node.js 22 or newer and a current browser.

```powershell
npm ci --ignore-scripts
npm start
```

Open [Packing Studio 4D](http://127.0.0.1:4174/). The server builds on startup. After editing source, run `npm run build` again and refresh. Set `$env:PORT` before starting if 4174 is already in use. Serve the site over HTTP or HTTPS so imports and the module worker share an origin.

## Settings

Open the gear in the top bar from any workspace. Home links directly to the visible workspace’s appearance profiles. Search by name, option or ID, including **#7024** or **sid 12054**. Hover or tap **(?)** for a field’s ID. Focus a setting to see its default and use **Reset** or **Alt + Backspace** to restore it. **Back** and **Escape** retrace your steps. Close returns to the puzzle.

At 900 px and wider, drag the Settings title bar or focus the title and use the arrow keys. Hold Shift for larger steps. Double-click the title to return to the starting position. Hide the sidebar for more room. The puzzle stays clear and shows live changes behind the panel. The panel remembers its position until you reload the page.

You can change another workspace’s preferences without opening its puzzle. **Current puzzle** edits the open board, painting or game. Browse **Game rules** from anywhere. Open Stack It Up to apply changes or start a new game. Packing filters stay with **Choose packing** and **Pieces**. The **Turn** and **Orbit** buttons switch tools temporarily. Set your preferred drag behavior under **Controls & camera**.

## Bluetooth smartcube

Open **Settings → Controls & camera → Bluetooth smartcube** from any workspace. You can also search for **smartcube**. Use a browser with Web Bluetooth on HTTPS or localhost.

1. Wake the cube and select **Connect**. If the picker misses your cube, try **Show all Bluetooth devices** (13001). If asked for an address, enter the cube’s Bluetooth MAC and select **Connect** again.
2. Some cubes need a quarter turn and its undo to prove the connection. Wait for the face setup prompt before starting calibration.
3. Keep the same grip. Turn the top face clockwise and undo it, then do the same for the front and right faces (**U U′ F F′ R R′**). If the cube reports motion, hold it in your neutral grip. Optionally drag the small cube or use the arrow keys to set the resting angle. Hold Shift or check **Roll** for tilt. Choose **Confirm neutral**.
4. Watch **Live input** for the last ten calibrated turns and the gyro preview. **UFR reset** changes the assigned faces. **Gyro reset** recaptures neutral without repeating the six turns. **Calibrate** restarts the full sequence.

**Gyro & gesture monitor** shows raw, calibrated and displayed poses alongside the neutral and gesture zones. **Axis labels** puts all six signs on one visible layer. At rest, +X is Right, +Y is Up and +Z is Front. Drag the sphere to inspect it, or focus it and use the arrow keys. Leave one layer selected to enlarge it. The resting angle sets the diagnostic preview. Gameplay measures motion from the grip you held at **Confirm neutral**.

**Close Settings to play.** Rotate the smartcube to look around. Turn the same face in either direction **once for its cell, twice for Inner, three times for Outer or four times to deselect**. A different face starts a new count. The badge names the direction in your current view. With white on top and yellow underneath, flip the cube upside down while inspecting. Turning yellow now selects the uppermost cell. The puzzle's own labels rotate with it, so this cell can carry the Down (−Y) label.

Selection holds the camera still. In Physical, split cells gather into a single 3×3×3 block. Tilt the cube to preview the rotation in either view. With turn rings enabled, the active ring shows the angle. A deliberate whole-cube x, y, z or inverse turns the selected cell once relative to the camera and returns you to inspection. After x, the original front face is on top. Turn it to select Up without returning to neutral. Tap the badge or press Escape to cancel without making a move.

After selecting a cell, make **M, E or S** for its middle layer, in the direction of L, D or F respectively. Reverse the slice for the inverse. Use **4D projection** or enable **Allow all 4D turns in Physical** for all axes and slices. Solver edits Start A. Turn-only devices can select cells and pair slices.

**Gesture & gyro tuning** saves preferences for all four workspaces. Use the live speed readings to set **Minimum gyro move speed** (13018, 120°/s) above casual motion. Set the **Neutral motion cutoff** (13014, 6°/s) near resting speed for drift correction. The default slice window allows 125 ms for opposing reports. The 250 ms wide-turn window applies to diagnostics only. Disable **Control the puzzle with a smartcube** (13017) to use diagnostics alone.

The gear shows an amber dot during setup and a mint dot when ready. The connection stays active across workspaces until you disconnect, leave the page or lose the link. Reconnect manually after a reload. A turn-only cube works without a gyro.

See the [implementation plan](docs/SMARTCUBE_IMPLEMENTATION_PLAN.md) for the five layouts and the [controls library](docs/SMARTCUBE_CONTROLS.md) for event interfaces and tuning IDs. Mouse, keyboard and touch controls stay available. Verified manual addresses can be removed from the local history. The adapter also caches verified addresses by device for automatic detection. Neither is included in puzzle exports.

## Paint a packing

Choose **Packing Painter** in the workspace menu or open [the local painter](http://127.0.0.1:4174/#paint). Pick an ID from **01–20** and tap a hypercubie in Physical, 4D or Layers. One tap colors every sticker of that hypercubie, including any copy in the +W inset. Drag to orbit, pinch or scroll to zoom, and press **Home** to reset the camera.

- The fourth fragment advances the brush to the next ID with an open slot. The brush skips full IDs and wraps from 20 to 01. Undo and redo restore both the paint and the selected ID.
- Use the slider next to the view buttons to scrub between Physical and 4D. Play, pause or reverse the transition with the play and view buttons. The draft remembers the slider position. Finish folding or unfolding to turn a cell. Set the duration under **Settings → Controls & camera → Painter → Motion** (12106).
- Choose **Turn** or press **T** to drag a cell in Physical, 4D or the +W inset. The guides show the allowed turns. Drag the background or right-drag to orbit. **Regrip** changes orientation and gives access to the physical fins. **Orbit** lets you drag anywhere without painting. Either tool returns from Layers to the last puzzle view.
- **Turn** and **Orbit** use the puzzle keyboard. For example, hold **F** and tap **I** to twist Right, then **K** to reverse. The default layout follows the view. Change the keyboard and snap angles under **Settings → Controls & camera → Painter**. Find guides under **Viewport & interface → Painter**. Press **Esc** or choose a piece ID to return to Paint.
- **Hold 1, 2, 3 or 4** while editing to show only hypercubies with those sticker counts. Combine keys to show several classes. All other hypercubies disappear and the pointer passes through them. Tap the class buttons to pin a filter and **All** to clear it. Held keys temporarily override pinned filters. In Turn and Orbit the Hyperspeedcube layouts use **1–3** for layers. The class buttons still work and moves always include hidden cubies.
- **Settings → Appearance → Painter profiles** controls **Completed pieces**, **Incomplete pieces** and **Empty hypercubies** separately. Four connected hypercubies count as complete. Empty positions start white (`#FFFFFF`). Each profile has its own model, opacity and outlines. **Model for all three profiles** changes them together and shows **Mixed** when they differ. **Controls & camera → Painter** controls the shared camera and projection.
- **Settings → Viewport & interface → Painter → Physical bulk gridlines** controls the three lines between the Left and Right cells and the Inner and Outer slices. Toggle them or change their width, color and opacity (12054–12057). Class filters leave the lines visible. Painter saves these settings independently.
- **Color by → 4D shape** shows completed pieces in Stack It Up 3D’s Standard colors without changing the painted ID colors. Packing views follow the existing J/L, S/Z and F/D motif sequence. The game shares orange for J/L and green for S/Z, with separate colors for the right screw (D) and left screw (F).
- Open **Settings → Current puzzle → Painter** to change the physical layout or edit a painted ID’s color. Pick a color, enter a hex value or copy another ID’s color. Each ID keeps its own four slots and Tengen connections. The four dots under each ID show how many slots are filled. A warning mark means the four cubies are disconnected in 4D.
- **[** and **]** change IDs. Use **Pick** or **Shift-click** to sample an existing ID. Paint over a cubie to transfer it. While painting, **right-click** erases one cubie and **E** toggles the eraser. **Ctrl/Cmd + Z** undoes an edit or turn and **Ctrl/Cmd + Shift + Z** redoes it.
- **Layers** presents the 80 positions once each, with the stickerless core omitted. Empty positions show the sticker count and painted positions show the piece ID.
- **File** saves or opens a draft, copies the current Explorer position or clears the board. The painter autosaves separately from Explorer and Solver. Undo history lasts for this visit.
- At **80/80**, **Open in Explorer** adds your position to Explorer history. In Explorer’s **Palette** settings, **Use painted colors** switches between the embedded palette and your own appearance settings. Complete paintings save as `fold-1` JSON files, including the 20 colors.

Run `npm run test:painter` for the focused painter checks.

## Play Stack It Up

Choose **Stack It Up** in the workspace menu or open [the local game](http://127.0.0.1:4174/#game) after starting the server. Form the **Build** piece with four Active units in open positions. **Show fit** marks one example. Every allowed fit stays playable. A single match locks for 100 points and discards spares. With several matches, turn again to separate them or choose four and confirm.

**Build**, **Hold**, the next five pieces and **Score** stay together throughout play. On a wide screen, the game tools sit to the right of the puzzle. On a phone, the queue sits above it. Switch between **Turns**, **Camera** and **Fits** when space is tight. The status line shows your Active inventory by class, Stack occupancy and turn count.

Open **Settings → Viewport & interface → Game → Fields and feedback** to switch **Compact HUD** (7025) on or off. This keeps the queue visible while hiding the tools. The same page controls **Split Active and Stack** (7006) and the fragment pulse (7024).

- **Physical** starts with spheres on an empty puzzle. The number on each sphere counts its nonzero coordinates. Drag a cell to twist it, pin a label to choose a shared cell, or tap a unit to inspect it. Drag the background or right-drag to orbit. Pinch or scroll to zoom. **Home** resets the camera.
- **Drag to turn** in Physical, 4D or the +W inset. Each cell face is a continuous drag surface, including the gaps between pieces. If the cell has three axes, you can turn around either axis parallel to the face you grab. The first clear movement locks one axis until release. You can reverse on that ring. A green check means releasing will finish the turn. Pull back below the snap angle or press **Escape** to cancel.
- **Settings → Controls & camera → Game → Drag and turns** lets you change the 28° snap angles for quarter turns and half turns separately. Search for **clicked face** and turn off the limit to choose from all three axes on any face.
- **Active and Released fragments** pulse together every 3.2 seconds in Physical, 4D, the +W inset and Layers. The Stack stays still. Disable **Pulse Active and Released fragments** (7024) to keep the other animations. Turning animations off or enabling reduced motion also stops the pulse.
- **4D** shows several stickers for the same hypercubie. You can turn the outer **+W** cell in its inset. Play or scrub the fold between views in the camera controls. At intermediate positions drag to orbit and use the buttons for turns.
- **Split Active and Stack** shows the moving and fixed fields with linked cameras. **Regrip** changes both fields together without using a turn. Pink crosses mark overlaps. A spare may overlap the Stack.
- **Layers** shows each position once. The default XY sheets run across Z and up W. Change the sheet plane in Settings. A striped circle marks an overlap. On this map, **1–6** turn in button order.
- Choose X, Y, Z or W, select a signed layer or Middle, then turn in one of three planes. **Wide** includes the middle layer. Hover over a turn to preview its destinations. Arrow keys select the axis and layer. The virtual buttons include turns that the physical puzzle cannot perform.
- **Hold** or **Shift + H** swaps once per placement. Plain **H** also works outside RKT. **Ctrl/Cmd + Z** undoes turns and Hold back to the last lock. On a new deal, a sole fit locks automatically if all released groups can settle with it. A blocked fit stays playable.
- **Restart** asks before replacing your progress. It keeps the current rules and bag and draws a fresh seed. The same shortcut appears at top-out unless you disable setting 7022.
- **Settings → Game rules → New game** opens a draft. Use **Geometry and bag** to choose the geometry, pieces and optional seed. Use **Placement and practice** to change priority and the automatic chooser. **Save current game** downloads a copy before you replace it. **Start** commits the new rules and remembers the bag for each geometry. The seven default draws are O, T, J/L, S/Z, Branch, right screw and left screw. J/L and S/Z each accept both orientations and share one color and model per pair. The optional I requires Intrinsic or Unfoldable geometry.
- **Allow either screw hand** (setting 8106) lets you build either hand on a screw draw. It starts off. Each checked screw adds one draw per bag. Check just one screw with this option on for a single unrestricted screw per bag. The Stack records which hand you built.

For a short example, choose **Settings → Game rules → New game → Geometry and bag → Set up I practice → Start**. Make **−Y ZW+**, **Middle Y ZW−**, then **+W YZ+**. The middle turn moves the 1C units relative to Stack. The I crosses a seam and scores 100. This preset uses Intrinsic geometry, only I and seed 307.

To try a hook inside a screw, choose **Extrinsic**, **All 4D**, only **J/L** and **Right screw**, and seed **15**. Leave Wide off. Make **+X YW−**, **−W XY+**, **Middle Z YW+** to lock the screw. Then make **−Y XZ+**, **+X YZ+**, **Middle X ZW+**. The hook locks in the crook on turn six. To test either-hand play, swap Right screw for Left screw in the bag and enable **Allow either screw hand**. The same turns work.

**Settings → Appearance → Game pieces** has separate profiles for Active, Released and Stack. The queue previews use the Stack model. Press **(?)** for a setting ID, then search by that number. Shared controls include the keyboard layout, grid, turn speed and projection. Open **Help** for the physical and Hyperspeedcube key combinations.

In **Physical**, three thin black lines divide the bulk into the two three-unit cells (Left and Right), the Inner slice between them and the Outer slice at either end. Open **Settings → Viewport & interface → Game → Physical bulk gridlines** to change the width, color or opacity. You can hide the lines on the combined field, split Active or split Stack independently. The lines work even with the slot grid off.

### Clears and gravity

Open **Settings → Game rules → Current game**, then choose **Clears** or **Gravity**. Use **Apply** to commit both pages together. By default a full outer cell clears at 27 units and a middle slice clears at 26. **Outer shells** lets a cell clear with just its 26 boundary units. A shell also removes its center if occupied. Each completed layer scores once per batch.

Each completed layer scores **500 points**. Two intersecting full cells remove 45 units and score 1,000. Only settled Stack units count. After gravity, any newly complete layers clear in another batch.

By default whole layers slide one step toward the last eligible clear, carrying their gaps into an empty neighboring layer. A middle clear only triggers gravity if enabled. A step into the missing origin is blocked. Turn off **Move whole layers** to let connected fragments fall independently. You can also select away, Down (−Y) or a random direction per placement, apply gravity after every turn and lock, settle until blocked or switch gravity off.

### Release and reconstruction

**Game rules → Release and reconstruction** controls which sizes move with Active. After a cascade the default gives one random group per cleared layer while eligible groups remain. You can release once per new piece, release everything eligible after a clear, prioritize larger or smaller groups, or sample a random position. Empty and ineligible positions spend that attempt. Hold keeps the released groups and never repeats the draw.

Look for **R1**, **R2** and similar labels. Orange marks a group blocking the lock. Move it off the Stack and rebuild it in open positions alongside the new piece. Whole pieces with compatible origins can exchange units. With both shape restrictions on, the result must satisfy both. Original shapes also distinguish three-unit bars from elbows. Turn off **Require connected groups** to allow scattered settlement. On a crowded field with no dispersed deal, choose a pale preview and confirm with **Place here**.

To see release in three turns, select **Set up I practice**, change **Release and reconstruction → Release timing** to **One per new piece**, then start. Play **−Y ZW+**, **Middle Y ZW−**, **+W YZ+**. The I scores 100 and immediately becomes R1. Play **−Z XW+** to split it, then undo to restore it.

For a full clear, follow the [eight-placement J/L walkthrough](docs/STACK_IT_UP_PLAN.md#reproduce-a-clear-in-the-rendered-game).

### Find a placement

Green buttons show virtual turns that would lock a piece or offer a placement choice. **Fits → Show winning turns** cycles through these turns, starting with automatic locks. It selects the layer and previews the turn. Mint rings show which Active units to use and dashed circles mark the destinations. Use **Turns** to make the move. If no turn lights up, a placement may still be several moves away. Search for **7021** in Settings to hide the hints.

### Customize a running game

Open **Settings → Game rules → Current game** between turns. Finish or cancel an open placement choice first. Changes stay in the draft across rule pages. Apply them together, or use **Cancel** to discard them. If you leave the draft or switch to **New game** with changes pending, Settings asks before discarding them. Changing priority or switching every-turn gravity on or off can re-deal Active. Geometry, screw policy, bag and board size stay fixed until **New game**.

- **Placement and practice → For Science** enables Undo across subsequent locks, up to 100 commands. Apply it, then open **Settings → Current puzzle → For Science**. Select a piece and press **Set Build** or **Set Hold**. Hold also accepts **Empty**. Enable **Choose next piece** to edit the first preview with **Set Next**. Editing Build deals new Active units. Editing Hold keeps its use limit.
- **Classic release rules** lets you free broken fragments for one placement per clear, rebuild whole pieces, select groups by size, or release single units. A white square marks a band. A turn must move all or none of its units. With early locking enabled, use **Game → Lock a white group** to settle a ready band. Clears wait for the next normal placement. Disabling Classic keeps moving groups and removes their bands.
- **New game → Geometry and bag → Virtual core** adds a fixed 0C position for Extrinsic games. A full middle slice now needs 27 positions, and a shell needs 26. An inset shows 0C in the rendered views. It also appears at the center of Layers. Core placements become available when ordinary fits run out. A single ready fit locks on deal. For multiple fits use **Choose**, preview and **Place here**.

### Resume, save and share

Game saves the committed position in this browser, including the bag order, Hold, rules, random stream, pending choice and top-out. Reload starts a fresh Undo history. Appearance, cameras and bag preferences save separately. Explorer and Solver retain their own startup and Previous behavior.

Use **Game → Save game** to download `stack-it-up-4d.json` before starting over. **Load game** accepts the same file. **Share or paste a game** lets you copy a position as text and load it on another device. Use **Undo** immediately after importing to return to the previous game. If the browser cannot save or another tab changes this game, a warning appears. Keep a file copy before closing the tab.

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

Under **Settings → Explorer & Solver → Demo**, choose **Demo target packings** (125). **Follow packing search** uses **Choose packing → Search space** by default. **Require physical fit** selects only packings that assemble on a physical layout. **Allow all 4D connections** also permits packings that look split on the physical puzzle. Either choice works with both move sets and both views. Changing it leaves your packing filters intact.

Demo reads the view and move settings at the start of a run, independently of the keyboard layout.

- **Physical** follows **Settings → Explorer & Solver → Demo → Physical Demo moves** (124), independently of manual turns. **Unrestricted cell turns** is the default. It plays all 48 directed turns directly and shows the target layout at completion for a Physical fit search. **Canonical 3to4++** uses the original controls, including fin flips, slides, outer-slice transfers, rolls and gyros. Each action gets its own undo entry. A 4D target can finish with split pieces on the physical puzzle.
- **4D projection** uses the full set of 48 directed cell turns. If you stop partway through unfolding, Demo uses physical moves below 50% and 4D moves from 50% onward.

The current piece moves to the target through legal turns. Other pieces may move along the way. At each checkpoint every piece counted as placed is on its target footprint. Once all 20 are placed, Demo takes a short break and searches again.

- Demo uses Explorer’s whole and loose styles throughout playback. Enable **Highlight the current Demo piece** (118) under **Settings → Explorer & Solver → Demo** to emphasize the current piece without dimming the others.
- Use **Pause** to inspect a stage. Orbit and zoom use a temporary camera. Hiding the tab pauses the tour.
- **Stop**, Escape or taking a manual turn leaves the puzzle at the last committed state. The camera, selection and locks are yours again. The clock menu’s **Demo start** entry recovers the original board and undo history during the session. **Reset** returns to the last completed target once there is one.
- **Settings → Explorer & Solver → Demo** controls time per turn (116, 100–2,000 ms) and camera spin (117, 0–360°/s). Demo spins around the longer axis of the puzzle canvas, horizontal in a wide view and vertical in a tall one. Resizing the canvas updates the axis. Zero stops the spin. Reduced motion disables spin and turn interpolation.

### Controls and projection

To keep the puzzle visible while scrolling to the turn controls, enable **Keep Explorer puzzle in view while scrolling** (119) under **Settings → Viewport & interface → Explorer & Solver → Display**. On wide screens the controls already scroll separately.

Tap a unit to select its piece. In **Turn** mode, hover to see a cell outline and its turn rings. On a three-axis cell, each face offers the two axes parallel to that face. You can grab anywhere on the outer face, including a gap between pieces. The first clear movement locks one ring until release. Follow the arc, swipe along its initial direction or reverse on the same ring. To start with all three axes, disable **Limit drags to the two axes of the clicked face** in **Settings → Controls & camera → Explorer & Solver → Drag and turns**. Right-drag or drag outside the puzzle to orbit. Scroll or pinch to zoom.

The cell follows your pointer in **Physical**, **4D projection** and the **+W inset**. The gold ring shows the angle. A green check means releasing will complete the turn. Pull back below the threshold or press **Escape** to return without a move. **Settings → Controls & camera → Explorer & Solver → Drag and turns** has separate quarter-turn and half-turn snap angles for Explorer and Solver. Both default to 28°. Set them to 45° and 90° for halfway snapping. The gesture still follows your hand with animation disabled, and the release is then immediate.

In **Physical**, the section under the pointer chooses the cell. Pin a label or hold a keyboard grip to turn a different cell sharing that cubie. Inner, Left and Right turn about X, Y and Z. Outer turns about X. Up, Down, Front and Back allow half-turns. **Flip + 180°** means the fins will align first. One Undo restores the whole gesture.

Enable **Allow all 4D turns in Physical** for quarter turns in both directions around all three axes of every cell. Under **Settings → Controls & camera**, open **Drag and turns** for **Explorer & Solver** (123), **Game** (7123) or **Painter** (12123). Each defaults to off. This unlocks the drag rings, the Physical buttons and the 3to4++ keyboard, including the layer keys. The clicked-face preference still applies.

For the extra quarter turns, watch the rows gather into a 3×3×3 cell, rotate together, then slide back into the puzzle. Outer gathers three full plates on the side with the least screen overlap, using the camera at the start of the turn. During playback, off-center fins slide into position before the rows lift and return after the rows land. Left and Right open any fins mounted on the turning block first. These steps add time without cutting into the rotation.

When you drag one of these turns, the first 30° gather the cell. The next 60° turn it through 90°. You control the speed throughout the drag. The ring measures your gesture, so the green check can appear during the gather. Release to finish the move and seat the rows, or pull back below the snap angle to cancel. The entire turn counts as one move.

The **Turns** tab also includes gyro regrips, rolls, magnets and all 48 directed 4D plane turns. Projected plane names use the displayed coordinate frame before visual projection. An XY+ turn sends (X, Y) to (−Y, X).

In **Settings → Appearance → Packing boards**, choose a board and open **Selection and guides**. **Outline highlighted cell** and **Show available turn rings** start on and work independently of the floating labels. Explorer and Start A each save both preferences. Target B has the outline control only because it is read-only. The rings appear in either settled representation when turns are available.

Each board saves **Floating cell labels** separately under **Selection and guides** (Explorer 1023, Start A 2023, Target B 3023). Hover or use keyboard focus to outline all 27 units in a cell, even across different pieces. Click or tap to pin an outline. Choose the same label again or press Escape to clear it. A physical cell can occupy separate parts of the puzzle. In 4D the outline follows the visible stickers for that cell, including the +W tray. Edit `cellLabels` in [startup-defaults.mjs](web/ui/startup-defaults.mjs) to change the initial setting.

To follow a single piece, select it, choose **Isolate** under **Selection and guides**, close Settings and drag the **Physical** to **4D projection** slider. Pause around 25% to see each unit split in place into one sticker per nonzero coordinate. With **Mark units A-D** on, short lines trace the departing stickers back to their unit. Copies of that unit share its letter. Around 78% the stickers form separate 3 × 3 × 3 cells. The last part of the slider applies the configured perspective and joins touching segments. Drag backward to see which stickers belong to one physical unit.

At the default projection the seven visible cells contain 189 stickers, with 27 in the interactive +W tray. Change the layout and frame under **Current puzzle**. Each board’s **4D projection** settings control camera distance, cell separation, sticker size, XW / YW / ZW rotations and culling. The +W tray always refers to the original signed cell. Turning off culling reveals all cells when the viewing direction changes.

### Desktop keyboard

Set **Puzzle keyboard** (115) under **Settings → Controls & camera → Explorer & Solver → Keyboard**. **Follow view** switches from 3to4++ to Hyperspeedcube at 50% of the transition. Alternatively, select either layout for both views, Hyperspeedcube RKT, or Studio shortcuts only. Open **Keyboard guide** under Turns for a reference.

Hold a cell key to preview its outline, then tap a twist key. On a QWERTY keyboard, try holding **F** and pressing **I**, then **K** to reverse. The same keys work on Start A when you are inspecting Target B. Keyboard turns participate in undo and redo.

| Hold | Cell | Tap | Local twist |
| --- | --- | --- | --- |
| W / E / R | Left / Up / Back | I / K | x / x′ |
| S / D / F | Front / Inner / Right | J / L | y / y′ |
| C / V | Down / Outer | O / U | z / z′ |

Any grip can be combined with any twist in the 4D layout. Hold a side cell and tap **Space** to bring it to Inner.

- Studio extends the [3to4++](https://github.com/rayzchen/3to4pp/blob/main/control.cpp) layout. Hold **D** for Inner and tap **I/K**, **J/L** or **O/U**. Left and Right also allow all twists. Outer takes I/K. Up and Down take J/L for half turns. Front and Back take O/U for half turns. From behind, left/right and front/back swap and x and z reverse. With no grip, I/K roll and Space transfers the outer slice. M and period slide the fins, and comma flips them.
- [Hyperspeedcube 1.0.12](https://github.com/HactarCE/Hyperspeedcube/blob/v1.0.12/src/preferences/default.yaml) supports all 48 directed turns. Hold Shift for two layers, Alt or 2 for the middle slice, or any combination of 1, 2 and 3 counting from the gripped cell. Hold X in place of a cell key to rotate the whole puzzle.
- **Hyperspeedcube RKT** gives common turns dedicated keys. See the optional RKT section of the guide for the assignments. In this preset, T, H, Z and Y perform puzzle moves. Use Ctrl+Z and Ctrl+Y for history.

To turn the middle layer between Left and Right about X without a gyro, face the front and press **K**, **W+I**, then **F+I**. The roll carries the fins, and the last two turns restore the ends. For the middle layer between Inner and Outer, use **K**, **D+I**, then **V+I**.

### Studio shortcuts

| Key | Action |
| --- | --- |
| T | Switch between Turn and Orbit |
| H | Fold or unfold |
| [ and ] | Previous or next set |
| Z / Y or Ctrl+Z / Ctrl+Y | Undo or redo |
| Home | Recenter the camera |
| Left / Right | Slide the fins toward screen left or right, like M and period in the Physical layout |
| ? | Help |

Change the defaults in [startup-defaults.mjs](web/ui/startup-defaults.mjs). Saved values take precedence. The graphics reset on each appearance group preserves positions and filters.

### Models, palettes and outlines

Select **Explorer**, **Start A** or **Target B** in **Settings → Appearance → Packing boards**. Each profile saves its own appearance.

**Physical bulk gridlines** controls visibility, width, color and opacity for the three section boundaries independently of piece outlines and cell highlights. The Outer boundary follows the slice when you transfer it.

**Models and opacity** has separate opacity sliders for whole and loose pieces. Turn on **Style loose pieces separately** (1027, 2027 or 3027) to give each group its own model, size, lighting, edges, solid assignments and outline styling. The first time you enable it, the loose style copies the whole style. Switching it off keeps your choices for next time. Both groups use the same palette, camera and spacing.

Four units connected in 4D form a whole piece even if a physical fold separates them. A cellbound piece lies entirely in one of the eight signed cells. **Choose packing → Placement and geometry → Across cells** with a minimum of 1 requests a packing with at least one piece that has no shared cell. All three shape rules use the same 4D grid adjacency. A turn can leave a piece loose, in which case **Explode** and the inspector show its units in their current physical arrangement.

To change the defaults for all three profiles, edit the fourth entry in each row of [startup-defaults.mjs](web/ui/startup-defaults.mjs). Look for `models` for the rendering style and `projection` for the 4D camera, cell spacing, sticker size, rotations and visibility. The `startView` row in `common` chooses whether new packings open in `physical` or `projection`. After rebuilding and reloading, the appearance reset on the profile page applies the new values to the selected profile and replaces its custom settings.

- **Models and opacity** defaults to **Angular (Tengen)**. It joins touching units at zero physical gap and has controls for cubie size, bevel width, O rings and the opening. **Blocks** and **Gameboy** remain selectable. Gameboy puts raised patterns on individual cubies. Each family alternates in ascending piece number order, starting with S, J and left screw. Five S/Z pieces display S, Z, S, Z, S. The same motif follows all four units, repeated stickers, the inspector and Explode.
- **Balls & Solids** in **Models and opacity** gives each piece a visual identity across splits, turns and projected copies. Choose a numbered preview, then select a sphere or one of the 31 Platonic, Archimedean and Catalan solids. Repeat any model, use one for all 20, reset the assignments or copy another profile’s assignments. Choose piece colors, grayscale or a uniform color and optionally keep orientation fixed during turns.
- **Transparency** applies to the joined surface of a piece. Physical gaps and disconnected ends stay visible. If individual borders are still visible, check the independent outline and wireframe settings.
- **Palette** lets you edit a numbered swatch with the picker or a hex value. **Studio** uses 20 OKLCH hues at 18° intervals, with lightness 74% and chroma 0.115. Adjust the sliders and select **Even spacing** for a different wheel. **Maximize contrast** searches for a large minimum distance between any pair of colors in OKLab. The closest pair and its distance update after each edit. **Keep color** protects a swatch during generation and copying. **Copy piece colors from** brings another profile's colors into this one. Use **Undo** while the editor is open to reverse a color change.
- **Outlines and merging** controls whole pieces and disconnected units independently. Adjust color, thickness, opacity and shading. Reduce the corresponding model opacity under **Models and opacity** to zero to show just the silhouettes. Merge whole pieces to remove their internal borders. **Merge within the same set** also handles disconnected units. It enables **Merge across sets** for a shared perimeter. **Merge across projected cell views** joins overlapping cells in a single projection.

## Solve A to B

Choose **A to B Solver** and **New pair**. Both generated positions must meet the filters and share a family. Choose an individual endpoint in the picker to replace just that position. To generate against the other endpoint, enable its family checkbox. Independent or imported positions can be compared even if they are incompatible.

Turn A until it matches B up to a proper whole rotation. B is the reference. On narrow screens use the A and B tabs. **Demonstrate** constructs and verifies a path from the actual working position. Pause, step, scrub or save the path as JSON. Endpoints can be hundreds of turns apart along the constructed path. It does not guarantee an optimal solution. **Scramble A** starts from B and applies 20 random quarter-turns. **Reset** restores the loaded A checkpoint.

**Match piece IDs** defaults to on. Turning it off permits whole sets of equivalent composition and center ownership to exchange identities. Colors may differ at an unlabeled solution. The model tracks positions and group membership. It omits sticker twists, hardware collisions and bandaging constraints. Intermediate turns may separate groups.

## Save and restore

The first visit to Explorer or A to B Solver after launch or reload starts a new packing or a compatible A/B pair. **Previous** immediately restores the last session, including moves, undo and redo, locks, cameras and both solver boards. You can also use **File → Recent packings → Previous session**. Earlier positions stay in the normal history. Switching modes during a session keeps both puzzles in place.

Startup tries the saved filters with piece locks released. If the search fails, the app opens a fresh physical packing or pair and keeps those filters for your next search. Cancel a startup search to stay on the saved puzzle.

The browser keeps Explorer and Solver, reset checkpoints, up to 1,024 undo entries per board, cameras, settings, filters and selections under `packing-studio-4d.v1`. Playback resumes manually from the last committed position. Use **File → Back up workspace** before changing browsers or origins. Open a workspace JSON to restore both packing modes. **Save packing** exports the selected board as a compatible `fold-1` record. **Open JSON** also accepts a single original Rust packing record or a 20 × 4 array. Extract one line first for a JSONL stream.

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

The [settings migration plan](docs/SETTINGS_MIGRATION_PLAN.md) lists the menu paths and search IDs for all four workspaces. Packing filters stay with the packing controls.

The [Stack It Up 4D implementation plan](docs/STACK_IT_UP_PLAN.md) tracks game milestones. The [game core](docs/ARCHITECTURE.md#stack-it-up-game-core) handles dealing, turns, locking and history. The [placement study](docs/STACK_IT_UP_PLACEMENTS.md) covers minimum active inventories, relative center turns and how to separate simultaneous matches.

See [Architecture and search](docs/ARCHITECTURE.md) for mode extension, settings, sampling and path construction. [physical-packing/](physical-packing/) contains the original simulator and independent exhaustive Rust tool. Its [geometry notes](physical-packing/README.md), [NOTICE](physical-packing/NOTICE) and [Apache 2.0 license](physical-packing/LICENSE) describe the underlying reference data and credits.
