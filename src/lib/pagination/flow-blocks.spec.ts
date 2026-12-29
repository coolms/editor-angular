import { Schema, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { isFlowTable, type FlowBlock, type FlowFloatingTable, type FlowItem, type Page, type PlacedRow } from '@coolms/document-engine';

import { floatsOfPages, flowBlocksFromDoc, fontFamiliesIn, pageOpensAt, rowPositionOf, tablesBeside, type BlockBox, type FlowOptions }
    from './flow-blocks';
import { defaultTabPx, effectiveTabStops, parseTabTokens } from './tab-stops';

/**
 * Spec for the editor document -> engine flow mapping.
 *
 * Written for a defect: a top-level block reached the engine as bare spans,
 * so the layout stacked bare lines where the browser stacked boxes with margins
 * -- and a heading arrived at body size on a body line. The engine then believed
 * far more fitted on a page than did, and text ran off the paper.
 *
 * The numbers below are the ones measured off the real canvas: a body paragraph
 * is 14.6625px on a 17.8986px line with .75em (10.9969px) beneath it, and an h1
 * is 24px on a 28.8px line with .8em/.4em around it.
 */
/** What a paragraph of a file carries besides its text: its spacing and what its runs inherit. */
const FORMAT = Object.fromEntries(['ownSpacing', 'shownSpacing', 'shownSpacingFrom', 'inherited', 'paragraphMark', 'paragraphStyle', 'ownIndent', 'shownContextual', 'shownIndent', 'shownIndentFrom', 'ownDirection', 'shownDirection', 'shownDirectionFrom'].map((name) => [name, { default: null }]));

describe('flowBlocksFromDoc', () => {
    const schema = new Schema({
        nodes: {
            doc: { content: 'block+' },
            paragraph: { group: 'block', content: 'inline*', attrs: { ...FORMAT } },
            heading: { group: 'block', content: 'inline*', attrs: { level: { default: 1 }, ...FORMAT } },
            text: { group: 'inline' },
            pageField: { group: 'inline', inline: true, atom: true, attrs: { shown: { default: '' } } },
            footnoteReference: { group: 'inline', inline: true, atom: true },
            hardBreak: { group: 'inline', inline: true, attrs: { clear: { default: null } } },
            image: { group: 'inline', inline: true, attrs: { width: { default: null }, height: { default: null } } },
            // Enough of a table to exercise the row-height seam. Named exactly
            // as the editor's nodes are, because the mapper dispatches on those
            // names and a spec that renamed them would prove nothing.
            table: { group: 'block', content: 'tableRow+', attrs: { float: { default: null }, borderEighths: { default: null } } },
            tableRow: {
                content: 'tableCell+',
                attrs: { height: { default: null }, repeatHeader: { default: false } },
            },
            tableCell: { content: 'block+', attrs: { colspan: { default: 1 }, rowspan: { default: 1 }, colwidth: { default: null } } },
            bulletList: { group: 'block', content: 'listItem+', attrs: { outerLists: { default: null } } },
            listItem: { content: 'paragraph block*' },
            // Produces no flow item, which is what makes the document's child
            // index and the block index diverge -- see 'row handles' below.
            pageBreak: { group: 'block' },
        },
        marks: {
            // Named exactly as the editor names it: the mapper dispatches on
            // the mark's type name and a renamed one would prove nothing.
            coolmsTextStyle: {
                attrs: { fontFamily: { default: null }, fontSize: { default: null }, inherited: { default: null } },
            },
            bold: {},
        },
    });

    const paragraph = (text: string): ProseMirrorNode =>
        schema.node('paragraph', null, '' === text ? [] : [schema.text(text)]);
    const heading = (level: number, text: string): ProseMirrorNode =>
        schema.node('heading', { level }, [schema.text(text)]);

    /** The item at an index, as the paragraph the test knows it to be. */
    const blockAt = (items: readonly FlowItem[], index: number): FlowBlock => {
        const item = items[index];
        if (undefined === item || isFlowTable(item)) {
            throw new Error('expected a paragraph at index ' + String(index));
        }

        return item;
    };

    const BODY: BlockBox = {
        lineHeightPx: 17.8986,
        fontSizePx: 14.6625,
        bold: false,
        spaceBeforePx: 0,
        spaceAfterPx: 10.9969,
    };
    const H1: BlockBox = {
        lineHeightPx: 28.8,
        fontSizePx: 24,
        bold: true,
        spaceBeforePx: 19.2,
        spaceAfterPx: 9.6,
    };

    /** Everything the mapper needs, with nothing measured unless a test says so. */
    const options = (boxes: readonly (BlockBox | null)[] = []): FlowOptions => {
        let asked = 0;

        return {
            contentWidthPx: 642,
            cellPaddingPx: 0,
            cellBorderPx: 0,
            cellBorderStyle: 'solid',
            cellBorderColorHex: '#000000',
            cellParagraphSpaceAfterPx: 0,
            listIndentPx: 24,
            listParagraphSpaceAfterPx: 0,
            listSpaceAfterPx: 0,
            measureHeightAt: () => null,
            measureBoxAt: () => boxes[asked++] ?? null,
        };
    };

    it('carries a body paragraph’s bottom margin into the block style', () => {
        const doc = schema.node('doc', null, [paragraph('Alpha')]);

        const block = blockAt(flowBlocksFromDoc(doc, options([BODY])), 0);

 // Before that fix this was undefined, and 10.9969px per paragraph went
        // missing from every page the engine filled.
        expect(block.style?.spaceAfterPx).toBe(10.9969);
        expect(block.style?.spaceBeforePx).toBe(0);
    });

    describe('what a file says of a paragraph', () => {
        const shown = (value: string) => ({ shownSpacing: value, shownSpacingFrom: JSON.stringify(['P', '', '']) });
        const cellOf = (inner: ProseMirrorNode): FlowBlock => {
            const doc = schema.node('doc', null, [schema.node('table', null, [schema.node('tableRow', null, [schema.node('tableCell', null, [inner])])])]);
            const table = flowBlocksFromDoc(doc, { ...options(), cellParagraphSpaceAfterPx: 10 })[0];
            if (undefined === table || !isFlowTable(table)) throw new Error('expected a table');
            return table.rows[0]!.cells[0]!.blocks[0] as FlowBlock;
        };

        it('states its line spacing as the file does, in the text and in a cell', () => {
            const node = (): ProseMirrorNode => schema.node('paragraph', shown('before:0 after:160 line:278:auto'), [schema.text('x')]);
            const body = blockAt(flowBlocksFromDoc(schema.node('doc', null, [node()]), options([BODY])), 0);
            expect(body.style).toMatchObject({ lineSpacing: { twips: 278, rule: 'auto' } });
            // In a cell each paragraph has its own space, not the one measured on the table's first paragraph.
            expect(cellOf(node()).style).toMatchObject({ lineSpacing: { twips: 278, rule: 'auto' }, spaceBeforePx: 0, spaceAfterPx: 160 / 15 });
            expect(cellOf(paragraph('x')).style).toEqual({ spaceAfterPx: 10 });
        });

        it('is measured in the font, size and weight its runs inherit, a run\'s own over them', () => {
            const inherited = (fontSize: number, bold = false): string => JSON.stringify({ fontFamily: { ascii: 'Arial' }, fontSize, bold });
            const block = cellOf(schema.node('paragraph', { inherited: inherited(9, true) }, [
                schema.text('a'),
                schema.text('b', [schema.mark('coolmsTextStyle', { fontSize: 18, inherited: inherited(12) })]),
            ]));
            expect(block.style).toMatchObject({ fontFamily: 'Arial', fontSizePx: 12, bold: true });
            expect(block.spans[0]).toEqual({ text: 'a', at: 4 });
            expect(block.spans[1]).toMatchObject({ fontFamily: 'Arial', fontSizePx: 24 });
        });

        it('names no family whose face is not loaded, in a cell too, and asks for the ones it inherits', () => {
            const inner = schema.node('paragraph', { inherited: JSON.stringify({ fontFamily: { ascii: 'Arial' }, fontSize: 9 }) }, [schema.text('a')]);
            const doc = schema.node('doc', null, [schema.node('table', null, [schema.node('tableRow', null, [schema.node('tableCell', null, [inner])])])]);
            const table = flowBlocksFromDoc(doc, { ...options(), faceIsLoaded: () => false })[0];
            if (undefined === table || !isFlowTable(table)) throw new Error('expected a table');
            expect((table.rows[0]!.cells[0]!.blocks[0] as FlowBlock).style).toEqual({ fontSizePx: 12 });
            expect(fontFamiliesIn(doc)).toEqual(['Arial']);
        });

        it('lays an empty paragraph out at its mark, over what it inherits, and one with words at what it inherits', () => {
            const attrs = { inherited: JSON.stringify({ fontFamily: { ascii: 'Arial' }, fontSize: 12 }), paragraphMark: 'size:18 bold font:Times_New_Roman' };
            const empty = schema.node('paragraph', attrs);
            expect(cellOf(empty).style).toMatchObject({ fontFamily: 'Times New Roman', fontSizePx: 24, bold: true });
            expect(cellOf(schema.node('paragraph', attrs, [schema.text('x')])).style).toMatchObject({ fontFamily: 'Arial', fontSizePx: 16 });
            expect(fontFamiliesIn(schema.node('doc', null, [empty]))).toEqual(['Arial', 'Times New Roman']);
        });

        describe('of a list', () => {
            const shown = (value: string, more: object = {}): object =>
                ({ shownSpacing: value, shownSpacingFrom: '["P","L",""]', paragraphStyle: 'L', ...more });
            const item = (attrs: object, ...inner: ProseMirrorNode[]): ProseMirrorNode =>
                schema.node('listItem', null, [schema.node('paragraph', attrs, [schema.text('x')]), ...inner]);
            const list = (...items: ProseMirrorNode[]): ProseMirrorNode => schema.node('bulletList', null, items);
            const styles = (...nodes: ProseMirrorNode[]): object[] =>
                flowBlocksFromDoc(schema.node('doc', null, nodes), { ...options(), listSpaceAfterPx: 11 }).map((block) => (block as FlowBlock).style ?? {});

            it('spaces its items as the file shows them, and leaves its own space to a last item that states none', () => {
                const stated = item(shown('before:60 after:120'));
                expect(styles(list(stated, stated))).toMatchObject([{ spaceBeforePx: 4, spaceAfterPx: 8 }, { spaceBeforePx: 4, spaceAfterPx: 8 }]);
                expect(styles(list(stated, item({})))).toMatchObject([{ spaceAfterPx: 8 }, { spaceAfterPx: 11 }]);
            });

            it('drops the space between neighbours of one style that ask for it, the text around the list included', () => {
                const close = item(shown('before:60 after:120', { shownContextual: true }));
                const around = schema.node('paragraph', shown('before:60 after:120'), [schema.text('p')]);
                expect(styles(around, list(close, close))).toMatchObject([
                    { spaceAfterPx: 8 }, { spaceBeforePx: 0, spaceAfterPx: 0 }, { spaceBeforePx: 0, spaceAfterPx: 8 },
                ]);
                const other = schema.node('paragraph', { ...shown('before:60 after:120'), paragraphStyle: 'Q' }, [schema.text('p')]);
                expect(styles(other, list(close))).toMatchObject([{}, { spaceBeforePx: 4 }]);
            });

            it('starts an item at the indent it states, in place of the list step, and a list inside it from there', () => {
                const deep = list(item({ ownIndent: 'left:1080 hanging:360 right:150' }, list(item({}))), item({}, list(item({}))));
                expect(styles(deep).map((style) => (style as { indentLeftPx?: number }).indentLeftPx)).toEqual([72, 96, 24, 48]);
                expect(styles(deep)[0]).toMatchObject({ indentRightPx: 10 });
                expect(styles(deep)[0]).not.toHaveProperty('indentFirstLinePx');
            });

            it('starts an item at the indent its file shows, a new one with the item before it, and a cell the same', () => {
                const at = (indent: string): Record<string, unknown> => ({ shownIndent: indent, shownIndentFrom: '["P","",""]' });
                const file = list(item(at('left:720 hanging:360'), list(item(at('left:0')))), item({}));
                const lefts = (blocks: readonly FlowBlock[]): unknown[] => blocks.map(({ style }) => style?.indentLeftPx);
                expect(styles(file).map((style) => (style as { indentLeftPx?: number }).indentLeftPx)).toEqual([48, 0, 48]);
                expect(styles(file)[0]).not.toHaveProperty('indentFirstLinePx');
                const cell = schema.node('tableCell', null, [file, schema.node('paragraph', at('left:-284 right:150 firstLine:300'), [schema.text('p')])]);
                const [table] = flowBlocksFromDoc(schema.node('doc', null, [schema.node('table', null, [schema.node('tableRow', null, [cell])])]), options());
                if (table === undefined || !isFlowTable(table)) throw new Error('expected a table');
                const blocks = table.rows[0]!.cells[0]!.blocks as readonly FlowBlock[];
                expect(lefts(blocks)).toEqual([48, 0, 48, -284 / 15]);
                expect(blocks[3]!.style).toMatchObject({ indentRightPx: 10, indentFirstLinePx: 20 });
            });

            it('starts an item read from the right there, a list step in or at its indent, with nothing taken on its left', () => {
                const rtl = { ownDirection: 'rtl' };
                const deep = list(item(rtl, list(item(rtl))), item({ ...rtl, ownIndent: 'right:300 left:150' }, list(item({}))));
                const sides = (styles(deep) as { indentLeftPx?: number; indentRightPx?: number }[]).map((style) => [style.indentLeftPx, style.indentRightPx]);
                expect(sides).toEqual([[0, 24], [0, 48], [10, 20], [34, 20]]);
            });

            it('starts an item with none above it a step further in for each list around its own', () => {
                const deep = (...items: ProseMirrorNode[]): ProseMirrorNode => schema.node('bulletList', { outerLists: 'ul ol' }, items);
                const lefts = styles(deep(item({}, list(item({}))), item({ ownIndent: 'left:300' })), list(item({})))
                    .map((style) => (style as { indentLeftPx?: number }).indentLeftPx);
                expect(lefts).toEqual([72, 96, 20, 24]);
            });

            it('is read item by item in a table cell too', () => {
                const cell = schema.node('tableCell', null, [list(item({}), item({}))]);
                const [table] = flowBlocksFromDoc(schema.node('doc', null, [schema.node('table', null, [schema.node('tableRow', null, [cell])])]), options());
                if (table === undefined || !isFlowTable(table)) throw new Error('expected a table');
                const blocks = table.rows[0]!.cells[0]!.blocks as readonly FlowBlock[];
                expect(blocks.map((block) => [block.spans.map((span) => span.text).join(''), block.at])).toEqual([['x', 6], ['x', 11]]);
            });
        });

        it('lays a paragraph out within the indent it states', () => {
            const node = schema.node('paragraph', { ownIndent: 'left:720 right:150 hanging:360' }, [schema.text('x')]);
            expect(cellOf(node).style).toMatchObject({ indentLeftPx: 48, indentRightPx: 10, indentFirstLinePx: -24 });
        });

        it('leaves the weight of an unmarked run to its heading', () => {
            const doc = schema.node('doc', null, [schema.node('heading', { level: 1 }, [schema.text('a'), schema.text('b', [schema.mark('bold')])])]);
            const { spans, style } = blockAt(flowBlocksFromDoc(doc, options([H1])), 0);
            expect(style?.bold).toBe(true);
            expect(spans.map((span) => span.bold)).toEqual([undefined, true]);
        });
    });

    it('carries a heading’s own size and weight, but NOT a line height', () => {
        const doc = schema.node('doc', null, [heading(1, 'Title')]);

        const block = blockAt(flowBlocksFromDoc(doc, options([H1])), 0);

        //  The line height is the browser's own number -- the CSS union of
        // the strut and each run's inline box -- and handing it over makes the
        // engine honour it through the `auto` branch and throw away the rule
        // that was measured against LibreOffice at 11 of 11.
        //
 // The SIZE is the half of no face metric can supply, so it still
        // travels.
        expect(block.style?.lineHeightPx).toBeUndefined();
        expect(block.style?.fontSizePx).toBe(24);
        expect(block.style?.bold).toBe(true);
        expect(block.style?.spaceBeforePx).toBe(19.2);
        expect(block.style?.spaceAfterPx).toBe(9.6);
    });

    it('measures each block separately rather than reusing the first', () => {
        const doc = schema.node('doc', null, [heading(1, 'Title'), paragraph('Alpha')]);

        const blocks = flowBlocksFromDoc(doc, options([H1, BODY]));

        // Asserted on the SIZE and the space above, which still differ per
        // block. The line height used to carry this and no longer travels at
        // all -- see the test above for why.
        expect(blockAt(blocks, 0).style?.fontSizePx).toBe(24);
        expect(blockAt(blocks, 1).style?.fontSizePx).toBe(14.6625);
        expect(blockAt(blocks, 0).style?.spaceBeforePx).toBe(19.2);
        expect(blockAt(blocks, 1).style?.spaceBeforePx).toBe(0);
    });

    it('measures an empty paragraph too — the reported repro was pressing Enter', () => {
        const doc = schema.node('doc', null, [paragraph(''), paragraph('')]);

        const blocks = flowBlocksFromDoc(doc, options([BODY, BODY]));

        expect(blocks.length).toBe(2);
        // An empty block still advances the page by a line AND a margin: 28.9px,
        // not 17.9. Believing the smaller number is what let a run of empty
        // paragraphs type straight off the bottom of the paper.
        expect(blockAt(blocks, 0).style?.spaceAfterPx).toBe(10.9969);
        expect(blockAt(blocks, 0).spans).toEqual([]);
    });

    it('leaves a block that cannot be measured alone rather than zeroing it', () => {
        const doc = schema.node('doc', null, [paragraph('Alpha')]);

        const block = blockAt(flowBlocksFromDoc(doc, options([null])), 0);

        // A block the view has not drawn yet is measured again next pass. Zeroes
        // would be a confident wrong answer in the meantime.
        expect(block.style?.spaceAfterPx).toBeUndefined();
        expect(block.style?.fontSizePx).toBeUndefined();
    });

    /**
     * A row height is authored in POINTS (what `w:trHeight` states and the
     * control offers) and the engine measures in px, so this seam converts --
     * and getting it wrong would break the canvas's pages in a different place
     * from the .docx's, which is the one thing a paged editor must not do
     *.
     */
    it('carries a cell merged down to the engine, and places the rows below past the column it covers', () => {
        // A Word table's 3x3 with its first cell merged down two rows: the row below holds two cells, which stand in
        // the second and third columns. Widths in px, one per column, as ProseMirror keeps them.
        const cell = (text: string, attrs: Record<string, unknown> = {}): ProseMirrorNode =>
            schema.node('tableCell', attrs, [paragraph(text)]);
        const doc = schema.node('doc', null, [
            schema.node('table', null, [
                schema.node('tableRow', null, [cell('A', { rowspan: 2, colwidth: [100] }), cell('B'), cell('C')]),
                schema.node('tableRow', null, [cell('B2', { colwidth: [150] }), cell('C2', { colwidth: [200] })]),
                schema.node('tableRow', null, [cell('A3'), cell('B3'), cell('C3')]),
            ]),
        ]);

        const [item] = flowBlocksFromDoc(doc, options());
        if (undefined === item || !isFlowTable(item)) {
            throw new Error('expected a table');
        }

        expect(item.rows[0]?.cells[0]?.rowSpan, 'the merge is stated on the cell that opens it').toBe(2);
        expect(item.rows[0]?.cells[1]?.rowSpan, 'and nowhere else').toBeUndefined();
        expect(item.rows[1]?.cells.length, 'the row below has one cell fewer').toBe(2);
        // B2's width belongs to the second column, C2's to the third: the first is A's, covered from above.
        expect(item.columnWidthsPx.slice(0, 3)).toEqual([100, 150, 200]);
    });

    it('carries a row height through to the engine, points as px', () => {
        const doc = schema.node('doc', null, [
            schema.node('table', null, [
                schema.node('tableRow', { height: 30 }, [
                    schema.node('tableCell', null, [paragraph('Tall')]),
                ]),
                schema.node('tableRow', null, [
                    schema.node('tableCell', null, [paragraph('Auto')]),
                ]),
            ]),
        ]);

        const [item] = flowBlocksFromDoc(doc, options());
        if (undefined === item || !isFlowTable(item)) {
            throw new Error('expected a table');
        }

        // 30pt at 96/72.
        expect(item.rows[0]?.heightPx).toBe(40);
        // A row that states nothing must carry nothing: absent means "as tall
        // as the tallest cell", and a zero would mean a row nobody can see.
        expect(item.rows[1]?.heightPx).toBeUndefined();
    });

    it('counts a row as tall as the browser drew it when that is more than it states, never less', () => {
        const doc = schema.node('doc', null, [
            schema.node('table', null, [
                schema.node('tableRow', { height: 10 }, [schema.node('tableCell', null, [paragraph('Big text')])]),
                schema.node('tableRow', { height: 30 }, [schema.node('tableCell', null, [paragraph('Short')])]),
            ]),
        ]);
        // The first row is drawn 80px tall (its text is large), the second 20px (less than its 30pt).
        const rows: number[] = [];
        doc.descendants((node, pos) => { if (node.type.name === 'tableRow') rows.push(pos); });
        const drawn = new Map([[rows[0], 80], [rows[1], 20]]);
        const [item] = flowBlocksFromDoc(doc, { ...options(), measureHeightAt: (pos: number) => drawn.get(pos) ?? null });
        if (undefined === item || !isFlowTable(item)) throw new Error('expected a table');
        expect(item.rows[0]?.heightPx).toBe(80);
        expect(item.rows[1]?.heightPx).toBe(40);
        // The editor draws each row whole, so the layout is told to move it whole.
        expect(item.rows.map((row) => row.cantSplit)).toEqual([true, true]);
    });

    it('counts the line above a row of a file once: over the height the row states, and once in the row the browser drew', () => {
        const doc = schema.node('doc', null, [
            schema.node('table', { borderEighths: 6 }, [30, 30, null].map((height) =>
                schema.node('tableRow', { height }, [schema.node('tableCell', null, [paragraph('x')])]))),
        ]);
        const rows: number[] = [];
        doc.descendants((node, pos) => { if (node.type.name === 'tableRow') rows.push(pos); });
        // 30 pt and a line of 0.75 pt are 41px. The first row is not drawn yet, the second is drawn 61px, the third states nothing.
        const drawn = new Map([[rows[1], 61], [rows[2], 21]]);
        const [item] = flowBlocksFromDoc(doc, { ...options(), cellBorderPx: 1, measureHeightAt: (pos: number) => drawn.get(pos) ?? null });
        if (undefined === item || !isFlowTable(item)) throw new Error('expected a table');
        // The engine adds the line, one pixel, to each of these itself.
        expect(item.rows.map((row) => row.heightPx)).toEqual([40, 60, 20]);
    });

    it('counts a line of a file as wide as the file says, and a line of a table written here as it is drawn', () => {
        const linesOf = (borderEighths: number | null): [number | undefined, number | undefined, number | undefined, number | undefined] => {
            const doc = schema.node('doc', null, [schema.node('table', { borderEighths }, [36, null].map((height) =>
                schema.node('tableRow', { height }, [schema.node('tableCell', null, [paragraph('x')])])))]);
            const [item] = flowBlocksFromDoc(doc, { ...options(), cellBorderPx: 1, measureHeightAt: () => null });
            if (undefined === item || !isFlowTable(item)) throw new Error('expected a table');

            return [item.borders?.top?.widthPx, item.borders?.insideH?.widthPx, item.borders?.insideV?.widthPx, item.rows[0].heightPx];
        };
        // 3 pt is 4px, a line of 0.375 pt half a pixel, which the browser draws as a whole one; what the row states stays as it is.
        expect(linesOf(24)).toEqual([4, 4, 1, 48]);
        expect(linesOf(3)).toEqual([0.5, 0.5, 1, 48]);
        expect(linesOf(null)).toEqual([1, 1, 1, 48]);
    });

    /**
     *  The engine falls back to deriving "this row repeats" from its cells
     * being header cells -- a guess that disagreed with the `.docx`, which
     * repeated nothing at all until `w:tblHeader` was writable. This
     * seam is what stops it guessing, so the value has to arrive STATED, and
     * `false` has to arrive as `false` rather than as an absence the fallback
     * would then answer for.
     */
    it('carries the stated header repeat through to the engine', () => {
        const doc = schema.node('doc', null, [
            schema.node('table', null, [
                schema.node('tableRow', { repeatHeader: true }, [
                    schema.node('tableCell', null, [paragraph('Head')]),
                ]),
                schema.node('tableRow', null, [
                    schema.node('tableCell', null, [paragraph('Body')]),
                ]),
            ]),
        ]);

        const [item] = flowBlocksFromDoc(doc, options());
        if (undefined === item || !isFlowTable(item)) {
            throw new Error('expected a table');
        }

        expect(item.rows[0]?.repeatHeader).toBe(true);
        expect(item.rows[1]?.repeatHeader).toBe(false);
    });

    /**
     *  A run's own face and size, which the toolbar offers and the engine
     * was never told. MEASURED 2026-08-24 on eight paragraphs set in Courier
     * New: the canvas drew ONE A4 sheet and the text ran 343px -- nineteen
     * lines -- past the bottom of it, because every character had been measured
     * with the base proportional face.
     */
    it('carries a run\'s own face and size to the engine', () => {
        const styled = schema.text('Courier', [schema.marks['coolmsTextStyle']!.create({
            fontFamily: 'Courier New',
            fontSize: 18,
        })]);
        const doc = schema.node('doc', null, [schema.node('paragraph', null, [styled])]);

        const span = blockAt(flowBlocksFromDoc(doc, options([BODY])), 0).spans[0];

        expect(span?.fontFamily).toBe('Courier New');
        //  The mark keeps POINTS and the engine measures in px.
        expect(span?.fontSizePx).toBeCloseTo(24, 5);
    });

    /** A run that asked for nothing states nothing: the base style answers. */
    it('leaves a plain run\'s face and size absent', () => {
        const doc = schema.node('doc', null, [paragraph('Plain')]);

        const span = blockAt(flowBlocksFromDoc(doc, options([BODY])), 0).spans[0];

        expect(span?.fontFamily).toBeUndefined();
        expect(span?.fontSizePx).toBeUndefined();
    });

    /**
     *  The catalogue holds only what it was ASKED for, and an unheld family
     * resolves to the base one -- a silent change to the page count. So the
     * families are collected before the layout runs, not discovered by a wrong
     * answer.
     */
    it('reports every family the document names, once each', () => {
        const mark = (family: string) => schema.marks['coolmsTextStyle']!.create({ fontFamily: family });
        const doc = schema.node('doc', null, [
            schema.node('paragraph', null, [schema.text('a', [mark('Courier New')])]),
            schema.node('paragraph', null, [schema.text('b', [mark('Georgia')])]),
            schema.node('paragraph', null, [schema.text('c', [mark('Courier New')])]),
            paragraph('plain'),
        ]);

        expect(fontFamiliesIn(doc).sort()).toEqual(['Courier New', 'Georgia']);
    });

    /**
     * The handle the paged canvas reaches a table row by.
     *
     * `rowPositionOf` is where a page gap that opens inside a table goes -- as
     * a spacer ROW -- and what `view.nodeDOM()` answers the row's own `<tr>`
     * for, which is how a repeated header gets cloned.
     */
    describe('floating tables', () => {
        const PAGE = { widthPx: 794, marginLeftPx: 48, marginRightPx: 48 };
        const table = (float: string | null, text: string): ProseMirrorNode => schema.node('table', { float }, [
            schema.node('tableRow', null, [schema.node('tableCell', null, [paragraph(text)])]),
        ]);

        it('a floating table is no item of its own: it rides on the paragraph after it, as Word anchors it', () => {
            const doc = schema.node('doc', null, [
                paragraph('Before'), table('h:margin v:text y:0', 'Floats'), paragraph('Anchor'), table(null, 'In the text'),
            ]);
            const items = flowBlocksFromDoc(doc, { ...options(), floatPage: PAGE });
            expect(items.map((item) => (isFlowTable(item) ? 'table' : 'block'))).toEqual(['block', 'block', 'table']);
            expect(blockAt(items, 0).floats, 'not on the paragraph before').toBeUndefined();
            const floats = blockAt(items, 1).floats ?? [];
            expect(floats.length).toBe(1);
            expect(floats[0]!.horizontal).toEqual({ relativeTo: 'column', offsetPx: 0 });
            expect(floats[0]!.table.rows.length).toBe(1);
        });

        it('without a page, a floating table is read in the text, as before', () => {
            const doc = schema.node('doc', null, [table('h:margin v:text y:0', 'Floats'), paragraph('Anchor')]);
            expect(flowBlocksFromDoc(doc, options()).map((item) => (isFlowTable(item) ? 'table' : 'block'))).toEqual(['table', 'block']);
        });

        it('a floating table after the last paragraph rides on the last paragraph there is', () => {
            const doc = schema.node('doc', null, [paragraph('Last'), table('h:margin v:text y:0', 'Floats')]);
            const items = flowBlocksFromDoc(doc, { ...options(), floatPage: PAGE });
            expect(items.length).toBe(1);
            expect(blockAt(items, 0).floats?.length).toBe(1);
        });

        it('rows are counted past a floating table, as the flow counts its items', () => {
            const doc = schema.node('doc', null, [table('h:margin v:text y:0', 'Floats'), paragraph('Anchor'), table(null, 'In the text')]);
            const items = flowBlocksFromDoc(doc, { ...options(), floatPage: PAGE });
            expect(isFlowTable(items[1]!)).toBe(true);
            const at = rowPositionOf(doc, 1, 0);
            expect(at).not.toBeNull();
            expect(doc.nodeAt(at!)?.textContent).toBe('In the text');
        });

        // dessert.docx: a tall table and its paragraph went to the next page in the layout, and the page was opened after
        // the table: its last rows were drawn over the foot of the page before and in the gap.
        describe('a page that opens with their paragraph', () => {
            const PLACED = 'h:margin v:text y:0';
            const read = (...nodes: ProseMirrorNode[]): { doc: ProseMirrorNode; items: FlowItem[] } => {
                const doc = schema.node('doc', null, nodes);
                return { doc, items: flowBlocksFromDoc(doc, { ...options(), floatPage: PAGE, measureHeightAt: (at) => 100 + at }) };
            };
            /** The floating tables of these items, as a page has them. */
            const pageWith = (...anchors: FlowItem[]): readonly FlowFloatingTable[] => anchors.flatMap((item) => (item as FlowBlock).floats ?? []);
            const starts = (doc: ProseMirrorNode, item: FlowItem, page?: readonly FlowFloatingTable[]): string => {
                const at = pageOpensAt(doc, item.at!, item, page);
                return at === item.at ? 'the text' : `the table ${doc.nodeAt(at)?.textContent}`;
            };

            it('begins before the first of the tables that stand before it', () => {
                const { doc, items } = read(paragraph('Before'), table(PLACED, 'One'), table(PLACED, 'Two'), paragraph('Anchor'));
                expect(starts(doc, items[1]!, pageWith(items[1]!))).toBe('the table One');
            });

            it('begins at its text where the tables stayed on the page before, or it has none', () => {
                const { doc, items } = read(paragraph('Before'), table(PLACED, 'One'), paragraph('Anchor'), paragraph('After'));
                expect(starts(doc, items[1]!, pageWith())).toBe('the text');
                expect(starts(doc, items[1]!)).toBe('the text');
                expect(starts(doc, items[2]!, pageWith(items[1]!))).toBe('the text');
            });

            it('is told by the order of the tables, where two of one size stand on two pages', () => {
                const doc = schema.node('doc', null, [table(PLACED, 'One'), paragraph('Anchor'), table(PLACED, 'Two'), paragraph('After')]);
                const items = flowBlocksFromDoc(doc, { ...options(), floatPage: PAGE, measureHeightAt: () => 100 });
                // The first table stayed on the page before, and its paragraph opens the page that has the second.
                const laid = (...counts: number[]): readonly (readonly FlowFloatingTable[])[] => floatsOfPages(items,
                    counts.map((count) => ({ floats: Array.from({ length: count }, () => ({ widthPx: 300, heightPx: 100 })) }) as unknown as Pick<Page, 'floats'>));
                expect(starts(doc, items[0]!, laid(1, 1)[1])).toBe('the text');
                expect(starts(doc, items[0]!, laid(0, 2)[1])).toBe('the table One');
                expect(starts(doc, items[1]!, laid(1, 1)[1])).toBe('the table Two');
            });

            it('leaves a table that something stands behind where it is, and one after the paragraph', () => {
                const { doc, items } = read(table(PLACED, 'One'), table(null, 'In the text'), table(PLACED, 'Two'), paragraph('Anchor'));
                expect(starts(doc, items[1]!, pageWith(items[1]!))).toBe('the table Two');
                const last = read(paragraph('Last'), table(PLACED, 'One'));
                expect(starts(last.doc, last.items[0]!, pageWith(last.items[0]!))).toBe('the text');
            });
        });
    });

    describe('row handles', () => {
        const cell = (text: string): ProseMirrorNode =>
            schema.node('tableCell', null, [paragraph(text)]);
        const row = (...texts: readonly string[]): ProseMirrorNode =>
            schema.node('tableRow', null, texts.map(cell));
        const table = (...rows: readonly ProseMirrorNode[]): ProseMirrorNode =>
            schema.node('table', null, [...rows]);

        it('points rowPositionOf at the row node itself', () => {
            const doc = schema.node('doc', null, [table(row('a'), row('b'))]);

            const at = rowPositionOf(doc, 0, 1);

            expect(at).not.toBeNull();
            expect(doc.nodeAt(at ?? 0)?.type.name).toBe('tableRow');
            // The SECOND row, so an off-by-one in the walk cannot pass.
            expect(doc.nodeAt(at ?? 0)?.textContent).toBe('b');
        });

        /**
         *  Counted the way `flowBlocksFromDoc` counts: a page break produces
         * no flow item, so the document's child index runs AHEAD of the block
         * index after the first one. A walk that used the child index would
         * point the gaps at the wrong table the moment an author broke a page.
         */
        it('counts blocks past a page break the way the flow does', () => {
            const doc = schema.node('doc', null, [
                table(row('first')),
                schema.node('pageBreak'),
                table(row('second')),
            ]);

            // The second table is the document's THIRD child and the flow's
            // SECOND block, which is the whole point of the case.
            expect(doc.child(1).type.name).toBe('pageBreak');
            expect(flowBlocksFromDoc(doc, options()).length).toBe(2);

            const at = rowPositionOf(doc, 1, 0);

            expect(doc.nodeAt(at ?? 0)?.textContent).toBe('second');
        });

        it('answers nothing for a row that is not there', () => {
            const doc = schema.node('doc', null, [table(row('a'))]);

            expect(rowPositionOf(doc, 0, 4)).toBeNull();
        });

        it('answers nothing for a block that is not a table', () => {
            const doc = schema.node('doc', null, [paragraph('Alpha')]);

            expect(rowPositionOf(doc, 0, 0)).toBeNull();
        });
    });

    /**
     *  A table's rules are ROOM, and the engine has its own seam for them:
     * it keeps a rule's width between the rows it separates, which is what
     * `border-collapse: collapse` draws -- N + 1 of them down a table of N
     * rows. The measurement used to be folded into the cell PADDING instead,
     * and the engine applies padding to both sides of every row, so a rule
     * shared between two rows was counted twice: 42.90px a row against the
     * browser's 41.69.
     */
    it('declares a table\'s rules rather than folding them into the padding', () => {
        const doc = schema.node('doc', null, [
            schema.node('table', null, [
                schema.node('tableRow', null, [schema.node('tableCell', null, [paragraph('a')])]),
            ]),
        ]);

        const [item] = flowBlocksFromDoc(doc, {
            ...options(),
            cellPaddingPx: 6,
            cellBorderPx: 1,
            cellBorderStyle: 'dashed',
            cellBorderColorHex: '#38383a',
        });
        if (undefined === item || !isFlowTable(item)) {
            throw new Error('expected a table');
        }

        // The padding arrives as padding, untouched by the rule.
        expect(item.cellPaddingPx).toBe(6);
        expect(item.borders?.insideH?.widthPx).toBe(1);
        expect(item.borders?.top?.widthPx).toBe(1);
        // Measured, not invented: nothing on this canvas paints from the model,
        // but a model that describes a table nobody drew is worse than one that
        // says only the width.
        expect(item.borders?.insideH?.style).toBe('dashed');
        expect(item.borders?.insideH?.colorHex).toBe('#38383a');
    });

    /** A table with no rule declares none, rather than one of width zero. */
    it('declares no borders when the cells draw none', () => {
        const doc = schema.node('doc', null, [
            schema.node('table', null, [
                schema.node('tableRow', null, [schema.node('tableCell', null, [paragraph('a')])]),
            ]),
        ]);

        const [item] = flowBlocksFromDoc(doc, { ...options(), cellPaddingPx: 6, cellBorderPx: 0 });
        if (undefined === item || !isFlowTable(item)) {
            throw new Error('expected a table');
        }

        expect(item.borders).toBeUndefined();
    });

    /**
     *  A heading holds on to what it heads, or it prints alone at the foot of
     * a page. The engine has modelled `keepWithNext` since it could read one
     * out of a `.docx` and nothing on this side ever set it -- so the canvas
     * stranded a heading exactly as the file did. `StylesPart::headingStyle()`
     * writes the `w:keepNext` that says the same thing to a reader.
     */
    it('tells the engine a heading holds on to what it heads', () => {
        const doc = schema.node('doc', null, [heading(2, 'Section'), paragraph('Body')]);

        const blocks = flowBlocksFromDoc(doc, options([H1, BODY]));

        expect(blockAt(blocks, 0).style?.keepWithNext).toBe(true);
        // And an ordinary paragraph does NOT: a page may break under it.
        expect(blockAt(blocks, 1).style?.keepWithNext).toBeUndefined();
    });

    it('lays a page number out by its digits, all at the one position it has', () => {
        const number = (shown: string): ProseMirrorNode => schema.node('pageField', { shown }, [], [schema.mark('bold')]);
        const doc = schema.node('doc', null, [
            schema.node('paragraph', null, [schema.text('Page '), number('12'), schema.text(' of '), number(''), schema.text('x')]),
        ]);

        const { spans } = blockAt(flowBlocksFromDoc(doc, options([BODY])), 0);
        expect(spans.map((span) => [span.text, span.at, span.bold])).toEqual([
            ['Page ', 1, undefined], ['1', 6, true], ['2', 6, true], [' of ', 7, undefined], ['x', 12, undefined],
        ]);
    });

    it('lays the mark of a note out by the number it shows, as small as it is drawn', () => {
        const note = (marks: Parameters<typeof schema.node>[3] = []): ProseMirrorNode => schema.node('footnoteReference', null, [], marks);
        const large = schema.mark('coolmsTextStyle', { fontSize: 30 });
        const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.text('ab'), note(), schema.text('c'), note([large]), note()])]);
        const numbers: Record<number, string> = { 3: 'xi', 5: '*' };

        const { spans } = blockAt(flowBlocksFromDoc(doc, { ...options(), measureBoxAt: () => ({ ...BODY, fontSizePx: 20 }), noteNumberAt: pos => numbers[pos] }), 0);
        expect(spans.map(span => [span.text, span.at, undefined === span.fontSizePx ? undefined : Math.round(span.fontSizePx * 10) / 10])).toEqual([
            ['ab', 1, undefined], ['x', 3, 11.6], ['i', 3, 11.6], ['c', 4, undefined], ['*', 5, 23.2],
        ]);
    });

    it('ends a line at a line break, and says which tables the next one goes below', () => {
        const lineBreak = (clear: string | null = null): ProseMirrorNode => schema.node('hardBreak', { clear });
        const doc = schema.node('doc', null, [
            schema.node('paragraph', null, [lineBreak('all'), schema.text('ab'), lineBreak(), schema.text('c'), lineBreak('both')]),
        ]);

        const { spans } = blockAt(flowBlocksFromDoc(doc, options([BODY])), 0);
        expect(spans.map((span) => [span.text, span.at, span.clear])).toEqual([
            ['\n', 1, 'all'], ['ab', 2, undefined], ['\n', 4, undefined], ['c', 5, undefined], ['\n', 6, undefined],
        ]);
    });

    it('gives a picture the room it is drawn in, at a position of its own', () => {
        const picture = (attrs: Record<string, number> = {}): ProseMirrorNode => schema.node('image', attrs);
        const read = (drawn: FlowOptions['measurePictureAt'], ...inner: ProseMirrorNode[]): unknown[] =>
            blockAt(flowBlocksFromDoc(schema.node('doc', null, [schema.node('paragraph', null, inner)]), { ...options([BODY]), measurePictureAt: drawn }), 0)
                .spans.map((span) => [span.text, span.at, span.image]);
        const PICTURE = String.fromCharCode(0xfffc);

        expect(read((pos) => ({ widthPx: 100 + pos, heightPx: 50 }), schema.text('ab'), picture({ width: 30, height: 60 }), schema.text('c'))).toEqual([
            ['ab', 1, undefined], [PICTURE, 3, { widthPx: 103, heightPx: 50 }], ['c', 4, undefined],
        ]);
        // Not drawn yet: the size it states, in points; none stated, and it is only passed over.
        expect(read(() => null, picture({ width: 30, height: 60 }))).toEqual([[PICTURE, 1, { widthPx: 40, heightPx: 80 }]]);
        expect(read(undefined, picture(), schema.text('c'))).toEqual([['c', 2, undefined]]);
    });

    it('keeps the ProseMirror positions the engine reports breaks in', () => {
        const doc = schema.node('doc', null, [paragraph('Alpha'), paragraph('Beta')]);

        const blocks = flowBlocksFromDoc(doc, options([BODY, BODY]));

        // Measuring must not disturb the handles: 'Alpha' starts at 1, and
        // 'Beta' at 1 + 5 + 2 for the paragraph's own open/close tokens.
        expect(blockAt(blocks, 0).spans[0]?.at).toBe(1);
        expect(blockAt(blocks, 1).spans[0]?.at).toBe(8);
    });
});

describe('tab stops', () => {
    it('reads the server tokens, signed positions and leaders included', () => {
        expect(parseTabTokens('left:6816 right:9000:dot clear:-120 decimal:3000')).toEqual([
            { kind: 'left', twips: 6816 },
            { kind: 'right', twips: 9000, leader: 'dot' },
            { kind: 'clear', twips: -120 },
            { kind: 'decimal', twips: 3000 },
        ]);
    });

    it('skips a token it does not understand instead of guessing', () => {
        expect(parseTabTokens('start:100 left:abc left:200:sparkle center:400')).toEqual([
            { kind: 'center', twips: 400 },
        ]);
        expect(parseTabTokens(null)).toEqual([]);
        expect(parseTabTokens('')).toEqual([]);
    });

    it('merges a paragraph over its style as Word does: clear removes, own adds or replaces, sorted', () => {
        const style = parseTabTokens('left:1440 center:4320 right:9000');
        const own = parseTabTokens('clear:4320 right:9000:dot left:720');

        expect(effectiveTabStops(style, own)).toEqual([
            { positionPx: 48, align: 'left' },
            { positionPx: 96, align: 'left' },
            { positionPx: 600, align: 'right', leader: 'dot' },
        ]);
    });

    it('keeps a bar stop out of where a tab goes', () => {
        expect(effectiveTabStops([], parseTabTokens('bar:1440 left:2880'))).toEqual([
            { positionPx: 192, align: 'left' },
        ]);
    });

    it('places the dessert heading stop at 6816 twips, 454.4px', () => {
        expect(effectiveTabStops([], parseTabTokens('left:6816'))[0]!.positionPx).toBeCloseTo(454.4, 5);
    });

    it('takes the document default interval, and the half inch of Word when there is none', () => {
        expect(defaultTabPx('708')).toBeCloseTo(47.2, 5);
        expect(defaultTabPx(null)).toBe(48);
        expect(defaultTabPx('nonsense')).toBe(48);
        expect(defaultTabPx('0')).toBe(48);
    });
});

describe('tablesBeside', () => {
    const table = (at: number): FlowItem => ({ at, columnWidthsPx: [100], rows: [] });
    const row = (blockIndex: number, yPx: number): PlacedRow => ({ blockIndex, yPx, heightPx: 20 }) as unknown as PlacedRow;
    const float = (yPx: number, heightPx: number, isTable = true): Page['floats'][number] =>
        ({ exclusion: { xPx: 0, yPx, widthPx: 100, heightPx }, ...(isTable ? { rows: [] } : {}) }) as unknown as Page['floats'][number];
    /** A paragraph with floating tables, each named by the side it is drawn on. */
    type Side = 'left' | 'right' | 'center';
    const carrier = (...sides: Side[]): FlowItem => ({ spans: [], floats: sides.map((side) => ({ side })) }) as unknown as FlowItem;
    const sideOf = (float: unknown): Side => (float as { side: Side }).side;

    it('names the tables that stand at the height of a floating one, on any of their rows and on its page alone', () => {
        const items = [table(1), table(11), table(21), carrier('right', 'right')];
        const pages = [
            { rows: [row(0, 0), row(0, 20), row(1, 60)], floats: [float(30, 30)] },
            { rows: [row(2, 40)], floats: [float(0, 40)] },
        ];
        expect(tablesBeside(items, pages, sideOf), 'the second starts at its foot, the third under one of its own page').toEqual({ 0: 'right' });
        expect(tablesBeside(items, [{ rows: [row(0, 0)], floats: [float(0, 40, false)] }], sideOf), 'a picture is no table').toEqual({});
    });

    it('names the side of the floating tables beside it, and not of one that ends above it', () => {
        const beside = (...floats: [Side, number][]): unknown => tablesBeside(
            [table(1), carrier(...floats.map(([side]) => side))],
            [{ rows: [row(0, 100), row(0, 120)], floats: floats.map(([, yPx]) => float(yPx, 40)) }],
            sideOf,
        );
        expect(beside(['left', 60], ['right', 90]), 'the left one ends where the table starts').toEqual({ 0: 'right' });
        expect(beside(['right', 60], ['left', 90])).toEqual({ 0: 'left' });
        expect(beside(['left', 90], ['right', 130]), 'one on each side').toEqual({ 0: 'both' });
        expect(beside(['center', 90])).toEqual({ 0: 'both' });
    });
});
