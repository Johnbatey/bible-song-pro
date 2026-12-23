/* A SQLite reader for the panel.
 *
 * OpenLP and EasyWorship keep scripture in SQLite, which is why the picker has
 * always listed *.sqlite and *.db. The panel has no Node APIs and no WASM
 * engine, so this reads the file format directly: the header, the table b-trees
 * and the record encoding. It is a reader, not a database — it walks a table's
 * pages in order and decodes each row, which is all an import needs.
 *
 * Browser-safe classic script and a CommonJS module, so
 * scripts/verify-bible-import.cjs reads the same bytes through the same code.
 *
 * Format reference: https://www.sqlite.org/fileformat2.html
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BSPBibleSqlite = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PAGE_TYPE_INTERIOR_INDEX = 0x02;
  const PAGE_TYPE_INTERIOR_TABLE = 0x05;
  const PAGE_TYPE_LEAF_INDEX = 0x0a;
  const PAGE_TYPE_LEAF_TABLE = 0x0d;

  function readUint16(view, at) {
    return (view.getUint8(at) << 8) | view.getUint8(at + 1);
  }

  function readUint32(view, at) {
    return ((view.getUint8(at) << 24) | (view.getUint8(at + 1) << 16)
      | (view.getUint8(at + 2) << 8) | view.getUint8(at + 3)) >>> 0;
  }

  /* A varint is seven bits per byte, high bit set while more follow, and at most
     nine bytes — the ninth contributing all eight bits. */
  function readVarint(view, at) {
    let value = 0;
    for (let i = 0; i < 9; i += 1) {
      const byte = view.getUint8(at + i);
      if (i === 8) return { value: value * 256 + byte, bytes: 9 };
      value = value * 128 + (byte & 0x7f);
      if ((byte & 0x80) === 0) return { value, bytes: i + 1 };
    }
    return { value, bytes: 9 };
  }

  function decodeText(bytes, encoding) {
    if (encoding === 2) return new TextDecoder('utf-16le').decode(bytes);
    if (encoding === 3) return new TextDecoder('utf-16be').decode(bytes);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function header(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const magic = new TextDecoder('latin1').decode(bytes.subarray(0, 16));
    if (magic !== 'SQLite format 3\u0000') {
      throw new Error('not a SQLite database');
    }
    const rawPageSize = readUint16(view, 16);
    const pageSize = rawPageSize === 1 ? 65536 : rawPageSize;
    if (!pageSize || pageSize < 512 || (pageSize & (pageSize - 1)) !== 0) {
      throw new Error(`unusable page size ${rawPageSize}`);
    }
    const reserved = view.getUint8(20);
    const encoding = readUint32(view, 56) || 1;
    return {
      view,
      pageSize,
      usableSize: pageSize - reserved,
      encoding,
      pageCount: Math.floor(bytes.byteLength / pageSize),
    };
  }

  /* A record is a header of serial types followed by the values they describe.
     The header's own length is a varint at its start. */
  function readRecord(bytes, encoding) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const headerSize = readVarint(view, 0);
    const headerEnd = headerSize.value;
    const types = [];
    let at = headerSize.bytes;
    while (at < headerEnd && at < bytes.length) {
      const type = readVarint(view, at);
      types.push(type.value);
      at += type.bytes;
    }

    const values = [];
    let body = headerEnd;
    types.forEach((type) => {
      if (type === 0) { values.push(null); return; }
      if (type >= 1 && type <= 6) {
        const size = [0, 1, 2, 3, 4, 6, 8][type];
        let value = 0;
        for (let i = 0; i < size; i += 1) value = value * 256 + view.getUint8(body + i);
        const limit = Math.pow(2, size * 8);
        if (value >= limit / 2) value -= limit;
        values.push(value);
        body += size;
        return;
      }
      if (type === 7) { values.push(view.getFloat64(body)); body += 8; return; }
      if (type === 8) { values.push(0); return; }
      if (type === 9) { values.push(1); return; }
      if (type >= 12) {
        const size = type % 2 === 0 ? (type - 12) / 2 : (type - 13) / 2;
        const slice = bytes.subarray(body, body + size);
        values.push(type % 2 === 0 ? slice.slice() : decodeText(slice, encoding));
        body += size;
        return;
      }
      values.push(null);
    });
    return values;
  }

  /* A payload larger than a page spills onto overflow pages, and how much stays
     local is a formula rather than a constant: the remainder has to divide into
     the overflow pages exactly. */
  function readPayload(ctx, start, size, maxLocal) {
    const { view, usableSize } = ctx;
    if (size <= maxLocal) {
      return view.buffer.slice(view.byteOffset + start, view.byteOffset + start + size);
    }
    const minLocal = Math.floor(((usableSize - 12) * 32) / 255) - 23;
    let local = minLocal + ((size - minLocal) % (usableSize - 4));
    if (local > maxLocal) local = minLocal;

    const out = new Uint8Array(size);
    out.set(new Uint8Array(view.buffer, view.byteOffset + start, local), 0);
    let written = local;
    let page = readUint32(view, start + local);
    let guard = 0;
    while (page && written < size && guard < 100000) {
      guard += 1;
      const pageStart = (page - 1) * ctx.pageSize;
      const take = Math.min(usableSize - 4, size - written);
      out.set(new Uint8Array(view.buffer, view.byteOffset + pageStart + 4, take), written);
      written += take;
      page = readUint32(view, pageStart);
    }
    return out.buffer;
  }

  function maxLocalFor(ctx, leafTable) {
    return leafTable ? ctx.usableSize - 35 : Math.floor(((ctx.usableSize - 12) * 64) / 255) - 23;
  }

  /* Walks one table b-tree, in page order, collecting every row. */
  function walkTable(ctx, pageNumber, out, seen) {
    if (!pageNumber || pageNumber > ctx.pageCount || seen.has(pageNumber)) return;
    seen.add(pageNumber);

    const { view, pageSize } = ctx;
    const pageStart = (pageNumber - 1) * pageSize;
    /* Page 1 carries the 100-byte file header before its b-tree page header, but
       cell offsets are still counted from the start of the page. */
    const headerAt = pageNumber === 1 ? 100 : pageStart;
    const type = view.getUint8(headerAt);
    const cells = readUint16(view, headerAt + 3);

    if (type === PAGE_TYPE_LEAF_TABLE || type === PAGE_TYPE_LEAF_INDEX) {
      const pointerBase = headerAt + (type === PAGE_TYPE_LEAF_TABLE ? 8 : 8);
      const maxLocal = maxLocalFor(ctx, type === PAGE_TYPE_LEAF_TABLE);
      for (let i = 0; i < cells; i += 1) {
        const cellAt = pageStart + readUint16(view, pointerBase + i * 2);
        const payloadLength = readVarint(view, cellAt);
        let at = cellAt + payloadLength.bytes;
        let rowid = null;
        if (type === PAGE_TYPE_LEAF_TABLE) {
          const rowidValue = readVarint(view, at);
          rowid = rowidValue.value;
          at += rowidValue.bytes;
        }
        const payload = readPayload(ctx, at, payloadLength.value, maxLocal);
        out.push({ rowid, payload: new Uint8Array(payload) });
      }
      return;
    }

    if (type === PAGE_TYPE_INTERIOR_TABLE || type === PAGE_TYPE_INTERIOR_INDEX) {
      const pointerBase = headerAt + 12;
      const children = [];
      for (let i = 0; i < cells; i += 1) {
        const cellAt = pageStart + readUint16(view, pointerBase + i * 2);
        children.push(readUint32(view, cellAt));
      }
      children.push(readUint32(view, headerAt + 8));
      children.forEach((child) => walkTable(ctx, child, out, seen));
    }
  }

  /* Column names live only in the CREATE TABLE text, so they are read from it:
     the first token of each top-level comma-separated part, skipping the table
     constraints that are not columns. The same pass finds the INTEGER PRIMARY
     KEY column, because SQLite stores that one as NULL in the record and keeps
     its value in the rowid — which is why an OpenLP book table read without this
     came back with every book_number empty. */
  function tableShapeFromSql(sql) {
    const text = String(sql || '');
    const open = text.indexOf('(');
    const close = text.lastIndexOf(')');
    if (open < 0 || close <= open) return { columns: [], integerPrimaryKey: null };
    const body = text.slice(open + 1, close);

    const parts = [];
    let depth = 0;
    let current = '';
    let quoted = null;
    for (let i = 0; i < body.length; i += 1) {
      const ch = body[i];
      if (quoted) {
        current += ch;
        if (ch === quoted) quoted = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') { quoted = ch; current += ch; continue; }
      if (ch === '[') { quoted = ']'; current += ch; continue; }
      if (ch === '(') depth += 1;
      if (ch === ')') depth -= 1;
      if (ch === ',' && depth === 0) { parts.push(current); current = ''; continue; }
      current += ch;
    }
    if (current.trim()) parts.push(current);

    const reserved = new Set(['constraint', 'primary', 'unique', 'check', 'foreign']);
    const columns = [];
    const declaredTypes = new Map();
    let integerPrimaryKey = null;
    let tablePrimaryKey = null;

    parts.forEach((part) => {
      const trimmed = part.trim();
      if (!trimmed) return;
      const first = trimmed.match(/^("([^"]*)"|'([^']*)'|`([^`]*)`|\[([^\]]*)\]|(\S+))/);
      if (!first) return;
      const name = first[2] !== undefined ? first[2]
        : first[3] !== undefined ? first[3]
          : first[4] !== undefined ? first[4]
            : first[5] !== undefined ? first[5]
              : first[6];
      if (!name) return;
      const lower = name.toLowerCase();
      if (lower === 'primary') {
        const inside = trimmed.match(/\(([^)]*)\)/);
        if (inside) {
          const named = inside[1].split(',').map((entry) => entry.trim().replace(/^["'`[]|["'`\]]$/g, ''));
          if (named.length === 1) tablePrimaryKey = named[0];
        }
        return;
      }
      if (reserved.has(lower)) return;
      columns.push(name);
      const rest = trimmed.slice(first[0].length);
      const type = rest.trim().split(/\s+/)[0] || '';
      declaredTypes.set(name, type.toUpperCase());
      if (/^\s+INTEGER\s+PRIMARY\s+KEY\b/i.test(rest)) integerPrimaryKey = name;
    });

    if (!integerPrimaryKey && tablePrimaryKey && declaredTypes.get(tablePrimaryKey) === 'INTEGER') {
      integerPrimaryKey = tablePrimaryKey;
    }
    return { columns, integerPrimaryKey };
  }

  function columnNamesFromSql(sql) {
    return tableShapeFromSql(sql).columns;
  }

  function tableRows(ctx, rootPage, columns, integerPrimaryKey) {
    const cells = [];
    walkTable(ctx, rootPage, cells, new Set());
    return cells.map((cell) => {
      const values = readRecord(cell.payload, ctx.encoding);
      const row = {};
      columns.forEach((column, index) => { row[column] = values[index]; });
      if (cell.rowid != null) row.rowid = cell.rowid;
      /* An INTEGER PRIMARY KEY column is the rowid under another name, and the
         record holds NULL where it would be. */
      if (integerPrimaryKey && row[integerPrimaryKey] == null && cell.rowid != null) {
        row[integerPrimaryKey] = cell.rowid;
      }
      return row;
    });
  }

  /* Every table in the file, with its columns and rows. `sqlite_master` is the
     catalogue: one row per table, naming the page its b-tree starts on. */
  function readSqliteTables(bytes) {
    const ctx = header(bytes);
    const master = tableRows(ctx, 1, ['type', 'name', 'tbl_name', 'rootpage', 'sql'], null);
    const tables = [];
    master.forEach((entry) => {
      if (String(entry.type) !== 'table') return;
      const name = String(entry.name || '');
      if (!name || name.toLowerCase().startsWith('sqlite_')) return;
      const rootPage = Number(entry.rootpage);
      if (!Number.isFinite(rootPage) || rootPage < 1) return;
      const shape = tableShapeFromSql(entry.sql);
      let rows = [];
      try {
        rows = tableRows(ctx, rootPage, shape.columns, shape.integerPrimaryKey);
      } catch (_) {
        rows = [];
      }
      tables.push({ name, columns: shape.columns, rows });
    });
    return tables;
  }

  return { readSqliteTables, columnNamesFromSql, tableShapeFromSql };
});
