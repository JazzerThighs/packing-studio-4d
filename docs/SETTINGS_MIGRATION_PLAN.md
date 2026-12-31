# One Settings menu for Packing Studio 4D

**Status** · Implemented locally. The top-bar gear now owns all preference, rule and document settings. Current game, New game and For Science use the shared browser. Restart uses the committed rules and bag. Packing filters stay in place.

[Navigation](#what-the-player-sees) · [Controls to move](#which-controls-move) · [Page inventory](#page-inventory) · [Game rules](#game-rules) · [Milestones](#implementation-sequence)

## What the player sees

One **Settings** gear stays in the top bar in every workspace, including compact layouts. It opens the same dialog with the same categories. **Choose packing** and the packing filters stay in their existing workflow.

Follow the page model in `stack-it-up-3d/web/ui/settings-pages.js` and `settings-browser.js`. A page is a named destination with its own controls or links to child pages. Long editors scroll within their page. Give each page a stable address independent of field order.

| From Settings home | Next choices | Example destination |
| --- | --- | --- |
| Game rules | Current game or New game | New game → Geometry and bag |
| Explorer & Solver | Packing generation, Demo, Solver | Demo → Camera spin |
| Controls & camera | Explorer & Solver, Game, Painter, Bluetooth smartcube | Game → Drag and turns → Quarter-turn snap angle |
| Viewport & interface | Explorer & Solver, Game, Painter | Game → Fields and feedback → Pulse Active and Released fragments |
| Appearance | Packing boards, Game pieces, Painter profiles | Game pieces → Released → Models and opacity → Loose pieces |
| Current puzzle | Context of the open board, game or painting | Painter → Painted ID colors |

- **Desktop** · Show a sidebar with the active branch expanded, a breadcrumb, Back, search and Close. Keep the current page highlighted. At 900 px and wider, let players drag the title bar or use arrow keys on the focused title. Keep the panel within the viewport on resize, remember its position for this visit and restore it on double-click. Allow the sidebar to collapse. Use a transparent backdrop with no blur or dimming so edits remain visible on the live puzzle.
- **Phone** · Show the same pages one at a time. Replace the sidebar with child links and keep Back, the page title and Close reachable while scrolling. Wrap long names and use one scroll area. Keep the gear reachable when other header labels collapse.
- **Reopening** · Start at Home with the current workspace's relevant links first. Remember the last ordinary page per workspace during the visit. Return to it on reopen. Fall back to Home for a stale route, a closed draft or an unavailable board. Leave the workspace URL hash alone.
- **Navigation** · Back restores the preceding page, scroll position and focus, including search results. Escape clears search, then navigates back, then closes at Home. Close returns focus to the gear. Trap focus in the dialog and suppress puzzle hotkeys while it is open. Guard unsaved drafts on every exit path.

For example, type **bulk** once to compare separate entries for Explorer, Start A, Target B, Game and Painter. Choosing **Painter → Physical bulk gridlines** highlights the actual switch. It never changes the active mode or enables gridlines just to reveal a match.

## Which controls move

Audit every handler that edits a preference, including toolbar buttons, keyboard shortcuts and generated controls. Each setting gets one editable home. Remove alternate settings launchers as each section moves. The gear is the only way to open the browser.

| Current surface | Migration |
| --- | --- |
| Header and `#preferences` | Keep `#settings` and the dialog shell. Remove `#gameSettings`, the extra `#graphics` button, profile selector and horizontal tabs. Put reset actions inside the relevant pages. |
| Pieces and View | Retire `#appearanceShortcuts`, `#appearance` and `#quick`. Move selection style and floating labels to each board's Selection and guides page. Put Keep in view under Display. Put Use painted colors on the board's Palette page, available only for embedded colors. Preserve its per-profile session lifetime. |
| Turns and Demo | Move keyboard layout, default drag behavior and highlight to their canonical pages. Remove duplicate preference writes from the toolbar and the T shortcut. |
| Game HUD and Game tools | Move split fields, labels, compact HUD preference, drag behavior, Live rules and For Science editors into Settings. Keep the queue visible in both HUD sizes. Keep file operations and released-group lock actions in Game tools. |
| New game and top-out | Replace `#gameSetup` with the Game rules pages. At `#gameNew` and `#gameAgain`, offer **Restart with current rules**. Confirm before replacing progress. Use a fresh seed and the committed bag and rules. The confirmation can show the path to custom setup as plain text. Keep the top-out visibility preference. |
| Painter toolbar and File | Move the all-three model selector, including **Mixed**, into Appearance → Painter profiles. Move layout and the painted ID color editor into Current puzzle. Keep color sampling, hex input, copy, Apply and cancel. Swatches still select the brush instantly. |
| Manual board selectors | Put Explorer and Solver layout and frame selectors in Current puzzle, labeled with the affected board. Call the existing pose and Painter edit commands so undo, history and saved positions retain their meaning. |

**Packing filters stay put.** Keep `#picker`, its destination, search space, symmetry, presets, shape rule, family restriction, count and composition ranges, locks, clear and generation actions. Keep the Pieces shape-rule control that writes the same `w.filter.shapeRule`, per-piece interpretation and lock controls. Exclude filters from settings search, defaults and resets. The search node budget and the game's bag and geometry belong in Settings.

**Keep direct actions within reach.** Players still turn, regrip, zoom, go Home, switch Physical / 4D / Layers, select pieces or layers, change endpoints, play or seek, Hold, resolve placements, paint, erase, mask classes, undo and use files or Help without opening Settings. Turn / Orbit shortcuts can temporarily change the active tool. Keep temporary overrides separate from saved defaults, clear them on mode exit or a new default, and show which tool is active. Keep panel expansion and palette collapse as temporary actions.

## Page inventory

Use the existing definitions in [startup-defaults.mjs](../web/ui/startup-defaults.mjs), [painter-settings.mjs](../web/ui/painter-settings.mjs) and [settings.mjs](../web/ui/settings.mjs). The numbers below are existing search IDs. Retain keys, ranges, option values and defaults. Compact HUD now has ID 7025 and retains its existing storage location in the Game view.

### General, controls and viewport

| Branch and scope | Pages and settings |
| --- | --- |
| Explorer & Solver | **Generation** · node budget 113 and starting view 114. **Demo** · speed, spin, highlight 116–118, physical move set 124, target packings 125. **Solver** · playback speed, camera sync and piece ID matching 107–109. |
| Controls & camera → Bluetooth smartcube | Shared link, address history, calibration and live monitor. Show all Bluetooth devices 13001 applies for this visit. **Gyro & gesture monitor** provides inspection tools. **Gesture & gyro tuning** saves shared gesture recognition 13002–13005, smoothing 13006–13011, drift correction 13012–13016 and [puzzle control](SMARTCUBE_IMPLEMENTATION_PLAN.md) 13017–13019. |
| Controls & camera → Explorer & Solver | **Drag and turns** · gesture 102, sensitivity 103, quarter and half snap, clicked face and unrestricted Physical 120–123. **Keyboard** · 115. **Motion** · animation and turn/fold times 104–106. Keep each board's starting camera and projection with its appearance. |
| Controls & camera → Game | **Drag and turns** · 7102–7103, 7120–7123, turn button, threshold and orbit axis 7018–7020. **Keyboard** · 7115. **Motion** · 7104–7106. **Starting camera** · 7015–7017. **4D projection** · 7030–7039. |
| Controls & camera → Painter | **Drag and turns** · 12103, 12120–12123. **Keyboard** · 12115. **Motion** · 12104–12106. **Starting camera** · 12015–12017. **4D projection** · 12030–12039. |
| Viewport & interface → Explorer & Solver | **Display** · theme 101, resolution, background and gesture hints 110–112, keep Explorer in view 119. |
| Viewport & interface → Game | **Fields and feedback** · tint, X-ray, class marks 7002–7004, split and arrangement 7006–7007, placement glow, top-out shortcut and pulse 7021, 7022, 7024, compact HUD 7025. **Slot grid** · 7001, 7009–7011. **Layers** · plane, scale, overlap 7012–7014. **Guides and rendering** · bonds 7005, gap 7008, labels 7023, hover and rings 7051–7052, resolution 7110. **Physical bulk gridlines** · switch, width, color, opacity and three field switches 7054–7060. |
| Viewport & interface → Painter | **Guides and rendering** · bonds, markers, gap 12005, 12006, 12008, hover and rings 12051–12052, resolution 12110. **Physical bulk gridlines** · 12054–12057. |

### Appearance

Group the nine profiles under Packing boards, Game pieces and Painter profiles. Keep the board names visible throughout. Each row below uses **profile base + offset**. Generate only the controls supported by that profile.

| Profile group | Bases | Scope |
| --- | --- | --- |
| Packing boards | Explorer 1000, Start A 2000, Target B 3000 | Each owns its camera, projection, guides, bulk lines and materials. Keep the Target B turn-ring restriction. |
| Game pieces | Active 4000, Released 5000, Stack 6000 | Independent materials on one shared field. Keep Stack models for queue previews. |
| Painter profiles | Completed 9000, Incomplete 10000, Empty 11000 | Use `painterSections` for the exact subset. Keep Empty's color, solid selector and outline defaults. The all-three model command changes only model shape. |

| Child page | Applicable offsets and behavior |
| --- | --- |
| Selection and guides | 3–6, 8, 23, 51–52 for selection, X-ray background, hidden bonds, markers, gap, labels and hover guides on packing boards. |
| Models and opacity | 7, 9–14, 18–22, 24–28 for merging, edges, opacity, lighting, model, solids, loose styling and fold behavior. Game adds 1C opacity 53. Preserve per-slot solid previews, copy, reset and apply-all at 70 + slot. |
| Palette | 1–2, generator 60–63, custom colors 100 + slot, cell colors 200–207 and Game class colors 210–213. Keep OKLab tools, presets, hex editing, copying and undo. Painter uses its own color choices at 2 and 25 where supported. |
| Outlines and merging | 40–46 and 47–50. Keep dependencies between within-set, across-set and projected merges. |
| Physical bulk gridlines | 54–57 on each packing board. Keep these independent of piece outlines and the Game slot grid. |
| Starting camera and 4D projection | 15–17 and 30–39 on each packing board, including +W, rotations and culling. |

Use `pieceSlot` for both colors and solids. Preserve 20 packing slots and eight Game choices, including J/L at slot 2 and S/Z at 4. Leave Game slots 3 and 5 retired. Apply the extra `+300` only to supported loose model fields, outline fields and solid slots. Create the loose copy on first enable. Searching for a disabled loose setting must leave the profile untouched.

### Game rules

Use one set of pages and IDs with a clearly labeled **Current game** or **New game** draft. Carry forward the dependencies and validation in [game-setup.mjs](../web/ui/game-setup.mjs). Keep the draft in memory while navigating between rule pages. From other workspaces, let players browse the rule descriptions and explain that editing requires Stack It Up.

| Page | Controls |
| --- | --- |
| Geometry and bag | Geometry 8101, optional seed 8104, either screw hand 8106, virtual core 8107. Keep `gamePoolId` for O 8002, T 8003, Branch 8008, screws 8009 and 8010, J/L 8011, S/Z 8012 and I 8105. Retain Default, None, I practice and separate remembered bags per geometry. |
| Placement and practice | Priority 8102, open chooser on ties 8103, For Science 8108 and Choose next 8109. |
| Clears | Outer full and shell, middle enable, full and shell 8110–8114. Keep the middle master switch synchronized. |
| Gravity | Enable, whole layers, middle trigger, direction, timing and one step 8120–8125. |
| Release and reconstruction | Release, sizes 1–4, timing and selection 8130–8136. Connected groups, queue shapes and original choices 8140–8142. |
| Classic | Classic switch, fragments, banding, early lock, random single, whole rebuilding, release, selection, scattered settlement and shared cell 8150–8160. |

- **Current game** · Show setup-only controls as locked with a link to the New game pages inside Settings. Enable Apply only with a valid change, a current session revision, no pending choice, no turn in progress and no top-out. Dispatch one `rules` command. Warn when priority or every-turn gravity may re-deal Active.
- **New game** · Validate the seed, geometry, core, screw policy and nonempty legal bag. Keep I unavailable in Extrinsic. Only Start replaces the session and commits remembered bags. Give a clear replacement warning and preserve the existing save option.
- **Cancel or leave** · Confirm before discarding a changed draft, including when switching between Current game and New game. Cancel, Back, search and Escape never commit rules or advance the random generator.
- **Current puzzle → For Science** · Show Build, Hold and permitted Next replacements using the committed rules. Keep explicit Set buttons and the existing `replace` command. Recheck the session and selected slot before dispatch. A draft checkbox alone cannot authorize a replacement.

## Implementation sequence

The inventory, browser, profile migration and game editors are implemented. The automated checks cover navigation, mobile layouts, live preview, validation, cancellation, Apply, Start, Restart, replacement and save isolation. Run `npm run check` in the deployment environment before publishing.

Each milestone has an exit condition. Keep existing controls working until their replacement is ready. Remove the corresponding legacy bindings in the same change.

### M1 · Inventory and data access

1. Extract page definitions from `settings.mjs` into `web/ui/settings-routes.mjs`. Record route, parent, title, scope, profile, field or action, ID, aliases, availability and commit behavior. Derive controls and search entries from existing field definitions, including generated slots and rule IDs. Give repeated links one destination.
2. Add `web/ui/settings-sources.mjs` to read, change, reset and save by explicit owner. Replace the assumption in `web/app.mjs` that every edit targets the visible workspace. Reuse existing validation, camera reset, redraw and save paths. Invalidate cached references after a restore.
3. Keep each existing save boundary intact.

| Owner | Storage and isolation |
| --- | --- |
| Explorer & Solver | `packing-studio-4d.v1` → `data.settings`. Preserve filters, boards, previous session, undo history and the `packing-studio-4d/1` backup format. |
| Game | `stack-it-up-4d.preferences` holds settings, bags and view state. Preserve camera, blend, map and compact values. Only game commands or an explicit start may change gameplay through Settings. Protect `stack-it-up-4d.game` and its recovery copy. |
| Painter | `packing-studio-4d.paint.v1` stores settings alongside the draft. Preserve painted IDs, colors, selection and geometry. Keep `paint-1` and `fold-1` file behavior. |

Opening, searching and paging must work from a direct Game or Painter launch without calling `go`, `loadPackings`, `newGame` or starting a worker. For an unopened workspace, read just its preferences. On an explicit edit, validate the saved version, check for conflicting changes and patch only the relevant preference fields. If no record exists, stage the edits in a versioned preference-only key until the owner's first successful save. Never create a partial board or draft. Respect protected saves and report write failures. Require the active workspace for commands that need a live session or document.

**Exit** · Every current setting has a unique destination and owner. Every remaining toolbar control is classified as a filter, a command or a temporary tool. Reading metadata leaves storage untouched.

### M2 · One browser and search

Build `web/ui/settings-browser.mjs` around `#preferences` in `web/index.html`. Update `web/style.css`, `web/game.css` and `web/painter.css` for the shared header and responsive navigation. Use the 3D app's `setting-hints.js` and `setting-default.js` as references.

- Search all branches by title, path, label, key, option text, aliases and exact ID. Accept three to five digits, including `123`, `#7024` and `sid 12054`. Require all words, ignore case, show result counts and include the full scope on each hit. Route shared rule hits to the active draft and setup-only hits to New game, honoring the discard guard. Shared hits default to Current game when no draft is open.
- Mount only the selected page. Open a result at its actual control. Explain unmet prerequisites and link to the controlling field. Keep the existing **(?)** ID lookup accessible by keyboard, touch and hover.
- Show the focused setting's published default. Reset one field through its normal handler, including Alt+Backspace when focus is on an eligible control. Name the scope of profile, shared and graphics resets. Preserve each existing reset's reach and require confirmation for broad resets. Never reset packing filters, rules, bags or painted document colors through a graphics reset.

**Exit** · One gear works in all four workspaces. Searching, Back and Close work with keyboard and touch. A search never mounts a second copy of an editor.

### M3 · Views, profiles and Painter

Move the common rows and all nine profiles. Adapt `palette-editor.mjs` and `solid-editor.mjs` to the selected owner. Preserve editor state during internal navigation and dispose listeners and previews on close. Update `inspector.mjs`, `keyboard.mjs`, `demo.mjs`, `game-views.mjs`, `painter.mjs`, `paint-tools.mjs` and `app.mjs` as controls move. Remove the quick renderer and its refresh calls. Apply visual changes immediately and refresh only affected views.

**Exit** · No appearance or input preference is edited outside Settings. Start A and Target B, the three Game profiles and the three Painter materials remain independent. Pulses, reduced motion, physical bulk lines and grid visibility retain their behavior.

### M4 · Game setup and live editing

Move the rule pages and contextual editors into the shared browser. Adapt `game-setup.mjs`, `game-session.mjs` and `game.mjs` to accept explicit drafts and commands. Remove the setup dialog, Live rules launcher and search redirects. Keep save, load, share, recovery and early locking usable independently.

**Exit** · Starting, restarting, applying and cancelling have distinct effects. A player can inspect every rule without changing a game. No secondary settings menu remains.

### M5 · Coverage, cleanup and deployment verification

- Compare the route inventory with all static and generated settings in `tests/settings.test.mjs`. Flag missing destinations, duplicate IDs, incorrect owners and reuse of retired slots. Check conditional variants with loose styling, solids, Classic and For Science enabled and disabled.
- Update `tests/browser.mjs` to use the top gear and page paths. Exercise all four entry modes, narrow portrait and landscape at 320 × 568 and 568 × 320, keyboard focus, Escape, long labels, settings search and scoped resets. Inspect the Game queue and Painter tools after closing.
- Round-trip existing saves and backups. Compare filters and packing results under unchanged criteria, previous positions, pending choices, queue, seed progression, remembered bags, painted colors and undo history before and after browsing. Cover a second tab, protected saves and unavailable storage. Run `npm run check` during deployment verification.
- Remove obsolete selectors, dead CSS and old menu instructions. Update the README, in-app guides, tooltips and [architecture notes](ARCHITECTURE.md) to use the final paths.

**Done** · One persistent top-bar gear reaches every setting, every ID leads to the correct control, and packing filters remain usable where players choose their packings.
