# Changelog

All notable changes to `@coolms/editor-angular` are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

This file starts at the version named below, which is what the registry
currently serves. Earlier alphas are deliberately not reconstructed: entries are written
in the same commit as the work they describe, and inventing the ones that
predate this file would be a worse record than not having them.

## Unreleased

## 2.0.0-alpha.11 (2026-12-31)

- **The tools of a document stand on tabs**: Home, Insert, Layout and View, one row of tools under their names. The tools of
  a table and of a picture come on a tab of their own, marked by its colour, while the caret is in one; it does not take the
  place of the tab in use, so the page stays where it is, and when it goes the tab before is shown again. The row can be hidden.
  On a phone the names stand at the bottom and the tools are drawn sideways. A message or a comment keeps its one row. A tool
  whose picture would have to be guessed says its name beside it, so deleting a row and deleting a column look different.
- **An editor's owner puts its own tools on a tab** (`CmsEditorToolDirective`, `<ng-template cmsEditorTool="layout">`), as the
  paper of a file on Layout.
- **The boxes of the table and picture tools** are as large as the other tools on a phone, and those of a picture follow the
  dark theme.
- **A host can say what typing turns into formatting** (`typingRules`): one unit whose rules run in place of those of every other
  unit, as `typingUnit` of `@coolms/editor-client` for a message. Without it nothing changes.

## 2.0.0-alpha.10 (2026-12-31)

- **It asks for `@coolms/document-engine` 0.1.0-alpha.14 or later**: lines beside a floating table end where they are drawn, also where the table reaches into the margin.
- **What is typed after a link is put in follows the link.** The link stayed selected when its window closed, so the next key
  replaced the linked words, or the address that had just been put in. With the caret in a link the window gives that link the
  new address, where it put a second one into the middle of its words; and closed without an answer it gives the text the keys back.
- **A floating table stands as far across the page as its file says**, also where that reaches into the margin, as in Word. It was
  moved back until it ended with the text: a point or two for a table at the edge of its column.
- **The tools of the toolbar say to a screen reader whether they are pressed**: bold, the lists, the alignments and every other
  that is marked when it applies to the text at the caret.
- **A new table in a Word file is drawn the way it is saved**: a plain line round every cell, the margins of Word's cells, no
  head row, and as wide as the text of its paper or the cell it stands in. It showed dashed lines and a bold first row, and the
  file had neither; on small paper the saved table ran off the page. On a page a new table is as it was.
- **A column more in a table whose columns state their widths gets its share**, and the table stays as wide as it was. The new
  column stated none: in the saved file it was a strip a few millimetres wide, or the table ran off the page.
- **A picture that stands beside the text keeps what the document says of it**: how the text goes round it (`data-wrap`), where
  it stands (`data-float`) and which drawing of the file it is (`data-kept-fragment`) come back from the editor as they went in.
  The picture is shown in the line, as before. A copy leaves the drawing to the first; a picture that is cut and put in elsewhere
  in the same text takes it along, and one from another document arrives without it.
- **A text opens where it was left** (`openAt`): the line at the upper edge of the desk, how far it was scrolled across and the
  zoom. The editor tells where the person is from their first move on (`placeChange`); keeping it is the application's, and
  neither is a change of the text. Whoever presses, types or scrolls before the place is known stays where they are.
- **The styles of a Word file stand in a panel beside the page**, as tiles with a sample of each, as a list or as samples only:
  a press gives one to the paragraph the caret is in. The panel is `cms-side-panel` of `@coolms/core-angular`; how it was left
  is kept for the person.
- **A style chosen for a paragraph shows at once**: its letters, spacing, indent and alignment, where the server says them
  (`inherited` and `shown...` of `paragraphStyles`). The letters stayed those of the old style until the file was opened again.
  A link in the paragraph goes along and keeps its own colour.
- **A paragraph its style centres stands in the middle** (`data-shown-align`), and the alignment buttons know it.
- A style is chosen by any id a file can hold, also one with spaces or letters of another script.
- **A line spacing is given to every selected cell** of a table. It went to the first of them alone.
- **One toolbar row at every width**: what does not fit opens from "..." over the page, and nothing moves for it. A document's
  tools stand as in Word: Undo and Redo, which are new, the style, the font, the text, then lists and the rest; a message or a
  comment keeps its profile's order. The tools of a table and of a picture are rows of the same kind.
- **A picture in the text takes its room when pages are laid out**: a page went on past the end of its paper by as much as the
  pictures of its text are high, and the page after it began too late. A picture stands on the line of the letters beside
  it, as in Word, and its line keeps the room under them. Needs the `@coolms/document-engine` that takes a picture in a line.
- **The bottom bar is the spreadsheet editor's**: the pages at its start, the view and the zoom at its end.
- Needs the `@coolms/core-angular` that has `cms-toolbar-row` and `cms-editor-statusbar`.
- **A line break that goes on below the floating tables does so, and stays in the file** (`w:br` with `w:clear`, a break
  with `data-clear`): the text after it stood beside the tables, and a save made it a plain break.
- **A line break inside a paragraph counts when pages are laid out**: the paragraph was counted one line short for each.
- **The leader of a tab is drawn**: the dots, dashes or line up to its stop, as before the page number of a table of
  contents. The room of the tab was there and had no height in a document laid out in pages.
- **A text the editor cannot give back whole is opened for reading only**, with a line that names what a save would have lost: an
  element, a class, a picture, a script. It holds for a stored template, which is written over its file; the source can still be
  edited where the profile offers it, and shows the text as it is stored. `holdsBackLosses` turns it on or off. A template with a
  section or a plain picture lost it silently at the first save. The two texts have to be the same, one thing after the other, and
  the marks of a template sign for sign: a brace written as an entity, which shows a mark, is not the brace that makes one. What the
  editor adds to every table, link and list item is let pass by name.
- **A link of a stored template keeps what it says of its window**: `target` and `rel` come back as they were read, and a link that
  names neither is given neither. Every link of a text got a new window and `nofollow` at its first save, whoever had written it. A
  link made in the editor gets them as before, and so does every link of a message or a comment.
- **A table is taken in the hand, as in Word**: left of a row and above a column the pointer is an arrow, a press selects the
  row or the column and a drag several; a handle at the corner selects the whole table. A drag of that handle moves a table of
  the text above or below other blocks, and a line shows where it will stand. Beside another table and at the end of the text it
  gets an empty paragraph after it: a Word file draws two tables with nothing between them as one. Above a paragraph that opens
  a page the line stands at its text, no longer at the foot of the page before. The handle says and shows both; that of a
  floating table, which stays where its file puts it, says only that it selects. The letters of all selected cells look alike;
  those of the last one had the colour of selected text.
- **The line between two columns, and the one under a row, follow the hand** at every zoom: what one column gains the next one
  gives, and the other columns stay. The line went too far on a page drawn large and widened the table.
- **The tools of a table and of a picture say what is selected now**: the height and the repeat of a row, and the size and the
  words of a picture, stayed those of the row or the picture that was selected first.
- **The table tools act on every selected row**: the height and the repeat on each page were set on one. Deleting every row or
  every column deletes the table, also with one column or one row selected, and an indent given to a column leaves the cells beside it alone.
- **The page stays under the hand**: the row of table tools came with the press and pushed the page down, so a drag over cells
  began in another row than the one pressed.
- **The handle at the margin drags a block again** and stands beside the page; a table has its own.
- **The zoom only draws the page**: a document is laid out once, at 100%, and its zoom draws the finished page larger or
  smaller. The browser set the lines anew at every zoom, and a table could stand a few points elsewhere at one than at
  another. It is laid out again when its fonts arrive, when it changes, for other paper and on a screen of another ratio.
  What stands at the top of the pane stays there when the zoom changes.
- **The page number is that of the page that is seen**: it follows the scroll, where it named the page of the caret. The
  buttons beside it bring a page to the top.
- **A file that opens is never seen with its pages too low**, not for one frame either.
- **A row keeps that its height is exact or decided by its content, and that it is not broken across pages** (`data-row-rule`,
  `data-cant-split`): a save dropped all three. A height given to a row sized to its content is heeded.
- **A space at the end of a line of a page hangs over its edge**, as in Word. It had to fit as well, so a word that just
  fits went to the next line.
- **Pages with tables break in the same place at every zoom**: the rows were measured with the lines of the zoom the page
  is shown at, so fitted to the width a table at the foot of a page could lose its last row to the next page, and a cell
  could be counted with one line more or less than it shows.
- **Every page starts at its top margin when a file opens**, not only once the zoom was changed: laid out twice before
  the first frame, the pages after the first began too low, and the last table of a page could run over its end.
- **A heading between two floating tables on one side of a page stands at the edge**, also where the first of them ends
  below the paragraph the second one hangs from. It ran beside the second table.
- **A table in the text of a Word file stands beside a floating table**, at the other side of the page, as in Word. It
  went below it, often to the next page.
- **A row of a table from a Word file is as tall as its text and the line the file states.** The browser draws a
  line in whole pixels of the screen: half a point took 0.75 pt at 100%, 0.45 pt at 167% and 2.35 pt at 32%, so a table was
  as tall as the zoom made it and what stands below it moved. And the lines of a floating table took the browser's rounded
  height, not the one the layout counted.
- **The lines of a table from a Word file take no room from its cells**: a row is as high as the file states and its line
  comes on top, as in Word, and half a line no longer comes off the text at the sides, as in OnlyOffice. Rows were half a
  point low, so what stands below a long table rode up, and a word that just fits its cell went to a second line. What a
  row states is saved as it came.
- **Text no longer runs down the narrow gap between two floating tables of a Word file**, letter under letter: a line
  gets one inch there or goes below the tables, as in Word. A heading over two tables stays over them at every zoom,
  also where its line spacing reaches into them; the browser put it beside or below them.

## 2.0.0-alpha.9 (2026-12-26)

- **Tabs and several spaces in a row stay in a document**, and a space at the end of a paragraph: opening one read each
  tab and each run of spaces as a single space, so words set apart ran together, and a save wrote that into the file. Only
  with `preserveDocumentFormatting`; a page is read as before.
- **It asks for `@coolms/document-engine` 0.1.0-alpha.11 or later**: line spacing as a Word file states it is laid out by
  it, and an engine before 0.1.0-alpha.10 passes over it.
- **The text of a table cell stands where its file says**: in the middle or at the bottom of a cell that is higher than it
  (`data-cell-stands`, `center` or `bottom`). It was drawn at the top. Only drawn: what the file says is kept as before.
- **A row or a column more looks like the one beside it**, as in Word: it takes the row's height, and each cell the
  borders, fill, alignment and paragraph format of the cell it is made from, its merged cells too, with what the file
  says of them and the editor has no field for (`data-keep`). It was a bare one, so a
  row more in a shaded table was white and had no lines. Tab in the last cell makes the same row. A row above one that
  repeats on every page repeats too, so the ones after it go on repeating.
- **The marks of footnotes and endnotes show the numbers the file gives them**: i, ii, iii, letters, symbols or a custom
  format, from the number the file starts at, and anew in each section or on each page where it says so (`noteNumbering`
  input: the document's and each section's). They counted 1, 2, 3 whatever the file said. A mark is laid out as wide as
  its number, and `noteMarks` tells a list of the notes the same numbers. Drawn only: nothing of it is saved.
- **An endnote is a raised number in the text**, as in Word, in place of a box with the word Endnote. It is kept as it
  came, as before; its Remove stands over the number while that is selected.
- **The windows for a link and an embed stay closed after Enter**: the key press that closed one went on to the button that had
  opened it, and an empty one opened again. The text was right all the same.
- The page break's and the section break's tooltips are written without a dash.
- **A page number in the text of a Word file stays a page number**: a page number, a number of pages and the number of a
  section's pages (`data-page-field`) are one piece in the text, with how they are written (`data-page-switches`) and
  their format around them, and a save sends them back. They were turned into the number last shown, the same on every
  page. The piece shows that number, is laid out as wide as it, and `#` where the file has none yet.
- **A link leads only where a link may lead**: `http`, `https`, `mailto`, `tel`, or an address with no scheme, by the
  rule every client shares (`linkMayLead`). A link to any other is read as its words, from a document, a paste or the
  source view, and pasted over selected words it takes their place as text; the link dialog refuses it and names the
  scheme. Needs `@coolms/ui-client` 0.1.0-alpha.32 or later.
- **An address linked with nothing selected stands in the text as it was typed**: one with a tag in it, such as
  `<b>`, was read as HTML and lost it.
- **What a Word file says and the editor has no field for goes back into the file**: a paragraph, a heading, a list item,
  a table's row and cell and a run of text carry the server's id for it (`data-keep`) through the edit, a split and a
  copy, and a save sends it back. Borders, small caps or turned text are then no longer lost by a first save. The id
  alone is carried; anything that does not look like one is dropped.
- **A paragraph a Word file has read from right to left is shown and laid out that way**: where the paragraph says it
  itself (`dir`, saved as it came) and where its style does (`data-shown-dir`, drawn only). Its list marker stands on the
  right, its list steps and Increase indent count from there, and an item read the other way inside it keeps its own.
- **A paragraph, a heading and a list item stand at the indent their file shows them at** (`data-shown-indent`): the one
  its styles and its list's level give, drawn and laid out and never saved, into the margin too. What the paragraph
  states itself stands over it, side by side. An item at another level, or a new one, stands with the items around it.
  Increase and Decrease indent start from where the paragraph stands.
- **A pasted or dropped picture is in the saved file**: a picture file, a screenshot or a picture copied by itself comes in
  with its bytes, and WebP, SVG and other kinds a Word file does not take become a PNG or a JPEG. One that is only a web
  address does not come in, is not asked for, and `picturesLeftOut` says how many. A picture without a size gets its own,
  made smaller to fit the page. A phone's photograph that only a note in it turns upright is stored upright.
- **A command for a picture chosen elsewhere**: `insertPicture(address, alt)` puts a picture of this site into a document as its
  bytes, as a paste does, where the selection ends. Nothing selected is replaced.
- **A picture keeps its link and can be given one**: a picture is given back inside the link it came in, a pasted one too, and
  the link button works for a selected picture. A server that does not know a link on a picture drops the link.
- **A picture the reader may not see keeps its place**: marked `data-out-of-reach`, it is drawn as a frame that says so and
  saved as it came.
- **An item stays in the list its file has it in**: the list's number (`data-list`) is kept on the item's paragraph and
  saved as it came, through a split and a move to another level, until the paragraph leaves every list. It is not
  carried into another document, where the number means another list. Whether the item names the list itself or is in
  it through its style (`data-list-own`) is kept with it. A paragraph taken out of the list its style names
  (`data-list-off`), in the file or by the person, stays out of it until a style is chosen for it.
- **An item at a deeper level with none above it keeps its level** (`<ul><ul><li>`): it was given an empty item above it
  and moved out a level. It is drawn and laid out at its level, and Shift+Tab moves it out one level at a time.
- **A list item keeps the format a Word file gives its paragraph**: its style, spacing, indent, tab stops, mark and
  alignment, handed to the paragraph the item holds. Its spacing is drawn and laid out as the file shows it, a
  neighbour of the same style closes up where the file asks for that, and its left indent replaces the list's step.
- **A paragraph's own indent narrows its lines in the layout** as it does on the page, and a list in a table cell is
  laid out item by item.
- **An empty paragraph is as tall as its mark** (`data-mark`, Word's `w:pPr/w:rPr`), drawn and laid out, and what is
  typed into it takes the mark's size, weight and font, as in Word. The mark is kept and written back as it came.
- **A paragraph and a heading are spaced as their file shows them** (`data-shown-spacing`), in the text as in a table:
  the space before and after and the line spacing the file's styles give, drawn and never saved. A paragraph's own
  spacing stands over it, and a paragraph given another style no longer shows the old one's.
- **Line spacing is of the font's own line, as in Word**: 1.15 or 1.5 lines were drawn as that much of the font's SIZE,
  which is a fifth shorter. The layout is told the spacing as the file states it and the line it measures is drawn.
  Needs @coolms/document-engine with `BlockStyle.lineSpacing`.
- **Text is laid out in the font, size and weight it inherits**: a paragraph's and a character style's inherited values
  reach the layout, in a table cell too, and a heading's runs are measured in the heading's weight.
- **A floating table that goes to the next page goes there whole**: a page that opens with its paragraph was opened after
  the table, whose last rows were left over the foot of the page before and in the gap between the pages.
- **Two floating tables on one side of the page stand where the file places them**, one over the other where it lets
  them: as CSS floats they may not meet, so the second was drawn at the other side, and the text went below both.
- **A row is drawn as tall as its file states**: a row height (`data-height`, Word's `w:trHeight`) is drawn as a floor, as Word draws an at-least height and as the layout already counted it. Before, the layout and the page disagreed about every such row (in one test file: 24px counted, 19.7px drawn), so its tables came out short and whatever was anchored below them sat high. Drawn by decoration: nothing is added to the saved HTML.
- **A floating table moved down from its paragraph lands where the layout put it**: where earlier floats left its box too little room at its paragraph, CSS moved the box down whole, its top margin with it (on the first page of a test file: 22px low). The push is measured after drawing and taken off its margin, once per layout pass; a table still off after that is left as drawn and named in one debug line.
- **A table from a file draws no space of its own**, as in Word, where the paragraphs' spacing does that work, and as the layout counts it: the editor's .5em/.75em around such a table (and every floating one) is gone. Once rows were drawn at their stated height, it was a 19px drift per table that put a page's last rows past its bottom margin (in one test file: 20 table lines outside a page, now 2). Tables written in the editor keep their space.
- **The sheet is fitted and laid out again only when the editor's width changes**, never when only its height does: a host that grows with its content no longer answers a redraw with another layout.
- **A table of a Word file stays that table when another is deleted or it gets a row**: it carries the server's id for
  what its file says of it (`data-keep`), its style, caption and place on the page, through the edit and in a copy.
  Paired by their order and shape alone, a deleted table gave its look to the next one, and a table with a row more lost
  its own. Its rows and cells carry one as well, for turned text and margins of a cell. Only where a document is
  edited.
- **A section break keeps which section it ends**: the value of `data-section-break` stays with the break through an
  edit, an undo, a move and a copy, for a host that pairs the sections with a file's. It was emptied at opening.
- **Words for the Word profile's paragraph buttons**: Increase indent, Decrease indent, and the four line spacings
  (Single, 1.15, 1.5, Double), for a host with no catalogue of its own.


- **The font, size and style boxes show what applies at the caret, as Word shows them**: a paragraph with no style of its own shows the file's default paragraph style (`paragraphStyles[].default`), and a run with nothing of its own and nothing inherited shows the document's own font and size (new `documentDefaults` input). "Default" and "No style of its own" stay only for a host that states no document defaults.
- **A tab goes to its stop, as in Word**: a paragraph's own tab stops (`data-tabs`, kept and written back as the file states them) are merged over its style's (`paragraphStyles[].tabs`) as Word merges them, a clear removing the style's stop; past the last stop a tab goes to the document's default interval (`defaultTabStop` input, Word's half inch when absent). The layout places each tab and the page draws it at that width, leaders included. Needs @coolms/document-engine 0.1.0-alpha.9 (now required).
- **A lifted floating table stays below the top margin of its page**, as @coolms/document-engine 0.1.0-alpha.8 (now required) places it: a paragraph at the head of a page no longer carries its table up onto the page before.

- **The editor builds on @coolms/document-engine 0.1.0-alpha.7**, which starts a table in the flow below the floats on its page.

- **A floating table placed from the page or the margin is drawn there**: the engine is told the page or the margin as its base, and the table is drawn where the laid-out page puts it, down (or up) from its paragraph. Before, such a table was drawn at its paragraph, so a heading after it landed beside or below it.

- **The pages break at the same rows at every zoom**: the page is measured at full size whatever zoom it is shown at. Measured at the shown zoom, a long table came out a page longer at 50% and 75%, from the small size rounding each line to whole pixels.

- **A paragraph style id may hold a dot** (`Heading1.Char`), as the server reads a file's styles; `paragraph.format`
  still refuses anything else (a space, a quote).

- **A floating table from a Word file is drawn beside the text** (`data-float`, its `w:tblpPr`): left or right in the
  column by its offset or alignment, moved by its offset from the text, with the clear space text keeps; the page
  layout is handed the same float on the paragraph after it, so pages break where it is drawn. A table placed from the
  margin or the page is drawn at its place in the text for now.

- **A table row is never laid out shorter than it is drawn, and moves to the next page whole**: its stated height stays
  a floor, and so does the height the browser drew (large text, spacing in a cell); each row is marked `cantSplit` for
  the layout (a row taller than a page still breaks), so none sits in the gap between pages.

## 2.0.0-alpha.8 (2026-12-19)

- 2.0.0-alpha.7 was tagged but never published; this version carries all of it. A line with no colour of its own is
  drawn black, as before.

## 2.0.0-alpha.7 (2026-12-19)

- **A selected picture has its own tools** under the toolbar, as a table has: its width and height in points (the other
  side follows, so the shape is kept), alt text, and Delete; nothing is drawn without a picture selected.

- **A Word document's table cells take borders and fill from the table menu**: all, outside, inside, none or one side,
  with Word's widths and a colour, and a cell fill; kept as the cell's own (`data-cell-lines`, `data-shading`) and drawn
  over what the server resolved. The table's own borders (`data-table-lines`) are kept as they came. Page content's
  tables offer none of it.

- **A paragraph keeps its own style, spacing and indent from a Word file** (`data-style`, `data-spacing`, `data-indent`),
  written back as they came and drawn on the page; the drawing is never saved. `paragraph.format` sets them from the
  toolbar: indent in and out by half an inch (never past the margin, never a list item), line spacing 1.0, 1.15, 1.5
  or 2.0, and one of the file's paragraph styles.

- **A table from a file looks as its file says, also while it is edited**: its cells have the margins the file states, and
  Word's (none above and below, 0.19 cm at the sides) where it states none; the cells' own lines are drawn, a cell that
  states none has none, and the dashed guide lines stay only on a table with no line at all. A paragraph in a cell is
  spaced as the file shows it (`data-shown-spacing`). None of it is written back; a table written in the editor looks as before.

- The owner of a paged editor can add view controls beside the zoom (`cmsEditorView`), and the menu of a narrow toolbar opens from a chevron: three dots are the page's own menu.

- A document open for reading draws each table cell's own lines where the document states them (`data-lines`), in place of the editor's guide lines. They are never written back.

- **A run keeps the character style it names in its Word file** (`data-character-style`) through the editor and a save.

- **The toolbar of a narrow editor is one row** (under 640 pixels, a phone either way up): the buttons used most, large
  enough for a finger, and every other with the font controls in a menu at the row's end, so none is out of reach.

- **Two fingers scale the page alone**, not the toolbar and the bars around it: the sheet follows them, is laid out at the
  scale reached when they lift, and the zoom field shows it. Needs `@coolms/ui-client` 0.1.0-alpha.27 or later.

- **The Underline button has its name**, for a profile that lists `format:underline`.

- **A picture in a document is drawn at the size it has on paper**, where it was drawn a quarter smaller, and its two lower
  corners make it larger or smaller while it is selected: in proportion, never wider than the text, and back with one undo.

## 2.0.0-alpha.6 (2026-12-14)

- **Read only** (`readOnly`, default false): the editor shows its content and takes nothing typed, pasted or
  dropped; the toolbar is hidden. Switching it does not re-mount or rewrite the content, so a host moves between
  reading and editing in place; turning it on in the source view goes back to the visual view.

## 2.0.0-alpha.5 (2026-12-11)

Requires `@coolms/core-angular` 2.0.0-alpha.9 or later (the first release with FloatingMenus).

### Added

- Kept fragments: what the editor cannot edit in a document stays, as a locked chip naming what it is. It reads and
  writes `<div data-kept-fragment="ID" data-kind="KIND" data-label="LABEL">` (a block) and `<span ...>` (inline), with
  `data-removable` where it may be removed. No edit loses one, copies one, or brings in an id the document did not open
  with; one leaves only by `removeKeptFragment(id)`, which the host calls after asking the person. The chip's Remove
  raises `keptRemoveRequested` for that. On wherever `preserveDocumentFormatting` is.
- The grid picker, the slash menu and the table controls open in FloatingMenus.

### Changed

- A profile can name `underline`: the registry resolves it to the underline mark, so a toolbar button for it (and Ctrl+U) works in any editor, not only one editing a document.
- The editor loads one unit per extension name. When a profile's unit and an always-on one share a name (`underline` or `cmsTextAlign` on a document surface), the profile's is kept and the other is not loaded; before, both loaded and TipTap warned about a duplicate name.
- Pasted plain text keeps its structure: a single line break stays a line break, and a blank line starts a new paragraph (before, every line became its own paragraph and blank lines were lost). Inside a code block the text goes in as it is.

## 2.0.0-alpha.4 (2026-11-26)

Everything on the development line since 2.0.0-alpha.2, with 2.0.0-alpha.3's changes: alpha.3 was cut beside it and carried
only what its own entry names. An application must have `@coolms/ddoc` 0.1.0-alpha.1 now, and a theme that gives
`--cms-selected`, `--cms-selected-light` and `--cms-selected-text`.

### Changed

- katex `^0.19.1` (was `^0.18.11`, a deprecated release). Formulas render as before: ten, inline and display, give the
  same markup in both. An application that loads `katex.min.css` itself must load the 0.19 stylesheet with this version.
- `@coolms/ddoc` is a peer dependency, exactly 0.1.0-alpha.1: the section-break markup (`SECTION_BREAK_ATTRIBUTE`,
  `SECTION_BREAK_HTML`, `SECTION_BREAK_PATTERN`) comes from it. They are exported from here as before, the same values.
- The editor asks the server for its list of fonts only when it offers fonts (paged, and not in source mode), once. Every
  mounted editor asked before, and a person who may not read the list got a refusal for a control they are not shown.
- The selected family: the tints the editor mixed by hand from the mark
  (`color-mix` at 8, 14, 18 and 35 per cent -- the pressed toolbar button,
  the selected math node and form field, the grid picker's chosen cells,
  the picker's type card, the slash menu's current item) read
  `--cms-selected-light`, with `--cms-selected-text` on them; the table's
  selected-cell overlay, which must let the cell's content through, paints
  the mark itself at `opacity: .15`. The host theme refuses a hand-mixed
  tint of the mark from here on.
- Every selection mark reads `--cms-selected`, the host theme's token for
  "this one is selected", instead of `--cms-accent`: the pressed toolbar
  button's border, a selected node's outline and label (page break, section
  break, form field, math, table cell), the form-field picker's tab underline
  and picked type card, the grid picker's chosen cells and the slash menu's
  current item. The math node's selection was a literal Bootstrap blue and
  reads the token now. The theme aliases the token to the accent today; a
  rule that named the accent could not be re-themed apart from the buttons.

### Added

- `CHANGELOG.md` is in the package.
- Declares `bugs` so a page imported from this package, and the catalogue,
  know where a correction is filed. The registry filled the gap from GitHub when
  the manifest was silent; the declared field is the one that holds on any
  registry.

## 2.0.0-alpha.3 (2026-11-20)

2.0.0-alpha.2's code with the changes below, and nothing else.

### Changed

- katex ^0.18.11 (was ^0.17.0): GHSA-238p-pmpm-9mq7 (low; prototype pollution that bypasses `trust`) is cleared.
  Formulas render as before: katex 0.18 renames five classes (`base`, `strut`, `sizing`, `root`, `stretchy` gain a
  `katex-` prefix), and the markup is otherwise the same. Stored content carries only the LaTeX source, so nothing
  stored changes. An application that loads `katex.min.css` itself must load the 0.18 stylesheet with this version.
- `engines.node` names exactly the Node lines CI runs: `^22.22.3 || ^24.15.0 || >=26` becomes
  `^22.22.3 || ^24.15.0 || ^26.0.0`, so Node 27 and later are not declared until CI runs them. The published code does
  not change.
- Code comments name the grid layout's schemas and the document adapters by what they are, not by internal
  milestone ids.

### Removed

- The form-field picker's data source tab no longer shows a hint about richer data sources. The tab's help line
  states the format it takes: one choice per line, `value=Label`.

## 2.0.0-alpha.2 -- 2026-09-03

**A pre-release, carrying no compatibility promise.** Published under the
`alpha` dist-tag.

The rich-text editor: a Tiptap bridge with a pluggable action and extension
registry, paged layout, and DTMPL-aware widget transforms. The two registries
and the `ContentAdapter` seam are the public surface, so an application decides
what a toolbar button does and how content is stored without this package
knowing about media libraries or link pickers.

### Added

- `{comment}...{endcomment}` and `{comment:...}` in the DTMPL syntax
  highlighting, beside the existing verbatim handling.

### Fixed

- **`@coolms/document-engine` was declared an optional peer and imported
  unconditionally.** Paged layout is the only thing that needs it, and an
  editor used for ordinary rich text should not have to install a
  font-carrying layout engine to render a paragraph. It is now fetched when
  paged layout first runs; a consumer without it gets an unpaginated canvas
  rather than a package that will not build.
- `@tiptap/extension-image` and `@tiptap/extension-underline` were imported and
  never declared. They resolved inside the development tree and failed in a
  clean install.
