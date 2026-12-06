import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/core';
import {
  autoCloseParentheses,
  canInsertCellReferenceAtCursor,
  colIndexToLetter,
  coordsToCellRef,
  evaluateTableGrid,
  extractFormulaReferences,
  formatFormulaResult,
  FORMULA_FUNCTION_CATALOG,
  isFormulaError,
  parseCellNumericValue,
  type FormulaFunctionInfo,
  type TableGridCellInput,
} from './tableFormulaEngine';
import {
  formatCellValue,
  type CellNumberFormatConfig,
  type CellNumberFormatId,
} from './tableNumberFormat';

export interface ActiveFormulaSession {
  tablePos: number;
  cellPos: number;
  cellCoord: string;
  draftFormula: string;
  originalFormula: string | null;
  originalText: string;
  lastInsertedRange: { start: number; end: number } | null;
  source: 'cell' | 'bar';
  autocompleteIndex?: number;
}

export interface TableFormulaPluginState {
  activeTablePos: number | null;
  activeCellPos: number | null;
  activeCellCoord: string | null;
  activeCellFormula: string | null;
  editing: ActiveFormulaSession | null;
}

type TableFormulaMeta =
  | {
      type: 'start-edit';
      tablePos: number;
      cellPos: number;
      cellCoord: string;
      draftFormula: string;
      originalFormula: string | null;
      originalText: string;
      source: 'cell' | 'bar';
      skipAppend?: boolean;
    }
  | {
      type: 'update-draft';
      draftFormula: string;
      lastInsertedRange?: { start: number; end: number } | null;
      source?: 'cell' | 'bar';
      skipAppend?: boolean;
    }
  | { type: 'commit'; skipAppend?: boolean }
  | { type: 'cancel'; skipAppend?: boolean }
  | { type: 'recalculate'; skipAppend?: boolean }
  | { type: 'autocomplete-nav'; index: number; skipAppend?: boolean };

export const tableFormulaPluginKey = new PluginKey<TableFormulaPluginState>('tableFormula');

interface MappedTableCell {
  cellPos: number;
  cellNode: PMNode;
  row: number;
  col: number;
  coord: string;
}

interface TableStructureInfo {
  tablePos: number;
  tableNode: PMNode;
  map: TableMap;
  uniqueCells: MappedTableCell[];
  cellPosToInfo: Map<number, MappedTableCell>;
  coordToCell: Map<string, MappedTableCell>;
  gridInputs: TableGridCellInput[];
}

function inspectTable(tableNode: PMNode, tablePos: number): TableStructureInfo {
  const map = TableMap.get(tableNode);
  const tableStart = tablePos + 1;
  const uniqueCells: MappedTableCell[] = [];
  const cellPosToInfo = new Map<number, MappedTableCell>();
  const coordToCell = new Map<string, MappedTableCell>();
  const gridInputs: TableGridCellInput[] = [];

  for (let r = 0; r < map.height; r++) {
    for (let c = 0; c < map.width; c++) {
      const relOffset = map.map[r * map.width + c];
      const cellPos = tableStart + relOffset;
      const cellNode = tableNode.nodeAt(relOffset);
      if (!cellNode) continue;

      const formula = (cellNode.attrs?.formula as string | null | undefined) || null;
      const numberFormat = (cellNode.attrs?.numberFormat as string | null | undefined) || null;
      const text = cellNode.textContent || '';

      gridInputs.push({
        row: r,
        col: c,
        text,
        formula,
        decimalSeparator:
          numberFormat === 'currency' ||
          numberFormat === 'accounting' ||
          numberFormat === 'number' ||
          numberFormat === 'percent'
            ? ','
            : 'auto',
        treatDashAsZero:
          numberFormat === 'number' ||
          numberFormat === 'currency' ||
          numberFormat === 'accounting',
      });

      if (!cellPosToInfo.has(cellPos)) {
        const coord = coordsToCellRef(r, c);
        const info: MappedTableCell = {
          cellPos,
          cellNode,
          row: r,
          col: c,
          coord,
        };
        uniqueCells.push(info);
        cellPosToInfo.set(cellPos, info);
      }

      const origin = cellPosToInfo.get(cellPos)!;
      coordToCell.set(`${r},${c}`, origin);
    }
  }

  return {
    tablePos,
    tableNode,
    map,
    uniqueCells,
    cellPosToInfo,
    coordToCell,
    gridInputs,
  };
}

function findEnclosingTableAndCell(
  doc: PMNode,
  pos: number
): { tablePos: number; tableNode: PMNode; cellPos: number; cellNode: PMNode } | null {
  try {
    const $pos = doc.resolve(pos);
    let tablePos: number | null = null;
    let tableNode: PMNode | null = null;
    let cellPos: number | null = null;
    let cellNode: PMNode | null = null;

    for (let d = $pos.depth; d >= 0; d--) {
      const node = $pos.node(d);
      if (!cellNode && (node.type.name === 'tableCell' || node.type.name === 'tableHeader')) {
        cellPos = $pos.before(d);
        cellNode = node;
      } else if (!tableNode && node.type.name === 'table') {
        tablePos = $pos.before(d);
        tableNode = node;
        break;
      }
    }

    if (tablePos !== null && tableNode && cellPos !== null && cellNode) {
      return { tablePos, tableNode, cellPos, cellNode };
    }
  } catch {
    return null;
  }
  return null;
}

function findCellFromDOMTarget(
  view: EditorView,
  target: EventTarget | null
): { tablePos: number; cellPos: number; row: number; col: number } | null {
  if (!(target instanceof HTMLElement)) return null;
  const cellEl = target.closest('td, th') as HTMLElement | null;
  if (!cellEl) return null;

  try {
    const domPos = view.posAtDOM(cellEl, 0);
    const found = findEnclosingTableAndCell(view.state.doc, domPos);
    if (!found) return null;

    const info = inspectTable(found.tableNode, found.tablePos);
    const mapped = info.cellPosToInfo.get(found.cellPos);
    if (!mapped) return null;

    return {
      tablePos: found.tablePos,
      cellPos: found.cellPos,
      row: mapped.row,
      col: mapped.col,
    };
  } catch {
    return null;
  }
}

export interface InspectedTableCellInfo {
  tablePos: number;
  cellPos: number;
  coord: string;
  formula: string | null;
  displayValue: string;
  refCells: Array<{ cellPos: number; colorIndex: number }>;
}

/**
 * Inspecciona una celda a partir de un target DOM (útil en modo solo lectura / visualización)
 * devolviendo su coordenada, fórmula si existe, valor mostrado y posiciones de celdas referenciadas.
 */
export function inspectTableCellAtDOM(
  view: EditorView,
  target: EventTarget | null
): InspectedTableCellInfo | null {
  if (!(target instanceof HTMLElement)) return null;
  const cellEl = target.closest('td, th') as HTMLElement | null;
  if (!cellEl) return null;

  try {
    const domPos = view.posAtDOM(cellEl, 0);
    const found = findEnclosingTableAndCell(view.state.doc, domPos);
    if (!found) return null;

    const info = inspectTable(found.tableNode, found.tablePos);
    const mapped = info.cellPosToInfo.get(found.cellPos);
    if (!mapped) return null;

    const formula = (found.cellNode.attrs?.formula as string | null | undefined) || null;
    const displayValue = (found.cellNode.textContent || '').trim();
    const refCells: Array<{ cellPos: number; colorIndex: number }> = [];

    if (formula) {
      const seen = new Set<number>();
      const spans = extractFormulaReferences(formula);
      for (const span of spans) {
        for (const c of span.cells) {
          const refMapped = info.coordToCell.get(`${c.row},${c.col}`);
          if (refMapped && refMapped.cellPos !== found.cellPos && !seen.has(refMapped.cellPos)) {
            seen.add(refMapped.cellPos);
            refCells.push({
              cellPos: refMapped.cellPos,
              colorIndex: span.colorIndex,
            });
          }
        }
      }
    }

    return {
      tablePos: found.tablePos,
      cellPos: found.cellPos,
      coord: mapped.coord,
      formula,
      displayValue,
      refCells,
    };
  } catch {
    return null;
  }
}

/**
 * Reemplaza el texto dentro de una celda preservando el párrafo y su textAlign.
 */
function replaceCellTextInTr(
  tr: Transaction,
  cellPos: number,
  newText: string,
  schema: EditorState['schema']
): void {
  const cellNode = tr.doc.nodeAt(cellPos);
  if (!cellNode) return;

  const firstChild = cellNode.firstChild;
  const paragraphType = schema.nodes.paragraph;
  if (!paragraphType) return;

  const paragraphAttrs = firstChild?.type === paragraphType ? firstChild.attrs : undefined;
  const contentNodes = newText ? [schema.text(newText)] : [];
  const newParagraph = paragraphType.create(paragraphAttrs, contentNodes);

  const cellContentStart = cellPos + 1;
  const cellContentEnd = cellPos + cellNode.nodeSize - 1;
  tr.replaceWith(cellContentStart, cellContentEnd, newParagraph);
}

/**
 * Recalcula todas las celdas con fórmula de una tabla dada (saltando opcionalmente una en edición).
 * Retorna true si agregó cambios a `tr`.
 */
function recalculateTableInTr(
  tr: Transaction,
  tablePos: number,
  schema: EditorState['schema'],
  skipCellPos: number | null = null
): boolean {
  const tableNode = tr.doc.nodeAt(tablePos);
  if (!tableNode || tableNode.type.name !== 'table') return false;

  const info = inspectTable(tableNode, tablePos);
  const hasAnyFormula = info.uniqueCells.some((c) => Boolean(c.cellNode.attrs?.formula));
  if (!hasAnyFormula) return false;

  const { results } = evaluateTableGrid(info.map.width, info.map.height, info.gridInputs);

  // Recorrer en orden descendente de posición para que los reemplazos no desplacen offsets anteriores
  const sortedCells = [...info.uniqueCells].sort((a, b) => b.cellPos - a.cellPos);
  let modified = false;

  for (const cell of sortedCells) {
    if (skipCellPos !== null && cell.cellPos === skipCellPos) continue;
    const formula = (cell.cellNode.attrs?.formula as string | null | undefined) || null;
    if (!formula || !formula.startsWith('=')) continue;

    const computed = results.get(`${cell.row},${cell.col}`);
    if (computed === undefined) continue;

    const numberFormat = (cell.cellNode.attrs?.numberFormat as CellNumberFormatId | null | undefined) || null;
    const numberDecimals = (cell.cellNode.attrs?.numberDecimals as number | null | undefined) ?? null;
    const currencySymbol = (cell.cellNode.attrs?.currencySymbol as string | null | undefined) || null;

    const displayText =
      numberFormat && numberFormat !== 'general' && numberFormat !== 'text'
        ? formatCellValue(computed, {
            format: numberFormat,
            decimals: numberDecimals,
            currencySymbol,
            omitSymbol: numberFormat === 'currency' || numberFormat === 'accounting',
          })
        : computed;

    const currentText = cell.cellNode.textContent || '';
    if (currentText !== displayText) {
      replaceCellTextInTr(tr, cell.cellPos, displayText, schema);
      modified = true;
    }
  }

  return modified;
}

/**
 * Obtiene la configuración de formato numérico de la celda activa.
 */
export function getActiveCellNumberFormat(editor: Editor | null): CellNumberFormatConfig {
  if (!editor || editor.isDestroyed) {
    return { format: 'general', decimals: null, currencySymbol: '$' };
  }
  const found = findEnclosingTableAndCell(editor.state.doc, editor.state.selection.from);
  if (!found) {
    return { format: 'general', decimals: null, currencySymbol: '$' };
  }
  const attrs = found.cellNode.attrs || {};
  return {
    format: ((attrs.numberFormat as CellNumberFormatId | null | undefined) || 'general'),
    decimals: (attrs.numberDecimals as number | null | undefined) ?? null,
    currencySymbol: (attrs.currencySymbol as string | null | undefined) || '$',
  };
}

/**
 * Aplica formato numérico (General, Número, Moneda, Porcentaje, etc.) a las celdas seleccionadas.
 */
export function applyNumberFormatToSelection(
  editor: Editor | null,
  patch: Partial<CellNumberFormatConfig>
): boolean {
  if (!editor || editor.isDestroyed) return false;
  const { state, view } = editor;
  const { selection } = state;

  const targetCells: Array<{ pos: number; node: PMNode }> = [];
  if (selection instanceof CellSelection) {
    selection.forEachCell((node, pos) => {
      targetCells.push({ pos, node });
    });
  } else {
    const found = findEnclosingTableAndCell(state.doc, selection.from);
    if (found) {
      targetCells.push({ pos: found.cellPos, node: found.cellNode });
    }
  }

  if (targetCells.length === 0) return false;

  // Orden descendente para no invalidar offsets al reemplazar texto
  const sorted = [...targetCells].sort((a, b) => b.pos - a.pos);
  const tr = state.tr;
  const affectedTables = new Set<number>();

  for (const { pos, node } of sorted) {
    const enclosing = findEnclosingTableAndCell(tr.doc, pos + 1);
    if (enclosing) affectedTables.add(enclosing.tablePos);

    const prevFormat = (node.attrs?.numberFormat as CellNumberFormatId | null | undefined) || 'general';
    const nextFormat = patch.format ?? prevFormat;
    const nextDecimals = patch.decimals !== undefined ? patch.decimals : (node.attrs?.numberDecimals ?? null);
    const nextSymbol = patch.currencySymbol !== undefined ? patch.currencySymbol : (node.attrs?.currencySymbol ?? null);
    const prevTreatDashAsZero =
      prevFormat === 'number' || prevFormat === 'currency' || prevFormat === 'accounting';

    tr.setNodeMarkup(pos, null, {
      ...node.attrs,
      numberFormat: nextFormat === 'general' ? null : nextFormat,
      numberDecimals: nextFormat === 'general' ? null : nextDecimals,
      currencySymbol: nextFormat === 'general' ? null : nextSymbol,
    });

    const formula = (node.attrs?.formula as string | null | undefined) || null;
    if (!formula) {
      const currentText = node.textContent || '';
      if (currentText.trim()) {
        if (nextFormat === 'general') {
          const parsed = parseCellNumericValue(currentText, {
            treatDashAsZero: prevTreatDashAsZero,
          });
          if (parsed !== null) {
            const plain = formatFormulaResult(parsed);
            if (plain !== currentText) {
              replaceCellTextInTr(tr, pos, plain, state.schema);
            }
          }
        } else if (nextFormat !== 'text') {
          const formatted = formatCellValue(currentText, {
            format: nextFormat,
            decimals: nextDecimals,
            currencySymbol: nextSymbol,
            omitSymbol: nextFormat === 'currency' || nextFormat === 'accounting',
            treatDashAsZero: prevTreatDashAsZero,
          });
          if (formatted !== currentText) {
            replaceCellTextInTr(tr, pos, formatted, state.schema);
          }
        }
      }
    }
  }

  // Recalcular tablas afectadas (para actualizar celdas con fórmula y sus dependientes)
  const tablePositions = Array.from(affectedTables).sort((a, b) => b - a);
  for (const tPos of tablePositions) {
    recalculateTableInTr(tr, tPos, state.schema, null);
  }

  view.dispatch(tr);
  view.focus();
  return true;
}

/**
 * Aumenta o disminuye la cantidad de decimales en las celdas seleccionadas.
 */
export function adjustNumberDecimalsInSelection(
  editor: Editor | null,
  delta: 1 | -1
): boolean {
  if (!editor || editor.isDestroyed) return false;
  const current = getActiveCellNumberFormat(editor);
  const nextFormat: CellNumberFormatId =
    current.format === 'general' || current.format === 'text' ? 'number' : current.format;
  const baseDecimals =
    typeof current.decimals === 'number'
      ? current.decimals
      : nextFormat === 'number' || nextFormat === 'currency' || nextFormat === 'accounting' || nextFormat === 'percent' || nextFormat === 'scientific'
        ? 2
        : 0;
  const nextDecimals = Math.max(0, Math.min(10, baseDecimals + delta));
  return applyNumberFormatToSelection(editor, {
    format: nextFormat,
    decimals: nextDecimals,
  });
}

/**
 * Calcula dónde insertar o reemplazar una referencia de celda dentro de una cadena de fórmula.
 */
function computeReferenceInsertion(
  text: string,
  cursorStart: number,
  cursorEnd: number,
  newRef: string,
  lastInsertedRange: { start: number; end: number } | null
): { nextText: string; nextRange: { start: number; end: number }; nextCursor: number } {
  const safeStart = Math.max(0, Math.min(text.length, cursorStart));
  const safeEnd = Math.max(safeStart, Math.min(text.length, cursorEnd));

  // Si venimos de un clic/arrastre previo y el cursor sigue en esa referencia, reemplazarla
  if (
    lastInsertedRange &&
    lastInsertedRange.start >= 0 &&
    lastInsertedRange.end <= text.length &&
    safeStart >= lastInsertedRange.start &&
    safeEnd <= lastInsertedRange.end
  ) {
    const nextText =
      text.slice(0, lastInsertedRange.start) + newRef + text.slice(lastInsertedRange.end);
    const nextEnd = lastInsertedRange.start + newRef.length;
    return {
      nextText,
      nextRange: { start: lastInsertedRange.start, end: nextEnd },
      nextCursor: nextEnd,
    };
  }

  // Si hay selección de texto dentro de la fórmula, reemplazarla
  if (safeEnd > safeStart) {
    const nextText = text.slice(0, safeStart) + newRef + text.slice(safeEnd);
    const nextEnd = safeStart + newRef.length;
    return {
      nextText,
      nextRange: { start: safeStart, end: nextEnd },
      nextCursor: nextEnd,
    };
  }

  const before = text.slice(0, safeStart);
  const after = text.slice(safeStart);

  // Si justo antes del cursor hay un operador (=, +, -, *, /, (, ,, ;), insertar nueva referencia
  if (canInsertCellReferenceAtCursor(before)) {
    const nextText = before + newRef + after;
    const nextEnd = safeStart + newRef.length;
    return {
      nextText,
      nextRange: { start: safeStart, end: nextEnd },
      nextCursor: nextEnd,
    };
  }

  // Si justo antes del cursor hay una referencia (ej. usuario hizo clic en B2 y ahora hace clic en C2), reemplazarla
  const trailingRefMatch = before.match(/(\$?[A-Za-z]{1,3}\$?[1-9]\d*(?::\$?[A-Za-z]{1,3}\$?[1-9]\d*)?)$/);
  if (trailingRefMatch) {
    const refStart = safeStart - trailingRefMatch[1].length;
    const nextText = text.slice(0, refStart) + newRef + after;
    const nextEnd = refStart + newRef.length;
    return {
      nextText,
      nextRange: { start: refStart, end: nextEnd },
      nextCursor: nextEnd,
    };
  }

  // Fallback: insertar directamente en cursor
  const nextText = before + newRef + after;
  const nextEnd = safeStart + newRef.length;
  return {
    nextText,
    nextRange: { start: safeStart, end: nextEnd },
    nextCursor: nextEnd,
  };
}

function getSmartAutoSumRangeFromInfo(info: TableStructureInfo, cellPos: number): string | null {
  const activeCell = info.cellPosToInfo.get(cellPos);
  if (!activeCell) return null;

  // 1. Buscar hacia arriba en la misma columna
  const upCoords: number[] = [];
  for (let r = activeCell.row - 1; r >= 0; r--) {
    const cell = info.coordToCell.get(`${r},${activeCell.col}`);
    if (!cell) break;
    const isFormula = Boolean(cell.cellNode.attrs?.formula);
    const num = parseCellNumericValue(cell.cellNode.textContent || '');
    if (num !== null || isFormula) {
      upCoords.push(r);
    } else {
      break;
    }
  }

  if (upCoords.length > 0) {
    const minRow = Math.min(...upCoords);
    const maxRow = Math.max(...upCoords);
    const startRef = coordsToCellRef(minRow, activeCell.col);
    const endRef = coordsToCellRef(maxRow, activeCell.col);
    return startRef === endRef ? startRef : `${startRef}:${endRef}`;
  }

  // 2. Buscar hacia la izquierda en la misma fila
  const leftCoords: number[] = [];
  for (let c = activeCell.col - 1; c >= 0; c--) {
    const cell = info.coordToCell.get(`${activeCell.row},${c}`);
    if (!cell) break;
    const isFormula = Boolean(cell.cellNode.attrs?.formula);
    const num = parseCellNumericValue(cell.cellNode.textContent || '');
    if (num !== null || isFormula) {
      leftCoords.push(c);
    } else {
      break;
    }
  }

  if (leftCoords.length > 0) {
    const minCol = Math.min(...leftCoords);
    const maxCol = Math.max(...leftCoords);
    const startRef = coordsToCellRef(activeCell.row, minCol);
    const endRef = coordsToCellRef(activeCell.row, maxCol);
    return startRef === endRef ? startRef : `${startRef}:${endRef}`;
  }

  return null;
}

const RANGE_SUGGEST_FUNCTIONS = new Set([
  'SUM',
  'SUMA',
  'AVG',
  'AVERAGE',
  'PROMEDIO',
  'MIN',
  'MAX',
  'COUNT',
  'CONTAR',
  'PRODUCT',
  'PRODUCTO',
  'MUL',
]);

export interface FormulaSuggestion {
  displayFormula: string;
  fullFormula: string;
  range: string;
  preview: string | null;
}

function computeFormulaSuggestion(
  info: TableStructureInfo,
  cellPos: number,
  draftFormula: string
): FormulaSuggestion | null {
  const trimmed = draftFormula.trim();
  if (!trimmed.startsWith('=')) return null;

  let fnName: string | null = null;
  if (trimmed === '=') {
    fnName = 'SUMA';
  } else {
    const match = trimmed.match(/^=\s*([A-Za-z.]+)\s*\(?$/);
    if (match && RANGE_SUGGEST_FUNCTIONS.has(match[1].toUpperCase())) {
      fnName = match[1].toUpperCase();
    }
  }

  if (!fnName) return null;

  const smartRange = getSmartAutoSumRangeFromInfo(info, cellPos);
  if (!smartRange) return null;

  const activeCell = info.cellPosToInfo.get(cellPos);
  if (!activeCell) return null;

  const displayFormula = `${fnName}(${smartRange})`;
  const fullFormula = `=${displayFormula}`;

  const patchedInputs = info.gridInputs.map((item) =>
    item.row === activeCell.row && item.col === activeCell.col
      ? { ...item, formula: fullFormula }
      : item
  );
  const { results } = evaluateTableGrid(info.map.width, info.map.height, patchedInputs);
  const previewRaw = results.get(`${activeCell.row},${activeCell.col}`) ?? null;
  const preview = previewRaw && !isFormulaError(previewRaw) ? previewRaw : null;

  return {
    displayFormula,
    fullFormula,
    range: smartRange,
    preview,
  };
}

function acceptFormulaSuggestionInView(
  view: EditorView,
  editing: ActiveFormulaSession,
  suggestion: FormulaSuggestion
): boolean {
  const { state } = view;
  const cellNode = state.doc.nodeAt(editing.cellPos);
  if (!cellNode) return false;

  const tr = state.tr;
  tr.setNodeMarkup(editing.cellPos, null, {
    ...cellNode.attrs,
    formula: suggestion.fullFormula,
  });
  recalculateTableInTr(tr, editing.tablePos, state.schema, null);

  const updatedCell = tr.doc.nodeAt(editing.cellPos);
  if (updatedCell) {
    const endAnchor = Math.max(editing.cellPos + 1, editing.cellPos + updatedCell.nodeSize - 1);
    tr.setSelection(TextSelection.near(tr.doc.resolve(endAnchor), -1)).scrollIntoView();
  }

  tr.setMeta(tableFormulaPluginKey, {
    type: 'commit',
    skipAppend: true,
  } satisfies TableFormulaMeta);
  view.dispatch(tr);
  view.focus();
  return true;
}

export interface AutocompleteContext {
  query: string;
  startOffset: number;
  items: FormulaFunctionInfo[];
}

function getAutocompleteContext(draftFormula: string): AutocompleteContext | null {
  if (!draftFormula.startsWith('=')) return null;
  const match = draftFormula.match(/(?:^=|[+\-*/^(=,;<>!]\s*)([A-Za-z.]*)$/);
  if (!match) return null;

  const query = match[1] || '';
  const startOffset = draftFormula.length - query.length;
  const upper = query.toUpperCase();

  const items = FORMULA_FUNCTION_CATALOG.filter(
    (fn) =>
      upper.length === 0 ||
      fn.name.startsWith(upper) ||
      fn.aliases.some((alias) => alias.startsWith(upper))
  );

  if (items.length === 0) return null;
  return { query, startOffset, items };
}

function insertAutocompleteFunctionInView(
  view: EditorView,
  editing: ActiveFormulaSession,
  fnName: string,
  ctx: AutocompleteContext
): boolean {
  const { state } = view;
  const cellNode = state.doc.nodeAt(editing.cellPos);
  if (!cellNode) return false;

  const currentText = cellNode.textContent || editing.draftFormula;
  const nextText =
    currentText.slice(0, ctx.startOffset) +
    `${fnName}(` +
    currentText.slice(ctx.startOffset + ctx.query.length);
  const nextCursorOffset = ctx.startOffset + fnName.length + 1;

  const tr = state.tr;
  replaceCellTextInTr(tr, editing.cellPos, nextText, state.schema);
  const updatedCell = tr.doc.nodeAt(editing.cellPos);
  if (updatedCell) {
    const contentStart = editing.cellPos + 2;
    const maxPos = editing.cellPos + 1 + (updatedCell.firstChild?.nodeSize ?? 2) - 1;
    tr.setSelection(TextSelection.create(tr.doc, Math.min(maxPos, contentStart + nextCursorOffset)));
  }

  tr.setMeta(tableFormulaPluginKey, {
    type: 'update-draft',
    draftFormula: nextText,
    lastInsertedRange: null,
    source: 'cell',
    skipAppend: true,
  } satisfies TableFormulaMeta);

  view.dispatch(tr);
  view.focus();
  return true;
}

/**
 * Obtiene el rango inteligente contiguo de números arriba o a la izquierda para Auto-Suma.
 */
export function getSmartAutoSumRange(editor: Editor | null): string | null {
  if (!editor || editor.isDestroyed) return null;
  const pluginState = tableFormulaPluginKey.getState(editor.state);
  if (pluginState?.activeTablePos === null || pluginState?.activeCellPos === null || !pluginState) {
    return null;
  }

  const tableNode = editor.state.doc.nodeAt(pluginState.activeTablePos);
  if (!tableNode || tableNode.type.name !== 'table') return null;

  const info = inspectTable(tableNode, pluginState.activeTablePos);
  return getSmartAutoSumRangeFromInfo(info, pluginState.activeCellPos);
}

/**
 * Evalúa una fórmula borrador en tiempo real respecto a la tabla activa (para vista previa).
 */
export function previewFormulaInActiveTable(editor: Editor | null, draftFormula: string): string | null {
  if (!editor || editor.isDestroyed) return null;
  const trimmed = draftFormula.trim();
  if (!trimmed.startsWith('=')) return null;

  const pluginState = tableFormulaPluginKey.getState(editor.state);
  if (!pluginState || pluginState.activeTablePos === null || pluginState.activeCellPos === null) {
    return null;
  }

  const tableNode = editor.state.doc.nodeAt(pluginState.activeTablePos);
  if (!tableNode || tableNode.type.name !== 'table') return null;

  const info = inspectTable(tableNode, pluginState.activeTablePos);
  const activeCell = info.cellPosToInfo.get(pluginState.activeCellPos);
  if (!activeCell) return null;

  const closedFormula = autoCloseParentheses(trimmed);
  const patchedInputs = info.gridInputs.map((item) =>
    item.row === activeCell.row && item.col === activeCell.col
      ? { ...item, formula: closedFormula }
      : item
  );

  const { results } = evaluateTableGrid(info.map.width, info.map.height, patchedInputs);
  return results.get(`${activeCell.row},${activeCell.col}`) ?? null;
}

/**
 * Inicia edición de fórmula en la celda activa (mostrando la fórmula existente o un borrador inicial).
 */
export function startCellFormulaEdit(
  editor: Editor | null,
  initialFormula?: string,
  source: 'cell' | 'bar' = 'cell'
): boolean {
  if (!editor || editor.isDestroyed) return false;
  const { state, view } = editor;
  const found = findEnclosingTableAndCell(state.doc, state.selection.from);
  if (!found) return false;

  const info = inspectTable(found.tableNode, found.tablePos);
  const mapped = info.cellPosToInfo.get(found.cellPos);
  if (!mapped) return false;

  const existingFormula = (found.cellNode.attrs?.formula as string | null | undefined) || null;
  const currentText = found.cellNode.textContent || '';
  const draft =
    initialFormula !== undefined
      ? initialFormula
      : existingFormula || (currentText.trim().startsWith('=') ? currentText.trim() : '=');

  const tr = state.tr;
  replaceCellTextInTr(tr, found.cellPos, draft, state.schema);

  // Colocar cursor al final del borrador dentro del editor si source === 'cell'
  const updatedCell = tr.doc.nodeAt(found.cellPos);
  if (updatedCell && source === 'cell') {
    const endPos = Math.max(found.cellPos + 2, found.cellPos + 1 + (updatedCell.firstChild?.nodeSize ?? 2) - 1);
    tr.setSelection(TextSelection.create(tr.doc, endPos));
  }

  tr.setMeta(tableFormulaPluginKey, {
    type: 'start-edit',
    tablePos: found.tablePos,
    cellPos: found.cellPos,
    cellCoord: mapped.coord,
    draftFormula: draft,
    originalFormula: existingFormula,
    originalText: currentText,
    source,
    skipAppend: true,
  } satisfies TableFormulaMeta);

  view.dispatch(tr);
  if (source === 'cell') {
    view.focus();
  }
  return true;
}

/**
 * Actualiza el borrador de fórmula cuando el usuario escribe desde la barra de fórmulas.
 */
export function updateDraftFormulaFromBar(
  editor: Editor | null,
  nextFormula: string,
  lastInsertedRange?: { start: number; end: number } | null
): boolean {
  if (!editor || editor.isDestroyed) return false;
  const { state, view } = editor;
  const pluginState = tableFormulaPluginKey.getState(state);

  if (!pluginState?.editing) {
    return startCellFormulaEdit(editor, nextFormula, 'bar');
  }

  const { cellPos } = pluginState.editing;
  const tr = state.tr;
  replaceCellTextInTr(tr, cellPos, nextFormula, state.schema);

  tr.setMeta(tableFormulaPluginKey, {
    type: 'update-draft',
    draftFormula: nextFormula,
    lastInsertedRange: lastInsertedRange ?? null,
    source: 'bar',
    skipAppend: true,
  } satisfies TableFormulaMeta);

  view.dispatch(tr);
  return true;
}

/**
 * Confirma y evalúa la fórmula activa en la celda.
 */
export function commitCellFormula(editor: Editor | null, formulaOverride?: string): boolean {
  if (!editor || editor.isDestroyed) return false;
  const { state, view } = editor;
  const pluginState = tableFormulaPluginKey.getState(state);
  if (!pluginState?.editing) return false;

  const { tablePos, cellPos, draftFormula } = pluginState.editing;
  const cellNode = state.doc.nodeAt(cellPos);
  if (!cellNode) return false;

  const rawText = (formulaOverride !== undefined ? formulaOverride : cellNode.textContent || draftFormula).trim();
  const tr = state.tr;

  if (rawText.startsWith('=')) {
    const finalFormula = autoCloseParentheses(rawText);
    tr.setNodeMarkup(cellPos, null, {
      ...cellNode.attrs,
      formula: finalFormula,
    });
    recalculateTableInTr(tr, tablePos, state.schema, null);
  } else {
    tr.setNodeMarkup(cellPos, null, {
      ...cellNode.attrs,
      formula: null,
    });
    replaceCellTextInTr(tr, cellPos, rawText, state.schema);
    recalculateTableInTr(tr, tablePos, state.schema, null);
  }

  tr.setMeta(tableFormulaPluginKey, {
    type: 'commit',
    skipAppend: true,
  } satisfies TableFormulaMeta);

  view.dispatch(tr);
  return true;
}

/**
 * Cancela la edición de la fórmula y restaura el contenido y atributo originales.
 */
export function cancelCellFormula(editor: Editor | null): boolean {
  if (!editor || editor.isDestroyed) return false;
  const { state, view } = editor;
  const pluginState = tableFormulaPluginKey.getState(state);
  if (!pluginState?.editing) return false;

  const { cellPos, originalFormula, originalText, tablePos } = pluginState.editing;
  const cellNode = state.doc.nodeAt(cellPos);
  if (!cellNode) return false;

  const tr = state.tr;
  tr.setNodeMarkup(cellPos, null, {
    ...cellNode.attrs,
    formula: originalFormula,
  });
  replaceCellTextInTr(tr, cellPos, originalText, state.schema);
  recalculateTableInTr(tr, tablePos, state.schema, null);

  // Colocar el cursor al final de la celda restaurada
  const restoredCell = tr.doc.nodeAt(cellPos);
  if (restoredCell) {
    const endPos = Math.max(cellPos + 2, cellPos + 1 + (restoredCell.firstChild?.nodeSize ?? 2) - 1);
    tr.setSelection(TextSelection.create(tr.doc, endPos));
  }

  tr.setMeta(tableFormulaPluginKey, {
    type: 'cancel',
    skipAppend: true,
  } satisfies TableFormulaMeta);

  view.dispatch(tr);
  view.focus();
  return true;
}

/**
 * Aplica una inserción/reemplazo de referencia de celda dentro de la sesión activa de edición.
 */
function dispatchReferenceInsert(
  view: EditorView,
  editing: ActiveFormulaSession,
  refString: string
): void {
  const { state } = view;
  const cellNode = state.doc.nodeAt(editing.cellPos);
  if (!cellNode) return;

  const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
  const isBarInputFocused =
    activeEl instanceof HTMLInputElement && activeEl.dataset.formulaBarInput === 'true';

  if (isBarInputFocused || editing.source === 'bar') {
    const currentText = isBarInputFocused ? activeEl.value : editing.draftFormula;
    const cursorStart = isBarInputFocused
      ? (activeEl.selectionStart ?? currentText.length)
      : currentText.length;
    const cursorEnd = isBarInputFocused
      ? (activeEl.selectionEnd ?? currentText.length)
      : currentText.length;

    const { nextText, nextRange, nextCursor } = computeReferenceInsertion(
      currentText,
      cursorStart,
      cursorEnd,
      refString,
      editing.lastInsertedRange
    );

    const tr = state.tr;
    replaceCellTextInTr(tr, editing.cellPos, nextText, state.schema);
    tr.setMeta(tableFormulaPluginKey, {
      type: 'update-draft',
      draftFormula: nextText,
      lastInsertedRange: nextRange,
      source: 'bar',
      skipAppend: true,
    } satisfies TableFormulaMeta);

    view.dispatch(tr);

    if (isBarInputFocused) {
      requestAnimationFrame(() => {
        activeEl.focus();
        activeEl.setSelectionRange(nextCursor, nextCursor);
      });
    }
    return;
  }

  // Modo edición directa en celda ProseMirror
  const currentText = cellNode.textContent || '';
  const contentStart = editing.cellPos + 2;
  const selFrom = state.selection.from;
  const selTo = state.selection.to;
  const insideCell = selFrom >= contentStart && selTo <= editing.cellPos + cellNode.nodeSize - 1;

  const cursorStart = insideCell ? selFrom - contentStart : currentText.length;
  const cursorEnd = insideCell ? selTo - contentStart : currentText.length;

  const { nextText, nextRange, nextCursor } = computeReferenceInsertion(
    currentText,
    cursorStart,
    cursorEnd,
    refString,
    editing.lastInsertedRange
  );

  const tr = state.tr;
  replaceCellTextInTr(tr, editing.cellPos, nextText, state.schema);

  const updatedCell = tr.doc.nodeAt(editing.cellPos);
  if (updatedCell) {
    const maxPos = editing.cellPos + 1 + (updatedCell.firstChild?.nodeSize ?? 2) - 1;
    const targetPos = Math.min(maxPos, contentStart + nextCursor);
    tr.setSelection(TextSelection.create(tr.doc, targetPos));
  }

  tr.setMeta(tableFormulaPluginKey, {
    type: 'update-draft',
    draftFormula: nextText,
    lastInsertedRange: nextRange,
    source: 'cell',
    skipAppend: true,
  } satisfies TableFormulaMeta);

  view.dispatch(tr);
  view.focus();
}

/**
 * Maneja la tecla Enter / Shift+Enter cuando hay una edición de fórmula activa.
 * Se exporta para darle prioridad también desde addKeyboardShortcuts de TipTap.
 */
export function handleTableFormulaEnterKey(view: EditorView, shiftKey = false): boolean {
  if (!view.editable) return false;
  const pluginState = tableFormulaPluginKey.getState(view.state);
  if (!pluginState?.editing) return false;

  const { editing } = pluginState;
  const cellNode = view.state.doc.nodeAt(editing.cellPos);
  const draftForAc = cellNode?.textContent || editing.draftFormula;
  const autocompleteCtx = editing.source === 'cell' ? getAutocompleteContext(draftForAc) : null;

  if (
    autocompleteCtx &&
    (autocompleteCtx.query.length > 0 ||
      (editing.autocompleteIndex !== undefined && editing.autocompleteIndex >= 0))
  ) {
    const targetIdx = Math.max(0, editing.autocompleteIndex ?? 0);
    const chosen = autocompleteCtx.items[targetIdx];
    if (chosen) {
      return insertAutocompleteFunctionInView(view, editing, chosen.name, autocompleteCtx);
    }
  }

  const rawText = draftForAc.trim();
  const tr = view.state.tr;

  if (rawText.startsWith('=')) {
    const finalFormula = autoCloseParentheses(rawText);
    tr.setNodeMarkup(editing.cellPos, null, {
      ...cellNode!.attrs,
      formula: finalFormula,
    });
    recalculateTableInTr(tr, editing.tablePos, view.state.schema, null);
  } else if (cellNode) {
    tr.setNodeMarkup(editing.cellPos, null, {
      ...cellNode.attrs,
      formula: null,
    });
    replaceCellTextInTr(tr, editing.cellPos, rawText, view.state.schema);
    recalculateTableInTr(tr, editing.tablePos, view.state.schema, null);
  }

  // Mover a la celda inferior (Enter) o superior (Shift+Enter) tras confirmar
  const updatedTable = tr.doc.nodeAt(editing.tablePos);
  if (updatedTable && updatedTable.type.name === 'table') {
    const map = TableMap.get(updatedTable);
    const tableStart = editing.tablePos + 1;
    const rect = map.findCell(editing.cellPos - tableStart);
    const targetRow = shiftKey ? rect.top - 1 : rect.bottom;
    if (targetRow >= 0 && targetRow < map.height) {
      const targetRel = map.map[targetRow * map.width + rect.left];
      const targetCellPos = tableStart + targetRel;
      const targetCell = updatedTable.nodeAt(targetRel);
      if (targetCell) {
        const endAnchor = Math.max(targetCellPos + 1, targetCellPos + targetCell.nodeSize - 1);
        tr.setSelection(TextSelection.near(tr.doc.resolve(endAnchor), -1)).scrollIntoView();
      }
    }
  }

  tr.setMeta(tableFormulaPluginKey, {
    type: 'commit',
    skipAppend: true,
  } satisfies TableFormulaMeta);
  view.dispatch(tr);
  return true;
}

/**
 * Maneja la tecla Tab cuando hay una edición de fórmula activa (sugerencia inteligente o autocompletado).
 * Se exporta para darle prioridad también desde addKeyboardShortcuts de TipTap.
 */
export function handleTableFormulaTabKey(view: EditorView): boolean {
  if (!view.editable) return false;
  const pluginState = tableFormulaPluginKey.getState(view.state);
  if (!pluginState?.editing) return false;

  const { editing } = pluginState;
  const cellNodeForAc = view.state.doc.nodeAt(editing.cellPos);
  const draftForAc = cellNodeForAc?.textContent || editing.draftFormula;
  const autocompleteCtx = editing.source === 'cell' ? getAutocompleteContext(draftForAc) : null;

  const acIdx = editing.autocompleteIndex;
  // Si el usuario no navegó manualmente por la lista y hay sugerencia inteligente, aceptarla con Tab
  if (acIdx === undefined || acIdx < 0) {
    const tableNode = view.state.doc.nodeAt(editing.tablePos);
    if (tableNode && tableNode.type.name === 'table') {
      const info = inspectTable(tableNode, editing.tablePos);
      const suggestion = computeFormulaSuggestion(info, editing.cellPos, draftForAc);
      if (suggestion && (draftForAc.trim() === '=' || !autocompleteCtx || autocompleteCtx.query.length === 0)) {
        return acceptFormulaSuggestionInView(view, editing, suggestion);
      }
    }
  }

  if (autocompleteCtx && autocompleteCtx.items.length > 0) {
    const targetIdx = Math.max(0, acIdx ?? 0);
    const chosen = autocompleteCtx.items[targetIdx];
    if (chosen) {
      return insertAutocompleteFunctionInView(view, editing, chosen.name, autocompleteCtx);
    }
  }

  // Si no había sugerencia ni autocompletado aplicable, confirmar la fórmula antes de dejar avanzar
  const rawText = draftForAc.trim();
  const tr = view.state.tr;
  if (rawText.startsWith('=') && cellNodeForAc) {
    const finalFormula = autoCloseParentheses(rawText);
    tr.setNodeMarkup(editing.cellPos, null, {
      ...cellNodeForAc.attrs,
      formula: finalFormula,
    });
    recalculateTableInTr(tr, editing.tablePos, view.state.schema, null);
    tr.setMeta(tableFormulaPluginKey, {
      type: 'commit',
      skipAppend: true,
    } satisfies TableFormulaMeta);
    view.dispatch(tr);
  }
  return false;
}

export function createTableFormulaPlugin(): Plugin<TableFormulaPluginState> {
  return new Plugin<TableFormulaPluginState>({
    key: tableFormulaPluginKey,

    state: {
      init(_, state): TableFormulaPluginState {
        const found = findEnclosingTableAndCell(state.doc, state.selection.from);
        if (!found) {
          return {
            activeTablePos: null,
            activeCellPos: null,
            activeCellCoord: null,
            activeCellFormula: null,
            editing: null,
          };
        }
        const info = inspectTable(found.tableNode, found.tablePos);
        const mapped = info.cellPosToInfo.get(found.cellPos);
        const formula = (found.cellNode.attrs?.formula as string | null | undefined) || null;
        return {
          activeTablePos: found.tablePos,
          activeCellPos: found.cellPos,
          activeCellCoord: mapped?.coord || null,
          activeCellFormula: formula,
          editing: null,
        };
      },

      apply(tr, prev, _oldState, newState): TableFormulaPluginState {
        const meta = tr.getMeta(tableFormulaPluginKey) as TableFormulaMeta | undefined;
        const found = findEnclosingTableAndCell(newState.doc, newState.selection.from);

        let activeTablePos: number | null = null;
        let activeCellPos: number | null = null;
        let activeCellCoord: string | null = null;
        let activeCellFormula: string | null = null;

        if (found) {
          const info = inspectTable(found.tableNode, found.tablePos);
          const mapped = info.cellPosToInfo.get(found.cellPos);
          activeTablePos = found.tablePos;
          activeCellPos = found.cellPos;
          activeCellCoord = mapped?.coord || null;
          activeCellFormula = (found.cellNode.attrs?.formula as string | null | undefined) || null;
        }

        if (meta?.type === 'commit' || meta?.type === 'cancel') {
          return {
            activeTablePos,
            activeCellPos,
            activeCellCoord,
            activeCellFormula,
            editing: null,
          };
        }

        if (meta?.type === 'start-edit') {
          return {
            activeTablePos: meta.tablePos,
            activeCellPos: meta.cellPos,
            activeCellCoord: meta.cellCoord,
            activeCellFormula: meta.originalFormula,
            editing: {
              tablePos: meta.tablePos,
              cellPos: meta.cellPos,
              cellCoord: meta.cellCoord,
              draftFormula: meta.draftFormula,
              originalFormula: meta.originalFormula,
              originalText: meta.originalText,
              lastInsertedRange: null,
              source: meta.source,
            },
          };
        }

        // Mapear sesión activa si existe
        let nextEditing = prev.editing;
        if (nextEditing) {
          const mappedCellPos = tr.mapping.map(nextEditing.cellPos);
          const mappedTablePos = tr.mapping.map(nextEditing.tablePos);
          const cellNode = newState.doc.nodeAt(mappedCellPos);
          const tableNode = newState.doc.nodeAt(mappedTablePos);

          if (!cellNode || !tableNode || tableNode.type.name !== 'table') {
            nextEditing = null;
          } else if (meta?.type === 'autocomplete-nav') {
            nextEditing = {
              ...nextEditing,
              autocompleteIndex: meta.index,
            };
          } else if (meta?.type === 'update-draft') {
            nextEditing = {
              ...nextEditing,
              tablePos: mappedTablePos,
              cellPos: mappedCellPos,
              draftFormula: meta.draftFormula,
              lastInsertedRange:
                meta.lastInsertedRange !== undefined
                  ? meta.lastInsertedRange
                  : nextEditing.lastInsertedRange,
              source: meta.source ?? nextEditing.source,
              autocompleteIndex: undefined,
            };
          } else {
            // Si el usuario salió de la celda en edición (y no es source === 'bar' con foco en barra)
            const cursorStillInEditingCell =
              found !== null && found.cellPos === mappedCellPos;
            const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
            const isBarFocused =
              activeEl instanceof HTMLInputElement && activeEl.dataset.formulaBarInput === 'true';

            if (!cursorStillInEditingCell && !isBarFocused) {
              nextEditing = null;
            } else {
              const currentText = cellNode.textContent || '';
              if (nextEditing.source === 'cell' && !currentText.startsWith('=')) {
                // El usuario borró el '=' al inicio
                nextEditing = null;
              } else {
                const textChanged = currentText !== nextEditing.draftFormula;
                nextEditing = {
                  ...nextEditing,
                  tablePos: mappedTablePos,
                  cellPos: mappedCellPos,
                  draftFormula: nextEditing.source === 'cell' ? currentText : nextEditing.draftFormula,
                  lastInsertedRange: textChanged ? null : nextEditing.lastInsertedRange,
                  autocompleteIndex: textChanged ? undefined : nextEditing.autocompleteIndex,
                };
              }
            }
          }
        } else if (found && tr.docChanged && !meta?.skipAppend) {
          // Detectar si el usuario comenzó a escribir '=' al inicio de una celda normal
          const text = found.cellNode.textContent || '';
          if (text.startsWith('=')) {
            const info = inspectTable(found.tableNode, found.tablePos);
            const mapped = info.cellPosToInfo.get(found.cellPos);
            if (mapped) {
              nextEditing = {
                tablePos: found.tablePos,
                cellPos: found.cellPos,
                cellCoord: mapped.coord,
                draftFormula: text,
                originalFormula: (found.cellNode.attrs?.formula as string | null | undefined) || null,
                originalText: '',
                lastInsertedRange: null,
                source: 'cell',
              };
            }
          }
        }

        return {
          activeTablePos,
          activeCellPos,
          activeCellCoord,
          activeCellFormula,
          editing: nextEditing,
        };
      },
    },

    appendTransaction(transactions, oldState, newState) {
      const hasSkipMeta = transactions.some((t) => {
        const m = t.getMeta(tableFormulaPluginKey) as TableFormulaMeta | undefined;
        return Boolean(m?.skipAppend);
      });
      if (hasSkipMeta) return null;

      const docChanged = transactions.some((t) => t.docChanged);
      const oldPlugin = tableFormulaPluginKey.getState(oldState);
      const newPlugin = tableFormulaPluginKey.getState(newState);

      const tr = newState.tr;
      let modified = false;

      // 1. Si el usuario salió de una celda que estaba en edición de fórmula, hacer auto-commit
      if (oldPlugin?.editing && !newPlugin?.editing) {
        let mappedCellPos = oldPlugin.editing.cellPos;
        let mappedTablePos = oldPlugin.editing.tablePos;
        for (const t of transactions) {
          mappedCellPos = t.mapping.map(mappedCellPos);
          mappedTablePos = t.mapping.map(mappedTablePos);
        }

        const cellNode = tr.doc.nodeAt(mappedCellPos);
        const tableNode = tr.doc.nodeAt(mappedTablePos);
        if (
          cellNode &&
          tableNode &&
          (cellNode.type.name === 'tableCell' || cellNode.type.name === 'tableHeader')
        ) {
          const text = (cellNode.textContent || '').trim();
          if (text.startsWith('=')) {
            const finalFormula = autoCloseParentheses(text);
            tr.setNodeMarkup(mappedCellPos, null, {
              ...cellNode.attrs,
              formula: finalFormula,
            });
            modified = true;
          } else if (cellNode.attrs?.formula) {
            tr.setNodeMarkup(mappedCellPos, null, {
              ...cellNode.attrs,
              formula: null,
            });
            modified = true;
          }
        }
      }

      // 1b. Si el usuario salió de una celda normal que tiene formato numérico configurado, formatear su valor
      const isSyncOrHistorySkip = transactions.some(
        (t) => Boolean(t.getMeta('y-sync$')) || t.getMeta('addToHistory') === false
      );
      if (
        !isSyncOrHistorySkip &&
        oldPlugin &&
        oldPlugin.activeCellPos !== null &&
        oldPlugin.activeCellPos !== newPlugin?.activeCellPos &&
        !oldPlugin.editing
      ) {
        let mappedPrevCell = oldPlugin.activeCellPos;
        for (const t of transactions) {
          mappedPrevCell = t.mapping.map(mappedPrevCell);
        }
        const prevCellNode = tr.doc.nodeAt(mappedPrevCell);
        if (
          prevCellNode &&
          (prevCellNode.type.name === 'tableCell' || prevCellNode.type.name === 'tableHeader') &&
          !prevCellNode.attrs?.formula
        ) {
          const fmt = prevCellNode.attrs?.numberFormat as CellNumberFormatId | null | undefined;
          if (fmt && fmt !== 'general' && fmt !== 'text') {
            const rawText = prevCellNode.textContent || '';
            const formatted = formatCellValue(rawText, {
              format: fmt,
              decimals: (prevCellNode.attrs?.numberDecimals as number | null | undefined) ?? null,
              currencySymbol: (prevCellNode.attrs?.currencySymbol as string | null | undefined) || null,
              omitSymbol: fmt === 'currency' || fmt === 'accounting',
            });
            if (formatted !== rawText) {
              replaceCellTextInTr(tr, mappedPrevCell, formatted, newState.schema);
              modified = true;
            }
          }
        }
      }

      if (!docChanged && !modified) return null;

      // 2. Detectar celdas con `formula` que fueron editadas manualmente sin modo '=' (ej. borrar o escribir número)
      if (docChanged) {
        const editedRanges: Array<{ from: number; to: number }> = [];
        for (const t of transactions) {
          if (!t.docChanged) continue;
          // Ignorar transacciones de sincronización/hidratación (Yjs, carga inicial, historial desactivado)
          if (t.getMeta('y-sync$') || t.getMeta('addToHistory') === false) continue;
          t.steps.forEach((step) => {
            const map = step.getMap();
            map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
              editedRanges.push({ from: newStart, to: newEnd });
            });
          });
        }

        const editingCellPos = newPlugin?.editing?.cellPos ?? null;

        if (editedRanges.length > 0) {
          tr.doc.descendants((node, pos) => {
            if (node.type.name !== 'tableCell' && node.type.name !== 'tableHeader') {
              return true;
            }
            if (editingCellPos !== null && pos === editingCellPos) {
              return false;
            }
            const formula = node.attrs?.formula as string | null | undefined;
            if (!formula) return false;

            const cellEnd = pos + node.nodeSize;
            // Solo considerar edición manual si el paso ocurrió estrictamente dentro del contenido de la celda
            const touched = editedRanges.some((r) => r.from > pos && r.to < cellEnd);
            if (touched) {
              const currentText = (node.textContent || '').trim();
              if (!currentText.startsWith('=')) {
                tr.setNodeMarkup(pos, null, {
                  ...node.attrs,
                  formula: null,
                });
                modified = true;
              }
            }
            return false;
          });
        }
      }

      // 3. Recalcular todas las tablas con fórmulas (saltando la celda actualmente en edición)
      const editingCellPos = newPlugin?.editing?.cellPos ?? null;
      const tablePositions: number[] = [];
      tr.doc.descendants((node, pos) => {
        if (node.type.name === 'table') {
          tablePositions.push(pos);
          return false;
        }
        return true;
      });

      // Recorrer de atrás hacia adelante para evitar corrimiento de posiciones entre tablas
      for (let i = tablePositions.length - 1; i >= 0; i--) {
        const tPos = tablePositions[i];
        const skipPos =
          editingCellPos !== null && newPlugin?.editing?.tablePos === tPos ? editingCellPos : null;
        if (recalculateTableInTr(tr, tPos, newState.schema, skipPos)) {
          modified = true;
        }
      }

      if (!modified) return null;

      tr.setMeta(tableFormulaPluginKey, {
        type: 'recalculate',
        skipAppend: true,
      } satisfies TableFormulaMeta);
      // Solo omitir historial si la transacción original tampoco debía ir al historial (ej. y-sync$ / hidratación).
      // Si fue una edición local del usuario, mantener addToHistory para que ySyncPlugin no descarte el Ctrl+Z / Ctrl+Y.
      if (isSyncOrHistorySkip) {
        tr.setMeta('addToHistory', false);
      }
      return tr;
    },

    props: {
      decorations(state) {
        const pluginState = tableFormulaPluginKey.getState(state);
        if (!pluginState) return DecorationSet.empty;

        const decorations: Decoration[] = [];
        const { activeTablePos, editing } = pluginState;

        // Mapa de celdas referenciadas si estamos editando una fórmula
        const refInfoByCoord = new Map<
          string,
          { colorIndex: number; top: boolean; bottom: boolean; left: boolean; right: boolean }
        >();
        if (editing) {
          const spans = extractFormulaReferences(editing.draftFormula);
          for (const span of spans) {
            let minR = Infinity;
            let maxR = -Infinity;
            let minC = Infinity;
            let maxC = -Infinity;
            for (const c of span.cells) {
              if (c.row < minR) minR = c.row;
              if (c.row > maxR) maxR = c.row;
              if (c.col < minC) minC = c.col;
              if (c.col > maxC) maxC = c.col;
            }
            for (const c of span.cells) {
              const key = `${c.row},${c.col}`;
              if (!refInfoByCoord.has(key)) {
                refInfoByCoord.set(key, {
                  colorIndex: span.colorIndex,
                  top: c.row === minR,
                  bottom: c.row === maxR,
                  left: c.col === minC,
                  right: c.col === maxC,
                });
              }
            }
          }
        }

        state.doc.descendants((node, pos) => {
          if (node.type.name !== 'table') return true;

          const isActiveTable = activeTablePos === pos;
          const isEditingThisTable = editing?.tablePos === pos;

          if (isActiveTable) {
            decorations.push(
              Decoration.node(pos, pos + node.nodeSize, {
                class: isEditingThisTable
                  ? 'veyra-table-coords-active veyra-table-formula-mode'
                  : 'veyra-table-coords-active',
              })
            );
          }

          const info = inspectTable(node, pos);
          const activeSuggestion =
            isEditingThisTable && editing
              ? computeFormulaSuggestion(info, editing.cellPos, editing.draftFormula)
              : null;

          const suggestRangeCoords = new Map<
            string,
            { top: boolean; bottom: boolean; left: boolean; right: boolean }
          >();
          if (activeSuggestion) {
            const suggestSpans = extractFormulaReferences(activeSuggestion.fullFormula);
            for (const span of suggestSpans) {
              let minR = Infinity;
              let maxR = -Infinity;
              let minC = Infinity;
              let maxC = -Infinity;
              for (const c of span.cells) {
                if (c.row < minR) minR = c.row;
                if (c.row > maxR) maxR = c.row;
                if (c.col < minC) minC = c.col;
                if (c.col > maxC) maxC = c.col;
              }
              for (const c of span.cells) {
                suggestRangeCoords.set(`${c.row},${c.col}`, {
                  top: c.row === minR,
                  bottom: c.row === maxR,
                  left: c.col === minC,
                  right: c.col === maxC,
                });
              }
            }
          }

          for (const cell of info.uniqueCells) {
            const attrs: Record<string, string> = {};
            const classes: string[] = [];

            const formula = cell.cellNode.attrs?.formula as string | null | undefined;
            if (formula) {
              classes.push('veyra-formula-cell');
              if ((cell.cellNode.textContent || '').trim().startsWith('#')) {
                classes.push('veyra-formula-error');
              }
            }

            if (isActiveTable) {
              attrs['data-cell-coord'] = cell.coord;
              if (cell.row === 0) {
                attrs['data-col-label'] = colIndexToLetter(cell.col);
              }
              if (cell.col === 0) {
                attrs['data-row-label'] = String(cell.row + 1);
              }
            }

            if (isEditingThisTable && editing) {
              if (cell.cellPos === editing.cellPos) {
                classes.push('veyra-formula-editing-cell');
              } else {
                const refInfo = refInfoByCoord.get(`${cell.row},${cell.col}`);
                if (refInfo !== undefined) {
                  classes.push('veyra-formula-ref', `veyra-formula-ref-color-${refInfo.colorIndex}`);
                  if (refInfo.top) classes.push('veyra-formula-range-top');
                  if (refInfo.bottom) classes.push('veyra-formula-range-bottom');
                  if (refInfo.left) classes.push('veyra-formula-range-left');
                  if (refInfo.right) classes.push('veyra-formula-range-right');
                } else {
                  const suggestEdge = suggestRangeCoords.get(`${cell.row},${cell.col}`);
                  if (suggestEdge) {
                    classes.push('veyra-formula-suggest-range');
                    if (suggestEdge.top) classes.push('veyra-formula-range-top');
                    if (suggestEdge.bottom) classes.push('veyra-formula-range-bottom');
                    if (suggestEdge.left) classes.push('veyra-formula-range-left');
                    if (suggestEdge.right) classes.push('veyra-formula-range-right');
                  }
                }
              }
            }

            if (classes.length > 0) {
              attrs.class = classes.join(' ');
            }

            if (Object.keys(attrs).length > 0) {
              decorations.push(
                Decoration.node(cell.cellPos, cell.cellPos + cell.cellNode.nodeSize, attrs)
              );
            }
          }

          return false;
        });

        return DecorationSet.create(state.doc, decorations);
      },

      handleDOMEvents: {
        mousedown(view, event) {
          if (!view.editable || event.button !== 0) return false;
          const pluginState = tableFormulaPluginKey.getState(view.state);
          const editing = pluginState?.editing;
          if (!editing) return false;

          const targetCell = findCellFromDOMTarget(view, event.target);
          if (!targetCell) return false;

          // Solo interceptar clics sobre OTRAS celdas de la MISMA tabla
          if (
            targetCell.tablePos !== editing.tablePos ||
            targetCell.cellPos === editing.cellPos
          ) {
            return false;
          }

          // Verificar si corresponde insertar o reemplazar una referencia
          const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
          const isBarInputFocused =
            activeEl instanceof HTMLInputElement && activeEl.dataset.formulaBarInput === 'true';

          let textBeforeCursor = editing.draftFormula;
          if (isBarInputFocused) {
            const pos = activeEl.selectionStart ?? activeEl.value.length;
            textBeforeCursor = activeEl.value.slice(0, pos);
          } else {
            const cellNode = view.state.doc.nodeAt(editing.cellPos);
            const contentStart = editing.cellPos + 2;
            const selFrom = view.state.selection.from;
            if (cellNode && selFrom >= contentStart && selFrom <= editing.cellPos + cellNode.nodeSize - 1) {
              textBeforeCursor = (cellNode.textContent || '').slice(0, selFrom - contentStart);
            }
          }

          const hasTrailingRef = /(\$?[A-Za-z]{1,3}\$?[1-9]\d*(?::\$?[A-Za-z]{1,3}\$?[1-9]\d*)?)$/.test(
            textBeforeCursor
          );
          const trailingFnMatch = textBeforeCursor.match(
            /^=(?:.*[^A-Za-z0-9_.])?([A-Za-z][A-Za-z0-9_.]*)$/
          );
          const isTrailingFnWithoutParen = Boolean(
            trailingFnMatch && !/^(\$?[A-Za-z]{1,3}\$?[1-9]\d*)$/.test(trailingFnMatch[1])
          );

          if (
            !canInsertCellReferenceAtCursor(textBeforeCursor) &&
            !hasTrailingRef &&
            !editing.lastInsertedRange &&
            !isTrailingFnWithoutParen
          ) {
            return false;
          }

          event.preventDefault();
          event.stopPropagation();

          let activeEditingSession = editing;
          if (isTrailingFnWithoutParen && !canInsertCellReferenceAtCursor(textBeforeCursor)) {
            const currentCellNode = view.state.doc.nodeAt(editing.cellPos);
            if (currentCellNode) {
              const currentText = isBarInputFocused
                ? activeEl.value
                : currentCellNode.textContent || editing.draftFormula;
              const cursorPos = isBarInputFocused
                ? (activeEl.selectionStart ?? currentText.length)
                : (() => {
                    const contentStart = editing.cellPos + 2;
                    const selFrom = view.state.selection.from;
                    return selFrom >= contentStart &&
                      selFrom <= editing.cellPos + currentCellNode.nodeSize - 1
                      ? selFrom - contentStart
                      : currentText.length;
                  })();
              const withParen =
                currentText.slice(0, cursorPos) + '(' + currentText.slice(cursorPos);
              const parenTr = view.state.tr;
              replaceCellTextInTr(parenTr, editing.cellPos, withParen, view.state.schema);
              if (!isBarInputFocused) {
                const updated = parenTr.doc.nodeAt(editing.cellPos);
                if (updated) {
                  const maxP =
                    editing.cellPos + 1 + (updated.firstChild?.nodeSize ?? 2) - 1;
                  parenTr.setSelection(
                    TextSelection.create(
                      parenTr.doc,
                      Math.min(maxP, editing.cellPos + 2 + cursorPos + 1)
                    )
                  );
                }
              }
              parenTr.setMeta(tableFormulaPluginKey, {
                type: 'update-draft',
                draftFormula: withParen,
                lastInsertedRange: null,
                skipAppend: true,
              } satisfies TableFormulaMeta);
              view.dispatch(parenTr);
              if (isBarInputFocused) {
                activeEl.value = withParen;
                activeEl.setSelectionRange(cursorPos + 1, cursorPos + 1);
              }
              activeEditingSession =
                tableFormulaPluginKey.getState(view.state)?.editing ?? activeEditingSession;
            }
          }

          const anchorRow = targetCell.row;
          const anchorCol = targetCell.col;
          let lastEndRow = anchorRow;
          let lastEndCol = anchorCol;

          const initialRef = coordsToCellRef(anchorRow, anchorCol);
          dispatchReferenceInsert(view, activeEditingSession, initialRef);

          const onMouseMove = (moveEvent: MouseEvent) => {
            const hoverCell = findCellFromDOMTarget(view, moveEvent.target);
            if (!hoverCell || hoverCell.tablePos !== editing.tablePos) return;
            if (hoverCell.cellPos === editing.cellPos) return;
            if (hoverCell.row === lastEndRow && hoverCell.col === lastEndCol) return;

            lastEndRow = hoverCell.row;
            lastEndCol = hoverCell.col;

            const minR = Math.min(anchorRow, lastEndRow);
            const maxR = Math.max(anchorRow, lastEndRow);
            const minC = Math.min(anchorCol, lastEndCol);
            const maxC = Math.max(anchorCol, lastEndCol);

            const refStr =
              minR === maxR && minC === maxC
                ? coordsToCellRef(minR, minC)
                : `${coordsToCellRef(minR, minC)}:${coordsToCellRef(maxR, maxC)}`;

            const latestEditing = tableFormulaPluginKey.getState(view.state)?.editing;
            if (latestEditing) {
              dispatchReferenceInsert(view, latestEditing, refStr);
            }
          };

          const onMouseUp = () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
          };

          window.addEventListener('mousemove', onMouseMove);
          window.addEventListener('mouseup', onMouseUp);
          return true;
        },

        dblclick(view, event) {
          if (!view.editable) return false;
          const pluginState = tableFormulaPluginKey.getState(view.state);
          if (pluginState?.editing) return false;

          const targetCell = findCellFromDOMTarget(view, event.target);
          if (!targetCell) return false;

          const cellNode = view.state.doc.nodeAt(targetCell.cellPos);
          const formula = cellNode?.attrs?.formula as string | null | undefined;
          if (!formula) return false;

          const info = inspectTable(
            view.state.doc.nodeAt(targetCell.tablePos)!,
            targetCell.tablePos
          );
          const mapped = info.cellPosToInfo.get(targetCell.cellPos);
          if (!mapped) return false;

          event.preventDefault();
          const tr = view.state.tr;
          replaceCellTextInTr(tr, targetCell.cellPos, formula, view.state.schema);
          const updatedCell = tr.doc.nodeAt(targetCell.cellPos);
          if (updatedCell) {
            const endPos = Math.max(
              targetCell.cellPos + 2,
              targetCell.cellPos + 1 + (updatedCell.firstChild?.nodeSize ?? 2) - 1
            );
            tr.setSelection(TextSelection.create(tr.doc, endPos));
          }
          tr.setMeta(tableFormulaPluginKey, {
            type: 'start-edit',
            tablePos: targetCell.tablePos,
            cellPos: targetCell.cellPos,
            cellCoord: mapped.coord,
            draftFormula: formula,
            originalFormula: formula,
            originalText: cellNode?.textContent || '',
            source: 'cell',
            skipAppend: true,
          } satisfies TableFormulaMeta);
          view.dispatch(tr);
          view.focus();
          return true;
        },
      },

      handleKeyDown(view, event) {
        if (!view.editable) return false;
        const pluginState = tableFormulaPluginKey.getState(view.state);
        if (!pluginState) return false;

        // Modo edición activo
        if (pluginState.editing) {
          const cellNodeForAc = view.state.doc.nodeAt(pluginState.editing.cellPos);
          const draftForAc = cellNodeForAc?.textContent || pluginState.editing.draftFormula;
          const autocompleteCtx =
            pluginState.editing.source === 'cell' ? getAutocompleteContext(draftForAc) : null;

          if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && autocompleteCtx) {
            event.preventDefault();
            const len = autocompleteCtx.items.length;
            const currentIdx = pluginState.editing.autocompleteIndex ?? -1;
            const nextIdx =
              event.key === 'ArrowDown'
                ? currentIdx + 1 >= len
                  ? 0
                  : currentIdx + 1
                : currentIdx <= 0
                  ? len - 1
                  : currentIdx - 1;
            const tr = view.state.tr.setMeta(tableFormulaPluginKey, {
              type: 'autocomplete-nav',
              index: nextIdx,
              skipAppend: true,
            } satisfies TableFormulaMeta);
            view.dispatch(tr);
            return true;
          }

          if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            return handleTableFormulaEnterKey(view, event.shiftKey);
          }

          if (event.key === 'Escape') {
            event.preventDefault();
            const { cellPos, originalFormula, originalText, tablePos } = pluginState.editing;
            const cellNode = view.state.doc.nodeAt(cellPos);
            if (!cellNode) return true;

            const tr = view.state.tr;
            tr.setNodeMarkup(cellPos, null, {
              ...cellNode.attrs,
              formula: originalFormula,
            });
            replaceCellTextInTr(tr, cellPos, originalText, view.state.schema);
            recalculateTableInTr(tr, tablePos, view.state.schema, null);

            const restored = tr.doc.nodeAt(cellPos);
            if (restored) {
              const endPos = Math.max(cellPos + 2, cellPos + 1 + (restored.firstChild?.nodeSize ?? 2) - 1);
              tr.setSelection(TextSelection.create(tr.doc, endPos));
            }
            tr.setMeta(tableFormulaPluginKey, {
              type: 'cancel',
              skipAppend: true,
            } satisfies TableFormulaMeta);
            view.dispatch(tr);
            return true;
          }

          if (event.key === 'Tab') {
            const handled = handleTableFormulaTabKey(view);
            if (handled) {
              event.preventDefault();
              return true;
            }
            return false;
          }
        } else if (event.key === 'F2' && pluginState.activeCellPos !== null && pluginState.activeCellFormula) {
          event.preventDefault();
          const cellNode = view.state.doc.nodeAt(pluginState.activeCellPos);
          if (!cellNode || pluginState.activeTablePos === null || !pluginState.activeCellCoord) return true;

          const tr = view.state.tr;
          replaceCellTextInTr(tr, pluginState.activeCellPos, pluginState.activeCellFormula, view.state.schema);
          const updatedCell = tr.doc.nodeAt(pluginState.activeCellPos);
          if (updatedCell) {
            const endPos = Math.max(
              pluginState.activeCellPos + 2,
              pluginState.activeCellPos + 1 + (updatedCell.firstChild?.nodeSize ?? 2) - 1
            );
            tr.setSelection(TextSelection.create(tr.doc, endPos));
          }
          tr.setMeta(tableFormulaPluginKey, {
            type: 'start-edit',
            tablePos: pluginState.activeTablePos,
            cellPos: pluginState.activeCellPos,
            cellCoord: pluginState.activeCellCoord,
            draftFormula: pluginState.activeCellFormula,
            originalFormula: pluginState.activeCellFormula,
            originalText: cellNode.textContent || '',
            source: 'cell',
            skipAppend: true,
          } satisfies TableFormulaMeta);
          view.dispatch(tr);
          return true;
        }

        return false;
      },
    },

    view(editorView) {
      let popupEl: HTMLDivElement | null = null;
      let lastKey = '';

      const removePopup = () => {
        if (popupEl && popupEl.parentNode) {
          popupEl.parentNode.removeChild(popupEl);
        }
        popupEl = null;
        lastKey = '';
      };

      const positionPopup = (editing: ActiveFormulaSession) => {
        if (!popupEl) return;
        const dom = editorView.nodeDOM(editing.cellPos);
        if (!(dom instanceof HTMLElement)) {
          removePopup();
          return;
        }
        const rect = dom.getBoundingClientRect();
        const popupHeight = popupEl.offsetHeight || 220;
        const spaceBelow = window.innerHeight - rect.bottom;
        const top =
          spaceBelow >= popupHeight + 12 || spaceBelow >= 140
            ? rect.bottom + 6
            : Math.max(8, rect.top - popupHeight - 6);
        const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - 330));
        popupEl.style.top = `${Math.round(top)}px`;
        popupEl.style.left = `${Math.round(left)}px`;
      };

      const syncPopup = (view: EditorView) => {
        if (typeof document === 'undefined' || !view.editable) {
          removePopup();
          return;
        }
        const pluginState = tableFormulaPluginKey.getState(view.state);
        const editing = pluginState?.editing;
        if (!editing || editing.source !== 'cell') {
          removePopup();
          return;
        }

        const tableNode = view.state.doc.nodeAt(editing.tablePos);
        if (!tableNode || tableNode.type.name !== 'table') {
          removePopup();
          return;
        }

        const info = inspectTable(tableNode, editing.tablePos);
        const activeSuggestion = computeFormulaSuggestion(info, editing.cellPos, editing.draftFormula);
        const rawAutocompleteCtx = getAutocompleteContext(editing.draftFormula);
        // Si ya eligió una función con '(' (ej. =PROMEDIO() y hay sugerencia inteligente, no mostrar la lista redundante debajo
        const autocompleteCtx =
          activeSuggestion && editing.draftFormula.trim() !== '=' && rawAutocompleteCtx?.query === ''
            ? null
            : rawAutocompleteCtx;

        if (!activeSuggestion && (!autocompleteCtx || autocompleteCtx.items.length === 0)) {
          removePopup();
          return;
        }

        const activeIdx =
          editing.autocompleteIndex !== undefined
            ? editing.autocompleteIndex
            : activeSuggestion && (autocompleteCtx?.query ?? '') === ''
              ? -1
              : 0;

        const nextKey = `${editing.cellPos}|${editing.draftFormula}|${activeIdx}|${activeSuggestion?.fullFormula || ''}`;

        if (!popupEl) {
          popupEl = document.createElement('div');
          popupEl.className = 'veyra-formula-autocomplete';
          document.body.appendChild(popupEl);
        }

        if (nextKey !== lastKey) {
          lastKey = nextKey;
          popupEl.innerHTML = '';

          if (activeSuggestion) {
            const pill = document.createElement('div');
            pill.className = 'veyra-formula-suggest-header';

            const tabKey = document.createElement('kbd');
            tabKey.className = 'veyra-formula-suggest-tab';
            tabKey.textContent = 'Tab';

            const formulaSpan = document.createElement('span');
            formulaSpan.className = 'veyra-formula-suggest-expr';
            formulaSpan.textContent = activeSuggestion.displayFormula;

            pill.appendChild(tabKey);
            pill.appendChild(formulaSpan);

            if (activeSuggestion.preview !== null) {
              const previewSpan = document.createElement('span');
              previewSpan.className = 'veyra-formula-suggest-preview';
              previewSpan.textContent = activeSuggestion.preview;
              pill.appendChild(previewSpan);
            }

            pill.addEventListener('mousedown', (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              const latestState = tableFormulaPluginKey.getState(view.state);
              if (latestState?.editing) {
                acceptFormulaSuggestionInView(view, latestState.editing, activeSuggestion);
              }
            });

            popupEl.appendChild(pill);
          }

          if (autocompleteCtx && autocompleteCtx.items.length > 0) {
            const list = document.createElement('div');
            list.className = 'veyra-formula-autocomplete-list';

            autocompleteCtx.items.forEach((fn, idx) => {
              const item = document.createElement('button');
              item.type = 'button';
              item.className =
                idx === activeIdx
                  ? 'veyra-formula-autocomplete-item is-active'
                  : 'veyra-formula-autocomplete-item';

              const left = document.createElement('div');
              left.className = 'veyra-formula-autocomplete-left';

              const nameEl = document.createElement('span');
              nameEl.className = 'veyra-formula-autocomplete-name';
              nameEl.textContent = fn.name;

              const descEl = document.createElement('span');
              descEl.className = 'veyra-formula-autocomplete-desc';
              descEl.textContent = fn.description;

              left.appendChild(nameEl);
              left.appendChild(descEl);

              const syntaxEl = document.createElement('code');
              syntaxEl.className = 'veyra-formula-autocomplete-syntax';
              syntaxEl.textContent = fn.syntax;

              item.appendChild(left);
              item.appendChild(syntaxEl);

              item.addEventListener('mousedown', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                const latestState = tableFormulaPluginKey.getState(view.state);
                if (latestState?.editing) {
                  insertAutocompleteFunctionInView(
                    view,
                    latestState.editing,
                    fn.name,
                    autocompleteCtx
                  );
                }
              });

              list.appendChild(item);
              if (idx === activeIdx) {
                requestAnimationFrame(() => item.scrollIntoView({ block: 'nearest' }));
              }
            });

            popupEl.appendChild(list);
          }
        }

        requestAnimationFrame(() => {
          const latestEditing = tableFormulaPluginKey.getState(view.state)?.editing;
          if (latestEditing) positionPopup(latestEditing);
        });
      };

      const onReposition = () => {
        const latestEditing = tableFormulaPluginKey.getState(editorView.state)?.editing;
        if (latestEditing && popupEl) {
          positionPopup(latestEditing);
        }
      };

      if (typeof window !== 'undefined') {
        window.addEventListener('scroll', onReposition, true);
        window.addEventListener('resize', onReposition);
      }

      syncPopup(editorView);

      return {
        update(view) {
          syncPopup(view);
        },
        destroy() {
          if (typeof window !== 'undefined') {
            window.removeEventListener('scroll', onReposition, true);
            window.removeEventListener('resize', onReposition);
          }
          removePopup();
        },
      };
    },
  });
}
