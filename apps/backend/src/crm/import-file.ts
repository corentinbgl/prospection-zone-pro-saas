import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { inflateRawSync } from 'node:zlib';

const maxFile = 2_000_000;
const maxInflated = 18_000_000;
const maxRows = 5001;
const maxColumns = 80;

function checkZip(data: Buffer<ArrayBuffer>) {
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (
    end < 0 ||
    end + 22 > data.length ||
    data.readUInt16LE(end + 4) !== 0 ||
    data.readUInt16LE(end + 6) !== 0
  )
    throw new BadRequestException('Archive XLSX invalide.');
  const count = data.readUInt16LE(end + 10);
  let pos = data.readUInt32LE(end + 16);
  if (count > 200 || pos + data.readUInt32LE(end + 12) !== end)
    throw new BadRequestException('Archive XLSX non prise en charge.');
  let budget = maxInflated;
  const names = new Set<string>();
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || data.readUInt32LE(pos) !== 0x02014b50)
      throw new BadRequestException('Archive XLSX invalide.');
    const method = data.readUInt16LE(pos + 10),
      bytes = data.readUInt32LE(pos + 20),
      size = data.readUInt32LE(pos + 24);
    const nameSize = data.readUInt16LE(pos + 28);
    const name = data.toString('utf8', pos + 46, pos + 46 + nameSize);
    const local = data.readUInt32LE(pos + 42);
    pos += 46 + nameSize + data.readUInt16LE(pos + 30) + data.readUInt16LE(pos + 32);
    if (
      pos > end ||
      names.has(name) ||
      /(^\/|\.\.|\\|macros?|vba|externalLink|embedded|activex)/i.test(name) ||
      (method !== 0 && method !== 8) ||
      local + 30 > data.length ||
      data.readUInt32LE(local) !== 0x04034b50
    ) {
      throw new BadRequestException('Entrée XLSX non prise en charge.');
    }
    names.add(name);
    if (size > budget) throw new PayloadTooLargeException('Contenu XLSX trop volumineux.');
    const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
    if (start + bytes > end) throw new BadRequestException('Archive XLSX invalide.');
    const encoded = data.subarray(start, start + bytes);
    const decoded =
      method === 0 ? encoded : inflateRawSync(encoded, { maxOutputLength: Math.max(1, size) });
    if (
      decoded.length !== size ||
      (name.endsWith('.rels') &&
        /TargetMode\s*=\s*["']External["']/i.test(decoded.toString('utf8')))
    ) {
      throw new BadRequestException(
        'Le classeur contient des liens externes ou une entrée invalide.',
      );
    }
    budget -= size;
  }
  if (pos !== end || !names.has('[Content_Types].xml'))
    throw new BadRequestException('Archive XLSX invalide.');
}

export function parseCsv(value: string) {
  const csv = value.replace(/^\uFEFF/, '');
  const lead = csv.split(/\r?\n/, 1)[0].replace(/"(?:[^"]|"")*"/g, '');
  const sep = lead.includes(';') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false;
  function flush() {
    if (row.length >= maxColumns || cell.length > 8000)
      throw new PayloadTooLargeException('Colonne trop volumineuse.');
    row.push(cell.trim());
    cell = '';
    closed = false;
  }
  function line() {
    flush();
    if (row.some(Boolean)) rows.push(row);
    if (rows.length > maxRows)
      throw new PayloadTooLargeException('5 000 lignes de données au maximum.');
    row = [];
  }
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) {
      if (c === '"' && csv[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        closed = true;
      } else cell += c;
    } else if (c === sep) flush();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && csv[i + 1] === '\n') i++;
      line();
    } else if (c === '"' && !cell && !closed) quoted = true;
    else if (closed || c === '"') throw new BadRequestException('Guillemets CSV invalides.');
    else cell += c;
  }
  if (quoted) throw new BadRequestException('Cellule CSV non terminée.');
  if (cell || row.length || closed) line();
  return rows;
}

export async function importFile(name: string, file: string) {
  const data = Buffer.from(file, 'base64');
  if (!data.length || data.length > maxFile)
    throw new PayloadTooLargeException('Fichier vide ou supérieur à 2 Mo.');
  if (/\.csv$/i.test(name)) {
    try {
      return parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(data));
    } catch (error) {
      if (error instanceof TypeError)
        throw new BadRequestException('Utilisez un CSV encodé en UTF-8.');
      throw error;
    }
  }
  if (!/\.xlsx$/i.test(name)) throw new BadRequestException('Utilisez un fichier XLSX ou CSV.');
  try {
    checkZip(data);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new BadRequestException('Le classeur ne contient aucune feuille.');
    if (sheet.rowCount > maxRows || sheet.columnCount > maxColumns)
      throw new PayloadTooLargeException('Le fichier dépasse 5 000 lignes ou 80 colonnes.');
    const rows: string[][] = [];
    sheet.eachRow((row) => {
      const cells = Array.from({ length: sheet.columnCount }, (_, index) => {
        const value = row.getCell(index + 1).value;
        if (value && typeof value === 'object') return '';
        const text = String(value ?? '').trim();
        if (text.length > 8000) throw new PayloadTooLargeException('Cellule trop volumineuse.');
        return text;
      });
      if (cells.some(Boolean)) rows.push(cells);
    });
    return rows;
  } catch (error) {
    if (error instanceof PayloadTooLargeException || error instanceof BadRequestException)
      throw error;
    throw new BadRequestException('Classeur XLSX invalide.');
  }
}
