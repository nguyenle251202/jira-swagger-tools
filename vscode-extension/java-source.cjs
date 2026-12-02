"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");

const ignored = new Set([".git", ".gradle", ".idea", ".settings", ".vscode", "node_modules", "target", "build", "out"]);
const modifiers = new Set(["public", "protected", "private", "abstract", "static", "final", "default", "synchronized", "native", "transient", "volatile", "strictfp"]);
const mappings = { GetMapping: "get", PostMapping: "post", PutMapping: "put", DeleteMapping: "delete", PatchMapping: "patch" };
const methods = ["get", "post", "put", "delete", "patch", "head", "options", "trace"];
const collections = new Set(["List", "Set", "Collection", "Iterable", "ArrayList", "HashSet", "Stream", "Flux", "Page", "Slice"]);
const wrappers = new Set(["ResponseEntity", "HttpEntity", "Optional", "Mono", "CompletableFuture", "CompletionStage", "DeferredResult", "Callable"]);
const typeKinds = new Set(["class", "interface", "record", "enum"]);
const scalarTypes = {
    String: "string", CharSequence: "string", char: "string", Character: "string", UUID: "string",
    LocalDate: "string", LocalDateTime: "string", Instant: "string", Date: "string", OffsetDateTime: "string",
    boolean: "boolean", Boolean: "boolean", byte: "integer", Byte: "integer", short: "integer", Short: "integer",
    int: "integer", Integer: "integer", long: "integer", Long: "integer", BigInteger: "integer",
    float: "number", Float: "number", double: "number", Double: "number", BigDecimal: "number",
    MultipartFile: "string", Object: "object", Map: "object", HashMap: "object",
};

function tokens(source) {
    return (source.match(/"""[\s\S]*?"""|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|[\p{L}\p{N}_$]+|\.\.\.|[^\s]/gu) || [])
        .filter(token => !token.startsWith("//") && !token.startsWith("/*"));
}

function endOf(parts, start) {
    const closing = { "(": ")", "[": "]", "{": "}", "<": ">" }[parts[start]];
    if (!closing) return start + 1;
    let depth = 1;
    for (let i = start + 1; i < parts.length; i++) {
        if (parts[i] === parts[start]) depth++;
        if (parts[i] === closing && --depth === 0) return i + 1;
    }
    throw new Error(`Cặp dấu ${parts[start]}${closing} chưa đóng`);
}

function split(parts) {
    const result = [];
    let start = 0;
    for (let i = 0; i < parts.length; i++) {
        if (["(", "[", "{", "<"].includes(parts[i])) i = endOf(parts, i) - 1;
        else if (parts[i] === ",") {
            result.push(parts.slice(start, i));
            start = i + 1;
        }
    }
    if (start < parts.length) result.push(parts.slice(start));
    return result;
}

function declaration(parts) {
    const annotations = new Map();
    const prefix = [];
    let i = 0;
    while (i < parts.length) {
        if (modifiers.has(parts[i])) { prefix.push(parts[i++]); continue; }
        if (parts[i] !== "@") break;
        let name = parts[++i];
        i++;
        while (parts[i] === ".") { name = parts[i + 1]; i += 2; }
        const values = new Map();
        if (parts[i] === "(") {
            const end = endOf(parts, i);
            for (const group of split(parts.slice(i + 1, end - 1))) {
                const named = group[1] === "=";
                values.set(named ? group[0] : "value", named ? group.slice(2) : group);
            }
            i = end;
        }
        annotations.set(name, values);
    }
    return { annotations, prefix, rest: parts.slice(i) };
}

function literals(parts = []) {
    return parts.filter(part => part.startsWith('"')).map(part => {
        try { return JSON.parse(part); } catch { return part.slice(1, -1); }
    });
}

function members(parts) {
    const headers = [];
    let start = 0;
    for (let i = 0; i < parts.length; i++) {
        const token = parts[i];
        if (token === "(" || token === "[") i = endOf(parts, i) - 1;
        else if (token === ";" || token === "{") {
            headers.push(parts.slice(start, i));
            if (token === "{") {
                i = endOf(parts, i) - 1;
                if (parts[i + 1] === ";") i++;
            }
            start = i + 1;
        }
    }
    return headers.filter(header => header.length);
}

function parseUnit(source) {
    const imports = new Map(), wildcards = [], staticImports = [];
    const types = [];
    let namespace = "";
    const parts = tokens(source);
    for (const header of members(parts)) {
        if (header[0] === "package") { namespace = header.slice(1).join(""); continue; }
        if (header[0] === "import" && header[1] === "static") staticImports.push(header.slice(2).join(""));
        if (header[0] === "import" && header[1] !== "static") {
            const qualified = header.slice(1).join("");
            if (qualified.endsWith(".*")) wildcards.push(qualified.slice(0, -2));
            else imports.set(qualified.split(".").at(-1), qualified);
        }
    }
    function collect(parts, owner = "") {
        let start = 0;
        for (let i = 0; i < parts.length; i++) {
            if (parts[i] === "(" || parts[i] === "[") { i = endOf(parts, i) - 1; continue; }
            if (parts[i] === ";") { start = i + 1; continue; }
            if (parts[i] !== "{") continue;
            const end = endOf(parts, i);
            const header = declaration(parts.slice(start, i));
            const [kind, name, ...tail] = header.rest;
            if (typeKinds.has(kind) && name) {
                const localName = owner ? `${owner}.${name}` : name;
                const qualified = namespace ? `${namespace}.${localName}` : localName;
                const body = parts.slice(i + 1, end - 1);
                const genericEnd = tail[0] === "<" ? endOf(tail, 0) : 0;
                const generics = genericEnd ? split(tail.slice(1, genericEnd - 1)).map(group => group[0]) : [];
                const record = kind === "record" && tail[genericEnd] === "(";
                const recordEnd = record ? endOf(tail, genericEnd) : genericEnd;
                const inherit = tail.slice(recordEnd);
                const stop = inherit.indexOf("implements");
                const parent = inherit[0] === "extends" ? inherit.slice(1, stop < 0 ? undefined : stop) : [];
                const fields = record ? split(tail.slice(genericEnd + 1, recordEnd - 1)) : [];
                types.push({ kind, name, qualified, namespace, imports, wildcards, staticImports, generics, parent, fields, body, headers: members(body), annotations: header.annotations });
                if (kind !== "enum") collect(body, localName);
            }
            i = end - 1;
            start = end;
        }
    }
    collect(parts);
    return types;
}

function variable(parts) {
    const { annotations, prefix, rest } = declaration(parts);
    const equals = rest.indexOf("=");
    const definition = equals < 0 ? rest : rest.slice(0, equals);
    return { annotations, prefix, type: definition.slice(0, -1), name: definition.at(-1) };
}

function required(annotations) {
    return ["NotNull", "NotBlank", "NotEmpty", "NonNull"].some(name => annotations.has(name))
        || annotations.get("JsonProperty")?.get("required")?.[0] === "true";
}

function schemaDetails(annotations) {
    const schema = annotations.get("Schema");
    const description = literals(schema?.get("description"))[0];
    const example = literals(schema?.get("example"))[0];
    const max = annotations.get("Size")?.get("max")?.[0];
    return {
        ...(description ? { description } : {}),
        ...(example !== undefined ? { example } : {}),
        ...(max && /^\d+$/.test(max) ? { maxLength: Number(max) } : {}),
    };
}

function joinRoute(prefix, suffix) {
    const combined = prefix && suffix ? prefix.replace(/\/$/, "") + "/" + suffix.replace(/^\//, "") : prefix || suffix;
    return combined.startsWith("/") ? combined : "/" + combined;
}

function convert(types, importedTypes, warnings, checkCanceled) {
    const byName = new Map([...importedTypes, ...types].map(type => [type.qualified, type]));
    const definitions = Object.create(null);
    const routes = Object.create(null);
    const tags = [];
    const reported = new Set();
    function warn(message) {
        if (!reported.has(message)) { reported.add(message); warnings.push(message); }
    }

    function findType(name, owner) {
        for (let scope = owner.qualified; scope && scope !== owner.namespace; scope = scope.split(".").slice(0, -1).join(".")) {
            const member = byName.get(`${scope}.${name}`);
            if (member) return member;
        }
        const [simple, ...nested] = name.split(".");
        const imported = owner.imports.get(simple);
        if (imported) return byName.get([imported, ...nested].join("."));
        const direct = byName.get(name) || byName.get(`${owner.namespace}.${name}`);
        if (direct) return direct;
        const wildcard = owner.wildcards.map(ns => byName.get(`${ns}.${name}`)).filter(Boolean);
        const matches = wildcard.length ? wildcard : types.filter(type => type.name === name);
        return matches.length === 1 ? matches[0] : null;
    }

    const constants = new Map();
    for (const type of types) {
        for (const header of type.headers) {
            const { rest, prefix } = declaration(header);
            if (rest[0] === "String" && rest[2] === "="
                && (type.kind === "interface" || (prefix.includes("static") && prefix.includes("final")))) {
                constants.set(`${type.qualified}.${rest[1]}`, { expression: rest.slice(3), owner: type });
            }
        }
    }

    function routeExpression(parts, owner, seen = new Set()) {
        const terms = [];
        let start = 0;
        for (let i = 0; i <= parts.length; i++) {
            if (i !== parts.length && parts[i] !== "+") continue;
            terms.push(parts.slice(start, i));
            start = i + 1;
        }
        let result = "";
        for (const term of terms) {
            if (term.length === 1 && term[0].startsWith('"')) {
                result += literals(term)[0];
                continue;
            }
            if (!term.length || term.some((token, i) => i % 2 ? token !== "." : !/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(token))) return undefined;
            const name = term.at(-1);
            const qualifier = term.slice(0, -2).join("");
            const type = qualifier ? findType(qualifier, owner) : owner;
            let key = type && `${type.qualified}.${name}`;
            if (!qualifier && !constants.has(key)) {
                const imported = owner.staticImports
                    .map(entry => entry.endsWith(".*") ? entry.slice(0, -1) + name : entry)
                    .filter(entry => entry.endsWith("." + name) && constants.has(entry));
                if (imported.length === 1) [key] = imported;
            }
            const constant = constants.get(key);
            if (!constant || seen.has(key)) return undefined;
            const value = routeExpression(constant.expression, constant.owner, new Set([...seen, key]));
            if (value === undefined) return undefined;
            result += value;
        }
        return result;
    }

    function pathsFor(args, owner) {
        const parts = args.get("path") || args.get("value");
        if (!parts || !parts.length) return [""];
        const expressions = parts[0] === "{" ? split(parts.slice(1, -1)) : [parts];
        return expressions.length ? expressions.map(expression => routeExpression(expression, owner)) : [""];
    }

    function schema(parts, owner, bindings = new Map()) {
        if (!parts.length) return {};
        const last = parts.at(-1);
        if (last === "]" || last === "...") {
            if (parts[0] === "byte" && parts.length === 3) return { type: "string", format: "byte" };
            return { type: "array", items: schema(parts.slice(0, last === "..." ? -1 : -2), owner, bindings) };
        }
        if (parts[0] === "?") return schema(parts.slice(2), owner, bindings);
        const generic = parts.indexOf("<");
        const name = parts.slice(0, generic < 0 ? undefined : generic).join("");
        const simple = name.split(".").at(-1);
        const args = generic < 0 ? [] : split(parts.slice(generic + 1, -1)).map(arg => schema(arg, owner, bindings));
        if (bindings.has(name)) return bindings.get(name);
        if (wrappers.has(simple)) return args[0] || {};
        if (collections.has(simple)) return { type: "array", items: args[0] || {} };
        if (simple === "void" || simple === "Void") return {};
        if (Object.hasOwn(scalarTypes, simple)) return { type: scalarTypes[simple] };

        const type = findType(name, owner);
        if (!type) {
            warn(`${owner.qualified}: không xác định được kiểu ${name}`);
            return { type: "object", description: `Kiểu Java chưa phân giải: ${name}` };
        }
        const key = args.length && type.generics.length ? `${type.qualified}[${JSON.stringify(args)}]` : type.qualified;
        const id = encodeURIComponent(key).replace(/~/g, "%7E");
        if (!Object.hasOwn(definitions, id)) {
            if (type.kind === "enum") {
                definitions[id] = { type: "string", enum: split(type.body.slice(0, type.body.indexOf(";") < 0 ? undefined : type.body.indexOf(";"))).map(group => group[0]).filter(Boolean) };
            } else {
                const props = Object.create(null);
                const must = [];
                definitions[id] = { type: "object", properties: props, required: must };
                const vars = new Map(type.generics.map((parameter, i) => [parameter, args[i] || {}]));
                const parent = schema(type.parent, type, vars);
                if (parent.$ref) definitions[id].allOf = [parent];
                const fields = type.kind === "record" ? type.fields : type.headers.filter(header => {
                    const { rest, prefix } = declaration(header);
                    const equals = rest.indexOf("=");
                    const left = equals < 0 ? rest : rest.slice(0, equals);
                    return left.length >= 2 && !typeKinds.has(left[0]) && !left.includes("(")
                        && !prefix.includes("static") && !prefix.includes("transient");
                });
                for (const field of fields) {
                    const parsed = variable(field);
                    if (!parsed.type.length || parsed.annotations.has("JsonIgnore")) continue;
                    const property = literals(parsed.annotations.get("JsonProperty")?.get("value"))[0] || parsed.name;
                    props[property] = { ...schema(parsed.type, type, vars), ...schemaDetails(parsed.annotations) };
                    if (required(parsed.annotations)) must.push(property);
                }
            }
        }
        return { $ref: `#/components/schemas/${id}` };
    }

    for (const controller of types) {
        checkCanceled();
        if (!controller.annotations.has("RestController") && !controller.annotations.has("Controller")) continue;
        const description = literals(controller.annotations.get("Tag")?.get("description"))[0]?.trim();
        tags.push({ name: controller.qualified, description: description || controller.name });
        const baseArgs = controller.annotations.get("RequestMapping") || new Map();
        const base = pathsFor(baseArgs, controller);
        for (const header of controller.headers) {
            const { annotations, rest } = declaration(header);
            const entry = [...annotations].find(([name]) => name === "RequestMapping" || Object.hasOwn(mappings, name));
            if (!entry) continue;
            const [mapping, args] = entry;
            const paren = rest.indexOf("(");
            if (paren < 2) continue;
            const methodName = rest[paren - 1];
            const parameters = split(rest.slice(paren + 1, endOf(rest, paren) - 1)).map(variable);
            const endpoints = pathsFor(args, controller);
            const verbs = mapping === "RequestMapping"
                ? (args.get("method") || baseArgs.get("method") || []).map(token => token.toLowerCase()).filter(token => methods.includes(token))
                : [mappings[mapping]];
            if (!verbs.length) {
                if (args.has("method") || baseArgs.has("method")) { warn(`${controller.qualified}.${methodName}: không xác định được HTTP method`); continue; }
                verbs.push(...methods);
            }
            if ([...base, ...endpoints].includes(undefined)) {
                warn(`${controller.qualified}.${methodName}: URL động hoặc hằng số chưa được phân giải`);
            }
            const operation = { tags: [controller.qualified], summary: methodName, operationId: methodName, parameters: [], responses: {} };
            const description = literals(annotations.get("Operation")?.get("summary"))[0];
            if (description) operation.summary = description;
            for (const parameter of parameters) {
                const ann = parameter.annotations;
                if (ann.has("RequestBody")) {
                    const contentType = literals(args.get("consumes") || baseArgs.get("consumes"))[0] || "application/json";
                    operation.requestBody = { required: ann.get("RequestBody").get("required")?.[0] !== "false", content: { [contentType]: { schema: schema(parameter.type, controller) } } };
                } else {
                    const locations = [["PathVariable", "path"], ["RequestParam", "query"], ["RequestHeader", "header"], ["CookieValue", "cookie"], ["RequestPart", "form"]];
                    const location = locations.find(([name]) => ann.has(name));
                    if (!location) {
                        if (ann.has("ModelAttribute") || /(?:SDI|Request|DTO)$/i.test(parameter.type.join(""))) warn(`${controller.qualified}.${methodName}: tham số ${parameter.name} chưa rõ cách bind`);
                        continue;
                    }
                    const [annotation, where] = location;
                    const options = ann.get(annotation);
                    const name = literals(options.get("name") || options.get("value"))[0] || parameter.name;
                    operation.parameters.push({
                        name, in: where,
                        required: where === "path" || (!options.has("defaultValue") && options.get("required")?.[0] !== "false" && parameter.type[0] !== "Optional"),
                        schema: schema(parameter.type, controller),
                    });
                }
            }
            const returns = rest.slice(rest[0] === "<" ? endOf(rest, 0) : 0, paren - 1);
            const response = schema(returns, controller);
            const contentType = literals(args.get("produces") || baseArgs.get("produces"))[0] || "application/json";
            // Chỉ biểu diễn cấu trúc kiểu trả về, không suy đoán status động của ResponseEntity.
            operation.responses.default = { description: "Kiểu trả về khai báo trong Controller", ...(Object.keys(response).length ? { content: { [contentType]: { schema: response } } } : {}) };
            for (const prefix of base) for (const endpoint of endpoints) for (const verb of verbs) {
                if (prefix === undefined || endpoint === undefined) continue;
                const route = joinRoute(prefix, endpoint);
                const target = routes[route] ||= {};
                if (target[verb]) { warn(`${verb.toUpperCase()} ${route}: trùng mapping, tài liệu giữ khai báo đầu tiên`); continue; }
                target[verb] = operation;
            }
        }
    }
    return { openapi: "3.0.3", paths: routes, tags, components: { schemas: definitions } };
}

async function loadSiblingImports(folder, types, checkCanceled) {
    const parent = path.dirname(folder);
    if (parent === folder) return [];
    const siblings = await fs.readdir(parent, { withFileTypes: true }).catch(error => {
        if (error.code === "EACCES" || error.code === "EPERM") return [];
        throw error;
    });
    const roots = [];
    for (const entry of siblings) {
        checkCanceled();
        if (!entry.isDirectory() || entry.name.startsWith(".") || ignored.has(entry.name) || entry.name === path.basename(folder)) continue;
        const javaRoot = path.join(parent, entry.name, "src", "main", "java");
        const stat = await fs.stat(javaRoot).catch(() => undefined);
        if (stat?.isDirectory()) roots.push(javaRoot);
    }
    if (!roots.length) return [];
    roots.sort();

    const names = new Set(types.map(type => type.qualified));
    const imports = new Set(types.flatMap(type => [...type.imports.values()]));
    const result = [];
    const parsedFiles = new Map();
    for (const qualified of imports) {
        checkCanceled();
        if (names.has(qualified)) continue;
        const parts = qualified.split(".");
        if (parts.length < 2 || parts.some(part => !/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(part))) continue;
        // Import lớp lồng trỏ tới file của lớp bao ngoài.
        while (parts.length > 1 && !names.has(qualified)) {
            for (const root of roots) {
                const file = path.join(root, ...parts) + ".java";
                if (!parsedFiles.has(file)) {
                    let source;
                    try { source = await fs.readFile(file, "utf8"); }
                    catch (error) {
                        if (!["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(error.code)) throw error;
                    }
                    let declarations = [];
                    try { if (source !== undefined) declarations = parseUnit(source); }
                    catch { /* Kiểu chưa đọc được sẽ được báo khi phân giải schema. */ }
                    parsedFiles.set(file, declarations);
                }
                const declarations = parsedFiles.get(file);
                if (!declarations.some(type => type.qualified === qualified)) continue;
                for (const type of declarations) {
                    if (names.has(type.qualified)) continue;
                    names.add(type.qualified);
                    result.push(type);
                    for (const imported of type.imports.values()) imports.add(imported);
                }
                break;
            }
            if (!/^[\p{Lu}$]/u.test(parts.at(-2))) break;
            parts.pop();
        }
    }
    return result;
}

async function scanProject(folder, checkCanceled = () => {}) {
    folder = path.resolve(folder);
    const types = [], warnings = [];
    let fileCount = 0;
    async function visit(directory) {
        checkCanceled();
        const entries = await fs.readdir(directory, { withFileTypes: true });
        entries.sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
            checkCanceled();
            const file = path.join(directory, entry.name);
            if (entry.isDirectory() && !ignored.has(entry.name)) await visit(file);
            if (!entry.isFile() || !entry.name.endsWith(".java")) continue;
            fileCount++;
            try { types.push(...parseUnit(await fs.readFile(file, "utf8"))); }
            catch (error) { warnings.push(`${path.relative(folder, file)}: ${error.message}`); }
        }
    }
    await visit(folder);
    const importedTypes = await loadSiblingImports(folder, types, checkCanceled);
    const spec = convert(types, importedTypes, warnings, checkCanceled);
    return { spec, warnings, fileCount };
}

module.exports = { scanProject };
