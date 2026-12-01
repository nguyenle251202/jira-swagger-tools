/*
 * techspec.js - bản port JavaScript của generate_techspec.py
 * Tách dữ liệu OpenAPI (JSON) -> tài liệu đặc tả API theo form temp_vih.docx.
 * Chạy được cả trong trình duyệt (popup extension) lẫn Node (để test).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TechSpec = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ------------------------------------------------------------------ cấu hình
  const HTTP_METHODS = ["get", "post", "put", "delete", "patch", "head", "options"];
  const FONT_NAME = "Times New Roman";
  const HEADER_FILL = "C6D9F1";
  const WIDTHS_HEADER_TABLE = [853, 2990, 5650];
  const WIDTHS_FIELD_TABLE = [567, 2347, 1400, 900, 600, 2490, 1194];
  const WIDTHS_ERROR_TABLE = [1400, 8098];
  const FIELD_HEADERS_INPUT = ["#", "Field Name", "Datatype", "Length", "R/O", "Description", "Note"];
  const FIELD_HEADERS_OUTPUT = ["#", "Field Name", "Data type", "Length", "R/O", "Description", "Note"];
  const HEADING_NUM_ID = 2;
  const HEADING_INDENT = { 0: 284, 1: 709, 2: 1134, 3: 1418 };

  const TYPE_MAP = {
    "string|": "String", "string|date": "Date", "string|date-time": "DateTime",
    "string|uuid": "String", "string|binary": "File",
    "integer|int32": "Integer", "integer|int64": "Long", "integer|": "Integer",
    "number|float": "Float", "number|double": "Double", "number|decimal": "Decimal",
    "number|": "Number", "boolean|": "Boolean", "object|": "Object", "array|": "Array",
  };

  const VN_STOPWORDS = new Set(
    ("api v1 v2 xem them truong ten mo ta nhanh cap nhat tao sua xoa tim kiem " +
      "va gan chon danh sach thong tin chi tiet du lieu moi nhat tim theo").split(/\s+/)
  );

  // ------------------------------------------------------------------ tiện ích
  const isDict = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
  const has = (o, k) => isDict(o) && Object.prototype.hasOwnProperty.call(o, k);
  const nonEmpty = (o) => isDict(o) && Object.keys(o).length > 0;
  const trim = (s) => String(s == null ? "" : s).trim();

  // str() kiểu Python để kết quả khớp với bản Python (True/False/None...)
  function pyRepr(v) {
    if (v === null || v === undefined) return "None";
    if (v === true) return "True";
    if (v === false) return "False";
    if (typeof v === "string") {
      const q = v.includes("'") && !v.includes('"') ? '"' : "'";
      return q + v.replace(/\\/g, "\\\\").replace(q === "'" ? /'/g : /"/g, "\\" + q) + q;
    }
    if (Array.isArray(v)) return "[" + v.map(pyRepr).join(", ") + "]";
    if (isDict(v)) return "{" + Object.keys(v).map((k) => pyRepr(k) + ": " + pyRepr(v[k])).join(", ") + "}";
    return String(v);
  }
  const pyStr = (v) => (typeof v === "string" ? v : pyRepr(v));

  const esc = (s) =>
    String(s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  // ------------------------------------------------------------------ OpenAPI
  class OpenApiDoc {
    constructor(spec) {
      this.spec = spec;
      this.schemas = (spec.components && spec.components.schemas) || {};
    }

    deref(node) {
      let seen = 0;
      while (isDict(node) && has(node, "$ref") && seen < 20) {
        const name = String(node.$ref).split("/").pop();
        node = this.schemas[name] || {};
        seen++;
      }
      return nonEmpty(node) ? node : {};
    }

    static schemaName(schema) {
      if (!isDict(schema) || !has(schema, "$ref")) return "";
      return String(schema.$ref).split("/").pop();
    }

    static typeName(schema) {
      if (!isDict(schema)) return "";
      if (has(schema, "$ref")) return String(schema.$ref).split("/").pop();
      const t = schema.type, fmt = schema.format;
      if (t === "array") return "Array";
      if (t === "object") return "Object";
      if (t === undefined || t === null) {
        if (has(schema, "properties")) return "Object";
        if ((schema.oneOf && schema.oneOf.length) || (schema.anyOf && schema.anyOf.length) ||
            (schema.allOf && schema.allOf.length)) return "Object";
        return "";
      }
      const k1 = t + "|" + (fmt || ""), k2 = t + "|";
      if (has(TYPE_MAP, k1)) return TYPE_MAP[k1];
      if (has(TYPE_MAP, k2)) return TYPE_MAP[k2];
      const s = pyStr(t);
      return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
    }

    lengthOf(schema) {
      const raw = isDict(schema) ? schema : {};
      if (has(raw, "maxLength")) return pyStr(raw.maxLength);
      if (has(raw, "maxItems")) return pyStr(raw.maxItems);
      return "N/A";
    }

    static exampleOf(schema) {
      if (!isDict(schema)) return "";
      if (has(schema, "example")) return pyStr(schema.example);
      if (has(schema, "default")) return pyStr(schema.default);
      if (schema.enum && schema.enum.length) return schema.enum.map(pyStr).join(", ");
      return "";
    }

    objectProps(schema) {
      schema = this.deref(schema);
      const props = new Map();
      for (const key of ["oneOf", "anyOf", "allOf"]) {
        for (const br of schema[key] || []) {
          for (const [n, s] of this.objectProps(br)) if (!props.has(n)) props.set(n, s);
        }
      }
      if (isDict(schema.properties)) {
        for (const n of Object.keys(schema.properties)) props.set(n, schema.properties[n]);
      }
      return props;
    }

    fields(schema, depth = 0, maxDepth = 2, required = null) {
      if (depth > maxDepth) return [];
      const out = [];
      for (const [name, raw] of this.objectProps(schema)) {
        const s = this.deref(raw);
        let children = [];
        if (s.type === "array") {
          const items = this.deref(s.items || {});
          if (items.type === "object" || has(items, "properties")) {
            children = this.fields(items, depth + 1, maxDepth, items.required);
          }
        } else if (s.type === "object" || has(s, "properties")) {
          children = this.fields(s, depth + 1, maxDepth, s.required);
        }
        out.push({
          name, raw, schema: s, children,
          required: !!(required && required.includes(name)),
        });
      }
      return out;
    }

    operations() {
      const out = [];
      const paths = this.spec.paths || {};
      for (const path of Object.keys(paths)) {
        const item = paths[path];
        if (!isDict(item)) continue;
        for (const method of Object.keys(item)) {
          const op = item[method];
          if (!HTTP_METHODS.includes(method.toLowerCase()) || !isDict(op)) continue;
          out.push({
            path, method: method.toUpperCase(), op,
            tag: (op.tags && op.tags.length ? op.tags : ["(Khác)"])[0],
            summary: trim(op.summary),
            description: trim(op.description),
            operationId: op.operationId || "",
          });
        }
      }
      return out;
    }

    isWrapper(schema) {
      const n = OpenApiDoc.schemaName(schema).toLowerCase();
      const hints = ["apiresponse", "apisuccreponse", "apisuccresponse", "baseresponse", "commonresponse"];
      if (hints.some((h) => n.includes(h))) return true;
      const props = this.objectProps(schema);
      return props.has("code") && props.has("message") && props.has("body");
    }

    responseCandidates(op) {
      const out = [];
      const responses = op.responses || {};
      for (const code of Object.keys(responses)) {
        const resp = isDict(responses[code]) ? responses[code] : {};
        const content = resp.content || {};
        for (const ctype of Object.keys(content)) {
          const cobj = content[ctype];
          const sch = isDict(cobj) ? cobj.schema || {} : {};
          if (nonEmpty(sch)) out.push([String(code), ctype, sch]);
        }
      }
      return out;
    }

    pickResponse(op) {
      const cands = this.responseCandidates(op);
      if (!cands.length) return null;
      let best = null, bestScore = -1;
      for (const [code, ctype, sch] of cands) {
        let score = this.fields(sch).length;
        if (this.isWrapper(sch)) score += 100;
        if (code.startsWith("2") && score === bestScore) { best = [code, ctype, sch]; break; }
        if (score > bestScore) { best = [code, ctype, sch]; bestScore = score; }
      }
      return best;
    }

    tagDescriptions() {
      const out = new Map();
      for (const t of this.spec.tags || []) {
        if (isDict(t) && t.name) out.set(t.name, trim(t.description));
      }
      return out;
    }

    grouped(tagOrder) {
      const groups = new Map();
      for (const item of this.operations()) {
        if (!groups.has(item.tag)) groups.set(item.tag, []);
        groups.get(item.tag).push(item);
      }
      const order = tagOrder && tagOrder.length
        ? [...tagOrder, ...[...groups.keys()].filter((t) => !tagOrder.includes(t))]
        : [...groups.keys()];
      const result = new Map();
      for (const t of order) if (groups.has(t)) result.set(t, groups.get(t));
      return result;
    }
  }

  // ------------------------------------------------------------------ tên chương
  function prettyTag(tag) {
    const parts = tag.split(/[-_\s]+/).filter(Boolean);
    return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ") || tag;
  }

  function guessTitleFromSummaries(api, tag) {
    const ops = api.grouped([tag]).get(tag) || [];
    const words = [];
    for (const o of ops) {
      const s = (o.summary || "").toLowerCase().replace(/[^a-zà-ỹ0-9]+/g, " ");
      for (const w of s.split(" ")) if (w && !VN_STOPWORDS.has(w)) words.push(w);
    }
    if (!words.length) return "";
    const bigrams = new Map();
    for (let i = 0; i + 1 < words.length; i++) {
      const k = words[i] + " " + words[i + 1];
      bigrams.set(k, (bigrams.get(k) || 0) + 1);
    }
    let best = "", bestN = 0;
    for (const [phrase, n] of [...bigrams.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) {
      if (n >= 3 && n > bestN) { best = phrase; bestN = n; }
    }
    return best ? "Quản lý " + best : "";
  }

  function chapterTitle(api, tag, overrides) {
    if (overrides && has(overrides, tag)) return overrides[tag];
    const desc = api.tagDescriptions().get(tag) || "";
    if (desc) return desc;
    return guessTitleFromSummaries(api, tag) || prettyTag(tag);
  }

  // ------------------------------------------------------------------ XML Word
  function runXml(text, o = {}) {
    const size = o.size || 12;
    let rpr =
      `<w:rFonts w:ascii="${FONT_NAME}" w:hAnsi="${FONT_NAME}" w:cs="${FONT_NAME}" w:eastAsia="${FONT_NAME}"/>` +
      (o.bold ? "<w:b/>" : '<w:b w:val="0"/>') +
      (o.italic ? "<w:i/>" : '<w:i w:val="0"/>') +
      `<w:sz w:val="${size * 2}"/>` +
      (o.underline ? '<w:u w:val="single"/>' : '<w:u w:val="none"/>');
    let content = "";
    for (const part of String(text).split(/(\r\n|\n|\r|\t)/)) {
      if (part === "\t") content += "<w:tab/>";
      else if (/^(\r\n|\n|\r)$/.test(part)) content += "<w:br/>";
      else if (part !== "") content += `<w:t xml:space="preserve">${esc(part)}</w:t>`;
    }
    return `<w:r><w:rPr>${rpr}</w:rPr>${content}</w:r>`;
  }

  // Thứ tự phần tử trong pPr tuân theo schema: keepNext, numPr, spacing, ind, jc, outlineLvl
  function paragraphXml(text, o = {}) {
    let ppr = "";
    if (o.keepNext) ppr += "<w:keepNext/>";
    if (o.numLevel !== undefined)
      ppr += `<w:numPr><w:ilvl w:val="${o.numLevel}"/><w:numId w:val="${HEADING_NUM_ID}"/></w:numPr>`;
    ppr += `<w:spacing w:before="${o.before === undefined ? 120 : o.before}" w:after="${o.after === undefined ? 120 : o.after}"/>`;
    if (o.indLeft !== undefined || o.firstLine !== undefined) {
      ppr += "<w:ind" + (o.indLeft !== undefined ? ` w:left="${o.indLeft}"` : "") +
        (o.firstLine !== undefined ? ` w:firstLine="${o.firstLine}"` : "") + "/>";
    }
    if (o.jc) ppr += `<w:jc w:val="${o.jc}"/>`;
    if (o.outline !== undefined) ppr += `<w:outlineLvl w:val="${o.outline}"/>`;
    return `<w:p><w:pPr>${ppr}</w:pPr>${text ? runXml(text, o) : ""}</w:p>`;
  }

  function headingXml(text, level, number) {
    if (level >= 2 && number) text = number + " " + text;
    return paragraphXml(text, {
      size: level === 0 ? 14 : 13,
      bold: level !== 3,
      underline: level === 2,
      italic: level === 3,
      before: level <= 1 ? 360 : 240,
      after: level <= 1 ? 240 : 120,
      indLeft: HEADING_INDENT[level],
      keepNext: true,
      outline: level,
      numLevel: level <= 1 ? level : undefined,
    });
  }

  const labelXml = (text) => paragraphXml(text, { size: 13, before: 120, after: 120, firstLine: 567 });

  const BORDERS = (sz, color) =>
    ["top", "left", "bottom", "right"]
      .map((e) => `<w:${e} w:val="single" w:sz="${sz}" w:space="0" w:color="${color}"/>`).join("");

  function cellXml(text, width, o = {}) {
    const span = o.span ? `<w:gridSpan w:val="${o.span}"/>` : "";
    const shd = o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : "";
    const jc = o.align || "left";
    return (
      `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${span}` +
      `<w:tcBorders>${BORDERS(6, "000000")}</w:tcBorders>${shd}<w:vAlign w:val="center"/></w:tcPr>` +
      `<w:p><w:pPr><w:jc w:val="${jc}"/></w:pPr>${text ? runXml(text, { size: o.size || 12, bold: o.bold }) : ""}</w:p></w:tc>`
    );
  }

  function tableXml(headers, rows, widths, groupRows) {
    widths = widths || WIDTHS_FIELD_TABLE;
    const total = widths.reduce((a, b) => a + b, 0);
    const tblBorders =
      "<w:tblBorders>" +
      ["top", "left", "bottom", "right", "insideH", "insideV"]
        .map((e) => `<w:${e} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join("") +
      "</w:tblBorders>";
    let x =
      `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:jc w:val="center"/>${tblBorders}` +
      `<w:tblLayout w:type="fixed"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>` +
      `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>`;
    x += "<w:tr><w:trPr><w:tblHeader/></w:trPr>" +
      headers.map((h, i) => cellXml(h, widths[i], { fill: HEADER_FILL, bold: true, align: "center" })).join("") +
      "</w:tr>";
    const groups = groupRows || new Set();
    rows.forEach((r, ri) => {
      x += "<w:tr>";
      if (groups.has(ri)) {
        x += cellXml(r[0], widths[0] + widths[1], { span: 2, align: "center" });
        x += cellXml("", widths.slice(2).reduce((a, b) => a + b, 0), { span: widths.length - 2 });
      } else {
        r.forEach((val, i) => {
          x += cellXml(val, widths[i], { align: i === 0 ? "center" : "left" });
        });
      }
      x += "</w:tr>";
    });
    return x + "</w:tbl>";
  }

  // ------------------------------------------------------------------ nội dung 1 API
  function rowsFromFields(api, fields, requiredNames, nested = false) {
    const rows = [];
    const groupRows = new Set();
    fields.forEach((node, idx) => {
      const i = idx + 1;
      const s = node.schema, raw = node.raw || s, name = node.name;
      const req = node.required || (requiredNames && requiredNames.includes(name)) ? "R" : "O";
      rows.push([String(i), name, OpenApiDoc.typeName(raw), api.lengthOf(raw), req,
        trim(s.description), OpenApiDoc.exampleOf(raw)]);
      if (node.children.length) {
        groupRows.add(rows.length);
        rows.push([name, "", "", "", "", "", ""]);
        function appendChildren(children, prefix) {
          children.forEach((child, jdx) => {
            const cs = child.schema, craw = child.raw || cs;
            const number = `${prefix}.${jdx + 1}`;
            rows.push([number, child.name, OpenApiDoc.typeName(craw), api.lengthOf(craw),
              child.required ? "R" : "O", trim(cs.description), OpenApiDoc.exampleOf(craw)]);
            if (nested && child.children.length) appendChildren(child.children, number);
          });
        }
        appendChildren(node.children, i);
      }
    });
    return { rows, groupRows };
  }

  function buildOperationTables(api, item, sourceMode = false) {
    const op = item.op;
    const parts = [];

    // 1) Header
    const headerRows = [["1", "URL", item.path], ["2", "Method", item.method]];
    let idx = 3;
    const body = op.requestBody || {};
    const content = body.content || {};
    const ctypes = Object.keys(content);
    headerRows.push([String(idx++), "Content-type", ctypes[0] || "-"]);
    if (!sourceMode) headerRows.push([String(idx++), "Authorization", "Thông tin token"]);
    for (const prm of op.parameters || []) {
      if (!isDict(prm)) continue;
      const sch = api.deref(prm.schema || {});
      const raw = prm.schema || {};
      const desc = trim(prm.description);
      let extra = `(${OpenApiDoc.typeName(raw) || OpenApiDoc.typeName(sch) || "-"}${prm.required ? ", bắt buộc" : ", tuỳ chọn"})`;
      if (prm.in === "query" || prm.in === "path") extra = `${prm.in} - ${extra}`;
      headerRows.push([String(idx++), prm.name || "", trim(`${desc} ${extra}`) || extra]);
    }
    parts.push({ kind: "header", rows: headerRows });

    // 2) Body
    let bodyRows = [], bodyGroups = new Set();
    let bodySchema = null;
    if (ctypes.length) {
      const cobj = content[ctypes[0]];
      bodySchema = isDict(cobj) ? cobj.schema || {} : {};
    }
    if (nonEmpty(bodySchema)) {
      const target = api.deref(bodySchema);
      const objectSchema = target.type === "array" ? api.deref(target.items || {}) : target;
      const fields = sourceMode ? api.fields(objectSchema, 0, 5, objectSchema.required)
        : target.type === "array" ? api.fields(target.items || {}) : api.fields(bodySchema);
      if (fields.length) {
        ({ rows: bodyRows, groupRows: bodyGroups } = rowsFromFields(api, fields, sourceMode ? objectSchema.required : target.required, sourceMode));
      } else if (sourceMode) {
        const rowName = target.type === "array" ? "[]" : "(toàn bộ body)";
        bodyRows = [["1", rowName, OpenApiDoc.typeName(target) || "-", api.lengthOf(target),
          body.required ? "R" : "O", trim(target.description), OpenApiDoc.exampleOf(target)]];
      } else {
        bodyRows = [["1", "(dữ liệu tự do)", OpenApiDoc.typeName(target) || "Object", "N/A",
          body.required ? "R" : "O",
          "Dữ liệu tự do (JSON object, không có danh sách trường cố định)", ""]];
      }
    }
    parts.push({ kind: "body", rows: bodyRows, groups: bodyGroups });

    // 3) Response
    let respRows = [], respGroups = new Set();
    const picked = api.pickResponse(op);
    const sch = picked ? picked[2] : null;
    if (sch === null) {
      respRows = [["1", "(không có nội dung)", "-", "N/A", "-", "API không trả về body", ""]];
    } else if (sourceMode) {
      const target = api.deref(sch);
      const objectSchema = target.type === "array" ? api.deref(target.items || {}) : target;
      const fields = api.fields(objectSchema, 0, 5, objectSchema.required);
      if (fields.length && target.type !== "array") {
        ({ rows: respRows, groupRows: respGroups } = rowsFromFields(api, fields, objectSchema.required, true));
      } else {
        respRows = [["1", target.type === "array" ? "[]" : "(toàn bộ response)",
          OpenApiDoc.typeName(target) || "-", api.lengthOf(target), "-", trim(target.description), OpenApiDoc.exampleOf(target)]];
        if (fields.length) {
          const nestedRows = rowsFromFields(api, fields, objectSchema.required, true);
          respGroups = new Set([...nestedRows.groupRows].map(index => index + 1));
          respRows.push(...nestedRows.rows.map(([number, ...rest], index) => [nestedRows.groupRows.has(index) ? number : `1.${number}`, ...rest]));
        }
      }
    } else {
      const target = api.deref(sch);
      const wrapper = api.isWrapper(sch);
      const props = wrapper ? api.objectProps(sch) : new Map();
      const meta = {
        code: ["String", "Mã lỗi", "API000"],
        message: ["String", "Nội dung mã lỗi", "SUCCESS"],
      };
      for (const key of ["code", "message"]) {
        if (props.has(key)) {
          const ps = api.deref(props.get(key));
          meta[key] = [OpenApiDoc.typeName(ps) || "String", trim(ps.description) || meta[key][1],
            OpenApiDoc.exampleOf(ps) || meta[key][2]];
        }
      }
      respRows.push(["1", "code", meta.code[0], "N/A", "R", meta.code[1], meta.code[2]]);
      respRows.push(["2", "message", meta.message[0], "N/A", "R", meta.message[1], meta.message[2]]);
      respRows.push(["3", "body", "Object", "N/A", "R", "Thông tin response trả về", ""]);

      let payload = null;
      if (wrapper) {
        for (const [, , s2] of api.responseCandidates(op)) {
          if (api.isWrapper(s2)) continue;
          if (api.fields(s2).length > api.fields(nonEmpty(payload) ? payload : {}).length) payload = s2;
        }
      } else if (target.type === "object" || has(target, "properties")) {
        payload = sch;
      }

      if (payload !== null) {
        const ptarget = api.deref(payload);
        let pfields = api.fields(payload);
        if (ptarget.type === "array") pfields = api.fields(ptarget.items || {});
        if (pfields.length) {
          respGroups.add(respRows.length);
          respRows.push(["body", "", "", "", "", "", ""]);
          pfields.forEach((child, j) => {
            const cs = child.schema, craw = child.raw || cs;
            respRows.push([`3.${j + 1}`, child.name, OpenApiDoc.typeName(craw), api.lengthOf(craw),
              child.required ? "R" : "O", trim(cs.description), OpenApiDoc.exampleOf(craw)]);
          });
        }
      }
    }
    parts.push({ kind: "response", rows: respRows, groups: respGroups, status: picked ? picked[0] : null });
    return parts;
  }

  // ------------------------------------------------------------------ thao tác trên document.xml (chuỗi)
  const textOf = (xml) => (xml.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) || [])
    .map((t) => t.replace(/<[^>]+>/g, "")).join("");
  const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, "&");

  function findTableByHeader(xml, headers) {
    const re = /<w:tbl>[\s\S]*?<\/w:tbl>/g;
    let m;
    while ((m = re.exec(xml))) {
      const firstRow = (m[0].match(/<w:tr[\s>][\s\S]*?<\/w:tr>/) || [""])[0];
      const cells = (firstRow.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map((c) => unesc(textOf(c)).trim());
      if (cells.length === headers.length && cells.every((c, i) => c === headers[i])) {
        return { start: m.index, end: m.index + m[0].length, xml: m[0] };
      }
    }
    return null;
  }

  function findBodyParagraphEnd(xml, text) {
    const re = /<w:p[\s>][\s\S]*?<\/w:p>/g;
    let m;
    while ((m = re.exec(xml))) {
      if (unesc(textOf(m[0])).trim() !== text) continue;
      const before = xml.slice(0, m.index);
      const depth = (before.match(/<w:tbl>/g) || []).length - (before.match(/<\/w:tbl>/g) || []).length;
      if (depth === 0) return m.index + m[0].length;
    }
    return -1;
  }

  function fillApiTable(tblXml, groups) {
    const grid = (tblXml.match(/<w:gridCol w:w="(\d+)"\/>/g) || []).map((g) => +g.match(/"(\d+)"/)[1]);
    const firstTr = tblXml.search(/<w:tr[\s>]/);
    const headEnd = tblXml.indexOf("</w:tr>", firstTr) + "</w:tr>".length;
    const head = tblXml.slice(0, headEnd);
    let rows = "";
    let n = 0;
    const cell = (text, w, center) =>
      `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr><w:p>` +
      (center ? '<w:pPr><w:jc w:val="center"/></w:pPr>' : "") + runXml(text, { size: 11 }) + "</w:p></w:tc>";
    for (const ops of groups.values()) {
      for (const item of ops) {
        n++;
        let desc = item.summary || "";
        if (item.description && item.description !== item.summary) {
          desc = desc ? `${desc} - ${item.description}` : item.description;
        }
        rows += "<w:tr>" + cell(String(n), grid[0] || 800, true) + cell(item.path, grid[1] || 3000, false) +
          cell(desc || "-", grid[2] || 5000, false) + "</w:tr>";
      }
    }
    return { xml: head + rows + "</w:tbl>", count: n };
  }


  // ------------------------------------------------------------------ bìa / bảng thay đổi / footer
  function replaceParagraphText(pXml, text) {
    const open = pXml.match(/^<w:p(?:\s[^>]*)?>/)[0];
    const ppr = (pXml.match(/<w:pPr>[\s\S]*?<\/w:pPr>/) || [""])[0];
    const r = pXml.match(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/);
    const rpr = r ? (r[0].match(/<w:rPr>[\s\S]*?<\/w:rPr>/) || [""])[0] : "";
    return open + ppr + `<w:r>${rpr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
  }

  // Thay text của đoạn đầu tiên (nằm ngoài bảng) thoả điều kiện, giữ định dạng run đầu.
  function editFirstParagraph(xml, pred, text) {
    const re = /<w:p[\s>][\s\S]*?<\/w:p>/g;
    let m;
    while ((m = re.exec(xml))) {
      if (!pred(unesc(textOf(m[0])))) continue;
      return xml.slice(0, m.index) + replaceParagraphText(m[0], text) + xml.slice(m.index + m[0].length);
    }
    return xml;
  }

  function editChangeLog(xml, date, author) {
    const t = findTableByHeader(xml, ["Ngày", "Phiên bản", "Người thực hiện", "Mô tả"]);
    if (!t) return xml;
    const rows = t.xml.match(/<w:tr[\s>][\s\S]*?<\/w:tr>/g);
    if (!rows || rows.length < 2) return xml;
    let i = 0;
    const newRow = rows[1].replace(/<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g, (tc) => {
      const idx = i++;
      const val = idx === 0 ? date : idx === 2 ? author : "";
      if (!val) return tc;
      return tc.replace(/<w:p[\s>][\s\S]*?<\/w:p>/, (p) => replaceParagraphText(p, val));
    });
    return xml.slice(0, t.start) + t.xml.replace(rows[1], () => newRow) + xml.slice(t.end);
  }

  const pad2 = (n) => String(n).padStart(2, "0");

  // ------------------------------------------------------------------ hàm chính
  /**
   * @param JSZip        constructor JSZip
   * @param templateData ArrayBuffer/Uint8Array của temp_vih.docx
   * @param spec         object OpenAPI đã parse
   * @param opts         { onlyTags, tagOrder, tagTitles, projectName, projectCode, author, exportDate }
   * @returns { data: Uint8Array, stats: {operations, groups, rows} }
   */
  async function buildDocx(JSZip, templateData, spec, opts = {}) {
    const api = new OpenApiDoc(spec);
    const overrides = opts.tagTitles || {};
    let tagOrder = opts.tagOrder && opts.tagOrder.length ? opts.tagOrder : null;
    if (!tagOrder && Object.keys(overrides).length) tagOrder = Object.keys(overrides);

    let groups = api.grouped(tagOrder);
    if (opts.onlyTags && opts.onlyTags.length) {
      const want = new Set(opts.onlyTags.map((t) => t.toLowerCase()));
      groups = new Map([...groups].filter(([t]) => want.has(t.toLowerCase())));
    }

    const zip = await JSZip.loadAsync(templateData, { createFolders: false });
    let xml = await zip.file("word/document.xml").async("string");

    // 0) Bìa: tên dự án, bảng ghi nhận thay đổi (ngày xuất + người thực hiện)
    const now = opts.exportDate instanceof Date ? opts.exportDate : new Date();
    const project = trim(opts.projectName), author = trim(opts.author);
    if (project) {
      // Tiêu đề bìa = đúng chuỗi người dùng nhập (không nối thêm, không đổi hoa/thường)
      xml = editFirstParagraph(xml, (t) => t.startsWith("TÀI LIỆU ĐẶC TẢ API HỆ THỐNG"), project);
    }
    const code = trim(opts.projectCode);
    if (code) {
      xml = editFirstParagraph(xml, (t) => t.startsWith("Mã hiệu dự án:"), "Mã hiệu dự án: " + code);
      xml = editFirstParagraph(xml, (t) => t.startsWith("Mã hiệu tài liệu:"), "Mã hiệu tài liệu: " + code + "_API");
    }
    xml = editChangeLog(xml, `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()}`, author);

    // 1) Bảng "Danh sách các API"
    const tbl = findTableByHeader(xml, ["#", "API", "Mô tả"]);
    if (!tbl) throw new Error("Không tìm thấy bảng 'Danh sách các API' trong file mẫu");
    const filled = fillApiTable(tbl.xml, groups);
    xml = xml.slice(0, tbl.start) + filled.xml + xml.slice(tbl.end);

    // 2) Xoá phần "Đặc tả chi tiết" cũ (mọi thứ sau heading, trừ sectPr cuối)
    const anchorEnd = findBodyParagraphEnd(xml, "Đặc tả chi tiết API VNPD cung cấp");
    if (anchorEnd < 0) throw new Error("Không tìm thấy mục 'Đặc tả chi tiết API VNPD cung cấp' trong file mẫu");
    const sectIdx = xml.lastIndexOf("<w:sectPr");
    if (sectIdx < anchorEnd) throw new Error("Cấu trúc file mẫu không hợp lệ (sectPr)");

    // 3) Sinh lại phần đặc tả chi tiết
    const out = [];
    let ch = 0;
    for (const [tag, ops] of groups) {
      ch++;
      out.push(headingXml(chapterTitle(api, tag, overrides), 1));
      let sub = 0;
      for (const item of ops) {
        sub++;
        out.push(headingXml(item.summary || item.operationId || item.path, 2, `${ch}.${sub}.`));
        const parts = buildOperationTables(api, item, opts.sourceMode);

        out.push(headingXml("Thuộc tính đầu vào", 3, `${ch}.${sub}.1.`));
        const hdr = parts.find((p) => p.kind === "header");
        if (hdr) {
          out.push(labelXml("Header"));
          out.push(tableXml(["#", "Nội dung", "Mô tả"], hdr.rows, WIDTHS_HEADER_TABLE));
        }
        const bd = parts.find((p) => p.kind === "body");
        if (bd && bd.rows.length) {
          out.push(labelXml("Body"));
          out.push(tableXml(FIELD_HEADERS_INPUT, bd.rows, WIDTHS_FIELD_TABLE, bd.groups));
        }
        out.push(headingXml("Thuộc tính trả về", 3, `${ch}.${sub}.2.`));
        const rp = parts.find((p) => p.kind === "response");
        if (rp) out.push(tableXml(FIELD_HEADERS_OUTPUT, rp.rows, WIDTHS_FIELD_TABLE, rp.groups));
      }
    }

    // 4) Bảng mã lỗi
    const seen = new Map();
    for (const ops of groups.values()) {
      for (const item of ops) {
        const responses = item.op.responses || {};
        for (const code of Object.keys(responses)) {
          const resp = responses[code];
          if (!isDict(resp)) continue;
          if (!seen.has(String(code))) seen.set(String(code), resp.description || "");
        }
      }
    }
    if (opts.sourceMode) {
      out.push(paragraphXml("Đặc tả được trích từ khai báo mã nguồn. Đối chiếu mã trạng thái và xử lý lỗi với ứng dụng khi chạy.", { size: 12 }));
    } else if (seen.size) {
      out.push(headingXml("Bảng mã lỗi", 0));
      out.push(tableXml(["Mã lỗi", "Ý nghĩa"], [...seen].map(([c, d]) => [c, d]), WIDTHS_ERROR_TABLE));
      out.push("<w:p/>"); // Word cần một đoạn trống sau bảng cuối
    } else {
      out.push(headingXml("Bảng mã lỗi", 0));
      out.push(paragraphXml("Tra cứu theo tài liệu đặc tả của từng API.", { size: 12 }));
    }

    xml = xml.slice(0, anchorEnd) + out.join("") + xml.slice(sectIdx);
    zip.file("word/document.xml", xml);

    // Footer "Hà Nội, MM/YYYY" -> tháng/năm xuất
    for (const name of Object.keys(zip.files)) {
      if (!/^word\/footer\d+\.xml$/.test(name)) continue;
      let f = await zip.file(name).async("string");
      const nf = editFirstParagraph(f, (t) => /^Hà Nội,\s*\d{1,2}\/\d{4}$/.test(t.trim()),
        `Hà Nội, ${pad2(now.getMonth() + 1)}/${now.getFullYear()}`);
      if (nf !== f) zip.file(name, nf);
    }

    // 5) Bảo Word tự cập nhật Mục lục khi mở
    const sf = zip.file("word/settings.xml");
    if (sf) {
      let st = await sf.async("string");
      if (!/<w:updateFields[\s/>]/.test(st)) {
        const anchors = ["<w:hdrShapeDefaults", "<w:footnotePr", "<w:endnotePr", "<w:compat", "</w:settings>"];
        const pos = anchors.map((a) => st.indexOf(a)).filter((p) => p >= 0).sort((a, b) => a - b)[0];
        st = st.slice(0, pos) + '<w:updateFields w:val="true"/>' + st.slice(pos);
        zip.file("word/settings.xml", st);
      }
    }

    const data = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
    let nOps = 0;
    for (const v of groups.values()) nOps += v.length;
    return { data, stats: { operations: nOps, groups: groups.size, rows: filled.count } };
  }

  /** Danh sách tag (để hiển thị trong popup). */
  function listTags(spec, tagTitles) {
    const api = new OpenApiDoc(spec);
    const order = tagTitles && Object.keys(tagTitles).length ? Object.keys(tagTitles) : null;
    return [...api.grouped(order)].map(([tag, ops]) => ({
      tag, count: ops.length, title: chapterTitle(api, tag, tagTitles || {}),
    }));
  }

  function isOpenApi(spec) {
    return isDict(spec) && isDict(spec.paths) && !!(spec.openapi || spec.swagger);
  }

  return { buildDocx, listTags, isOpenApi, OpenApiDoc, buildOperationTables };
});
