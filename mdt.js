globalThis.MDT = globalThis.MDT || {};
//! ----- 1. 常量区 TokenType / InlineTokenType / 默认配置 -----
const TokenType = Object.freeze({
    HEADING: 'heading',
    PARAGRAPH: 'paragraph',
    THEMATIC_BREAK: 'thematicBreak',
    CODE_FENCE: 'codeFence',
    INDENTED_CODE: 'indentedCode',
    BLOCKQUOTE_START: 'blockquoteStart',
    BLOCKQUOTE_END: 'blockquoteEnd',
    LIST_START: 'listStart',
    LIST_ITEM_START: 'listItemStart',
    LIST_ITEM_END: 'listItemEnd',
    LIST_END: 'listEnd',
    TABLE: 'table',
    DEFINITION: 'definition',
    EOF: 'eof',
    CONTAINER_START: 'containerStart',
    CONTAINER_END: 'containerEnd',
});

const InlineTokenType = Object.freeze({
    TEXT: 'text',
    CODE: 'code',
    SOFTBREAK: 'softbreak',
    HARDBREAK: 'hardbreak',
    DELIM: 'delim',
    LBRACKET: 'lbracket',
    RBRACKET: 'rbracket',
    AUTOLINK: 'autolink',
});

const TAB_STOP = 4;
const MAX_NESTING = 100;

//! 自定义容器注册表
const CONTAINERS = Object.create(null);

function registerContainer(name, options) {
    const containerName = String(name == null ? '' : name);

    if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(containerName)) {
        throw new Error('容器名称必须以字母开头, 仅含字母、数字、连字符: ' + JSON.stringify(name));
    }

    const opts = options || {};
    const tag = opts.tag === 'details' ? 'details' : 'div';
    const contentMode = opts.contentMode === 'raw' ? 'raw' : 'markdown';
    const baseClass = opts.baseClass === undefined ? 'mdt-admonition' : String(opts.baseClass);
    const className = opts.className === undefined
        ? 'mdt-admonition-' + containerName.toLowerCase()
        : String(opts.className);
    const titleClass = opts.titleClass === undefined
        ? 'mdt-admonition-title'
        : String(opts.titleClass);
    const titleTag = opts.titleTag === undefined
        ? (tag === 'details' ? 'summary' : 'div')
        : String(opts.titleTag);

    if (!/^mdt-[a-z0-9-]+$/.test(baseClass) ||
        !/^mdt-[a-z0-9-]+$/.test(className) ||
        !/^mdt-[a-z0-9-]+$/.test(titleClass)) {
        throw new Error('容器 class 必须以 mdt- 开头, 仅含小写字母、数字、连字符');
    }

    if (titleTag !== 'div' && titleTag !== 'summary') {
        throw new Error('titleTag 只支持 div 或 summary');
    }

    CONTAINERS[containerName] = {
        name: containerName,
        title: opts.title === undefined ? '' : String(opts.title),
        tag: tag,
        titleTag: titleTag,
        baseClass: baseClass,
        className: className,
        titleClass: titleClass,
        collapsible: tag === 'details',
        open: opts.open === true,
        contentMode: contentMode,
        render: typeof opts.render === 'function' ? opts.render : null,
    };

    return CONTAINERS[containerName];
}

function getContainer(name) {
    return CONTAINERS[name] || null;
}

function getContainers() {
    return Object.assign({}, CONTAINERS);
}

//! ----- 2. Util 静态工具类 -----
const ASCII_PUNCT = /[\u0021-\u002F\u003A-\u0040\u005B-\u0060\u007B-\u007E]/;
const UNICODE_PUNCT = /\p{P}/u;

const NAMED_ENTITIES = Object.assign(Object.create(null), {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: '\u00A0',
});

class Util {
    static isPunct(ch) {
        if (ch === undefined || ch === '') return false;
        return ASCII_PUNCT.test(ch) || UNICODE_PUNCT.test(ch);
    }

    static normalize(source) {
        return String(source == null ? '' : source)
            .replace(/^\uFEFF/, '')
            .replace(/\r\n?/g, '\n');
    }

    static parseEntity(source, i) {
        const semi = source.indexOf(';', i + 1);
        if (semi === -1 || semi - i > 33) return null;

        const body = source.slice(i + 1, semi);

        if (body.charAt(0) === '#') {
            let code;

            if (body.charAt(1) === 'x' || body.charAt(1) === 'X') {
                if (!/^#[xX][0-9A-Fa-f]{1,6}$/.test(body)) return null;
                code = parseInt(body.slice(2), 16);
            } else {
                if (!/^#[0-9]{1,7}$/.test(body)) return null;
                code = parseInt(body.slice(1), 10);
            }

            if (!isFinite(code) || code === 0 || code > 0x10FFFF || (code >= 0xD800 && code <= 0xDFFF)) {
                return { value: '\uFFFD', end: semi + 1 };
            }

            return { value: String.fromCodePoint(code), end: semi + 1 };
        }

        const named = NAMED_ENTITIES[body];
        if (named === undefined) return null;

        return { value: named, end: semi + 1 };
    }

    static decodeEntities(text) {
        let out = '';
        let i = 0;

        while (i < text.length) {
            if (text[i] === '&') {
                const entity = Util.parseEntity(text, i);
                if (entity !== null) {
                    out += entity.value;
                    i = entity.end;
                    continue;
                }
            }
            out += text[i];
            i += 1;
        }

        return out;
    }

    static skipLinkSpace(source, i) {
        let sawNewLine = false;

        while (i < source.length) {
            const ch = source[i];
            if (ch === ' ' || ch === '\t') { i += 1; continue; }
            if (ch === '\n') {
                if (sawNewLine) break;
                sawNewLine = true;
                i += 1;
                continue;
            }
            break;
        }

        return i;
    }

    static scanDestination(source, i) {
        if (source[i] === '<') {
            let k = i + 1;
            let value = '';

            while (k < source.length) {
                const ch = source[k];
                if (ch === '\\' && Util.isPunct(source[k + 1])) {
                    value += source[k + 1];
                    k += 2;
                    continue;
                }
                if (ch === '>') return { value: Util.decodeEntities(value), end: k + 1 };
                if (ch === '\n' || ch === '<') return null;
                value += ch;
                k += 1;
            }

            return null;
        }

        let k = i;
        let depth = 0;
        let value = '';

        while (k < source.length) {
            const ch = source[k];
            if (ch === '\\' && Util.isPunct(source[k + 1])) {
                value += source[k + 1];
                k += 2;
                continue;
            }
            if (ch === '(') {
                depth += 1;
            } else if (ch === ')') {
                if (depth === 0) break;
                depth -= 1;
            } else if (/\s/.test(ch)) {
                break;
            }
            value += ch;
            k += 1;
        }

        if (depth !== 0) return null;
        return { value: Util.decodeEntities(value), end: k };
    }

    static scanTitle(source, i) {
        const closer = source[i] === '(' ? ')' : source[i];
        let k = i + 1;
        let value = '';

        while (k < source.length) {
            const ch = source[k];
            if (ch === '\\' && Util.isPunct(source[k + 1])) {
                value += source[k + 1];
                k += 2;
                continue;
            }
            if (ch === closer) {
                if (/\n[ \t]*\n/.test(value)) return null;
                return { value: Util.decodeEntities(value), end: k + 1 };
            }
            value += ch;
            k += 1;
        }

        return null;
    }

    static parseLinkTail(source, start) {
        if (source[start] !== '(') return null;

        let i = Util.skipLinkSpace(source, start + 1);

        const dest = Util.scanDestination(source, i);
        if (dest === null) return null;
        i = dest.end;

        const afterDest = i;
        i = Util.skipLinkSpace(source, i);

        let title = '';

        if (i > afterDest && (source[i] === '"' || source[i] === "'" || source[i] === '(')) {
            const t = Util.scanTitle(source, i);
            if (t === null) return null;
            title = t.value;
            i = Util.skipLinkSpace(source, t.end);
        }

        if (source[i] !== ')') return null;
        return { dest: dest.value, title: title, end: i + 1 };
    }

    static normalizeLabel(text) {
        return String(text).trim().replace(/\s+/g, ' ').toLowerCase();
    }

    static registerEntity(name, value) {
        const entityName = String(name == null ? '' : name);

        if (!/^[A-Za-z][A-Za-z0-9]{1,31}$/.test(entityName)) {
            throw new Error('实体名必须是字母开头的 2~32 位字母数字: ' + JSON.stringify(name));
        }

        const text = String(value == null ? '' : value);
        if (text === '') throw new Error('实体值不能为空');

        NAMED_ENTITIES[entityName] = text;
        return Util;
    }

    static registerEntities(map) {
        const source = map || {};

        for (const key of Object.keys(source)) {
            Util.registerEntity(key, source[key]);
        }

        return Util;
    }

    static getEntities() {
        return Object.assign({}, NAMED_ENTITIES);
    }
}

//! ----- 3. InlineLexer 行内词法 -----
const EMAIL_LOCAL_CHARS = /[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]/;

class InlineLexer {
    constructor(text) {
        this.source = Util.normalize(text);
        this.atoms = [];
        this.i = 0;
        this.buf = '';
    }

    static scan(text) {
        return new InlineLexer(text).scan();
    }

    scan() {
        this.atoms = [];
        this.i = 0;
        this.buf = '';

        while (this.i < this.source.length) {
            const ch = this.source[this.i];

            if (ch === '\\') { this._scanEscape(); continue; }
            if (ch === '`') { this._scanCode(); continue; }
            if (ch === '\n') { this._scanNewLine(); continue; }
            if (ch === '*' || ch === '_') { this._scanDelim(); continue; }
            if (ch === '~') { this._scanTilde(); continue; }
            if (ch === '!' && this.source[this.i + 1] === '[') { this._scanImageStart(); continue; }
            if (ch === '[') { this._scanLinkStart(); continue; }
            if (ch === ']') { this._scanCloseBracket(); continue; }
            if (ch === '<' && this._scanAngleAutolink()) continue;
            if (this._scanBareUrl()) continue;
            if (ch === '@' && this._scanBareEmail()) continue;
            if (ch === '&' && this._scanEntity()) continue;

            this.buf += ch;
            this.i += 1;
        }

        if (this.buf !== '') {
            this.buf = this.buf.replace(/ +$/, '');
            this._flush();
        }

        return this.atoms;
    }

    //# 文本缓冲
    _flush() {
        if (this.buf !== '') {
            this.atoms.push({ type: InlineTokenType.TEXT, value: this.buf });
            this.buf = '';
        }
    }

    //# 转义
    _scanEscape() {
        const next = this.source[this.i + 1];

        if (next === '\n') {
            this.buf = this.buf.replace(/ +$/, '');
            this._flush;
            this.atoms.push({ type: InlineTokenType.HARDBREAK });
            this.i += 2;
            return;
        }

        if (next !== undefined && Util.isPunct(next)) {
            this.buf += next;
            this.i += 2;
            return;
        }

        this.buf += '\\';
        this.i += 1;
    }

    //# 代码 span
    _scanCode() {
        const run = this._countRun(this.i, '`');
        const close = this._findCodeClose(this.i + run, run);

        if (close === -1) {
            this.buf += '`'.repeat(run);
            this.i += run;
            return;
        }

        this._flush();
        this.atoms.push({
            type: InlineTokenType.CODE,
            value: this._normalizeCodeContent(this.source.slice(this.i + run, close)),
        });
        this.i = close + run;
    }

    _countRun(start, ch) {
        let k = start;
        while (this.source[k] === ch) k += 1;
        return k - start;
    }

    _findCodeClose(from, reunLen) {
        let k = from;

        while (k < this.source.length) {
            if (this.source[k] === '`') {
                const run = this._countRun(k, '`');
                if (run === reunLen) return k;
                k += run;
            } else {
                k += 1;
            }
        }

        return -1;
    }

    _normalizeCodeContent(content) {
        let s = content.replace(/\n/g, ' ');
        if (s.length > 1 && s[0] === ' ' && s[s.length - 1] === ' ' && /\S/.test(s)) {
            s = s.slice(1, -1);
        }
        return s;
    }

    //# 换行
    _scanNewLine() {
        let spaces = 0;
        while (spaces < this.buf.length && this.buf[this.buf.length - 1 - spaces] === ' ') spaces += 1;
        if (spaces > 0) this.buf = this.buf.slice(0, this.buf.length - spaces);

        this._flush();
        this.atoms.push({
            type: spaces >= 2 ? InlineTokenType.HARDBREAK : InlineTokenType.SOFTBREAK,
        });
        this.i += 1;
    }

    //# 强调 / 删除线界定符
    _scanDelim() {
        const ch = this.source[this.i];
        const run = this._countRun(this.i, ch);
        const prev = this.i > 0 ? this.source[this.i - 1] : undefined;
        const next = this.source[this.i + run];
        const flags = this._flanking(ch, prev, next);

        this._flush();
        this.atoms.push({
            type: InlineTokenType.DELIM,
            char: ch,
            count: run,
            origCount: run,
            canOpen: flags.canOpen,
            canClose: flags.canClose,
            pos: this.i,
        });
        this.i += run;
    }

    _scanTilde() {
        const run = this._countRun(this.i, '~');

        if (run < 2) {
            this.buf += '~';
            this.i += 1;
            return;
        }

        const prev = this.i > 0 ? this.source[this.i - 1] : undefined;
        const next = this.source[this.i + run];
        const flags = this._flanking('~', prev, next);

        this._flush();
        this.atoms.push({
            type: InlineTokenType.DELIM,
            char: '~',
            count: run,
            origCount: run,
            canOpen: flags.canOpen,
            canClose: flags.canClose,
            pos: this.i,
        });
        this.i += run;
    }

    _flanking(char, prev, next) {
        const left = !this._isSpace(next) &&
            (!Util.isPunct(next) || this._isSpace(prev) || Util.isPunct(prev));
        const right = !this._isSpace(prev) &&
            (!Util.isPunct(prev) || this._isSpace(next) || Util.isPunct(next));

        if (char === '*' || char === '~') {
            return { canOpen: left, canClose: right };
        }

        return {
            canOpen: left && (!right || Util.isPunct(prev)),
            canClose: right && (!left || Util.isPunct(next)),
        };
    }

    _isSpace(ch) {
        if (ch === undefined || ch === '') return true;
        return /\s/u.test(ch);
    }

    //# 括号
    _scanImageStart() {
        this._flush();
        this.atoms.push({ type: InlineTokenType.LBRACKET, image: true, pos: this.i + 1 });
        this.i += 2;
    }

    _scanLinkStart() {
        this._flush();
        this.atoms.push({ type: InlineTokenType.LBRACKET, image: false, pos: this.i });
        this.i += 1;
    }

    _scanCloseBracket() {
        this._flush();

        const tail = Util.parseLinkTail(this.source, this.i + 1);
        const ref = tail === null ? this._parseReferenceLabel(this.i + 1) : null;

        this.atoms.push({
            type: InlineTokenType.RBRACKET,
            pos: this.i,
            tail: tail,
            tailRaw: tail === null ? '' : this.source.slice(this.i + 1, tail.end),
            refLabel: ref === null ? null : ref.label,
            refRaw: ref === null ? '' : this.source.slice(this.i + 1, ref.end),
        });

        if (tail !== null) this.i = tail.end;
        else if (ref !== null) this.i = ref.end;
        else this.i += 1;
    }

    _parseReferenceLabel(start) {
        if (this.source[start] !== '[') return null;

        let k = start + 1;
        let label = '';

        while (k < this.source.length) {
            const ch = this.source[k];

            if (ch === '\\' && Util.isPunct(this.source[k + 1])) {
                label += this.source[k + 1];
                k += 2;
                continue;
            }
            if (ch === ']') return { label: label, end: k + 1 };
            if (ch === '[') return null;
            if (k - start > 1000) return null;

            label += ch;
            k += 1;
        }

        return null;
    }

    //# 自动链接
    _scanAngleAutolink() {
        const auto = this._parseAngleAutolink(this.i);
        if (auto === null) return null;

        this._flush();
        this.atoms.push({
            type: InlineTokenType.AUTOLINK,
            dest: auto.dest,
            text: auto.text,
        });
        this.i = auto.end;
        return true;
    }

    _parseAngleAutolink(i) {
        const close = this.source.indexOf('>', i + 1);
        if (close === -1) return null;

        const inner = this.source.slice(i + 1, close);
        if (inner === '' || /[\s<]/.test(inner)) return null;

        if (/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/.test(inner)) {
            return { dest: 'mailto:' + inner, text: inner, end: close + 1 };
        }

        if (/^[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*$/.test(inner)) {
            return { dest: inner, text: inner, end: close + 1 };
        }

        return null;
    }

    _scanBareUrl() {
        const ch = this.source[this.i];
        if (ch !== 'h' && ch !== 'H' && ch !== 'w' && ch !== 'W') return false;
        if (!this._isUrlBoundary(this.i)) return false;

        const bare = this._parseBareUrl(this.i);
        if (bare === null) return false;

        this._flush();
        this.atoms.push({
            type: InlineTokenType.AUTOLINK,
            dest: bare.dest,
            text: bare.text,
        });
        this.i = bare.end;
        return true;
    }

    _parseBareUrl(i) {
        const rest = this.source.slice(i);
        let url;
        let m;

        if ((m = /^https?:\/\/[^\s<>]+/i.exec(rest)) !== null) {
            url = m[0];
        } else if ((m = /^www\.[^\s<>]+/i.exec(rest)) !== null) {
            url = m[0];
        } else {
            return null;
        }

        url = this._trimUrlTail(url);

        const isWww = /^www\./i.test(url);
        if (!isWww && !/^https?:\/\/./i.test(url)) return null;
        if (isWww && !/^www\.[^\s.]+\.[^\s]+/i.test(url)) return null;

        return {
            dest: isWww ? 'http://' + url : url,
            text: url,
            end: i + url.length,
        };
    }

    _trimUrlTail(url) {
        let s = url;

        for (; ;) {
            const last = s.charAt(s.length - 1);

            if ('?!.,:*_~'.indexOf(last) !== -1) {
                s = s.slice(0, -1);
                continue;
            }

            if (last === ')') {
                let open = 0;
                let close = 0;
                for (let k = 0; k < s.length; k += 1) {
                    if (s[k] === '(') open += 1;
                    else if (s[k] === ')') close += 1;
                }
                if (close > open) {
                    s = s.slice(0, -1);
                    continue;
                }
            }

            break;
        }

        return s;
    }

    _isUrlBoundary(i) {
        if (i === 0) return true;

        const prev = this.source[i - 1];
        return /\s/.test(prev) || prev === '*' || prev === '_' || prev === '~' || prev === '(';
    }

    _scanBareEmail() {
        const mail = this._parseBareEmail(this.i);
        if (mail === null) return false;

        this.buf = this.buf.slice(0, this.buf.length - mail.local.length);
        this._flush();
        this.atoms.push({
            type: InlineTokenType.AUTOLINK,
            dest: 'mailto:' + mail.text,
            text: mail.text,
        });
        this.i = mail.end;
        return true;
    }

    _parseBareEmail(at) {
        let start = this.buf.length;
        while (start > 0 && EMAIL_LOCAL_CHARS.test(this.buf.charAt(start - 1))) start -= 1;

        const local = this.buf.slice(start);
        if (local === '') return null;
        if (!this._isUrlBoundary(at - local.length)) return null;

        let k = at + 1;
        while (k < this.source.length && /[A-Za-z0-9.-]/.test(this.source[k])) k += 1;

        let domain = this.source.slice(at + 1, k);

        while (domain.length > 0 && domain.charAt(domain.length - 1) === '.') {
            domain = domain.slice(0, -1);
            k -= 1;
        }

        const ok = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(domain);
        if (!ok) return null;

        return { local: local, text: local + '@' + domain, end: k };
    }

    //# 实体
    _scanEntity() {
        const entity = Util.parseEntity(this.source, this.i);
        if (entity === null) return false;

        this.buf += entity.value;
        this.i = entity.end;
        return true;
    }
}

//! ----- 4. InlineParser 行内语法 (含 LinkedList) -----
class InlineNodeList {
    constructor() {
        this.head = null;
        this.tail = null;
        this.seq = 0;
    }

    append(node) {
        node.seq = this.seq;
        this.seq += 1;
        node.prev = null;
        node.next = null;

        if (this.tail === null) {
            this.head = node;
            this.tail = node;
        } else {
            this.tail.next = node;
            node.prev = this.tail;
            this.tail = node;
        }
    }

    detach(node) {
        const prev = node.prev;
        const next = node.next;

        if (prev !== null) prev.next = next;
        else this.head = next;

        if (next !== null) next.prev = prev;
        else this.tail = prev;

        node.prev = null;
        node.next = null;
    }

    insertAfter(ref, node) {
        const next = ref.next;
        node.prev = ref;
        node.next = next;
        ref.next = node;

        if (next !== null) next.prev = node;
        else this.tail = node;
    }
}

class InlineParser {
    constructor(text, refs) {
        this.source = Util.normalize(text);
        this.refs = refs || new Map();
        this.list = null;
        this.delimiters = [];
    }

    static parse(text, refs) {
        return new InlineParser(text, refs).parse();
    }

    parse() {
        this.list = new InlineNodeList();
        this.delimiters = [];
        this._createList(new InlineLexer(this.source).scan());
        this._processBrackets();
        return this._exportList();
    }

    //# 链表结构
    _createList(atoms) {
        for (const atom of atoms) {
            let node;

            if (atom.type === InlineTokenType.DELIM) {
                node = {
                    type: 'delim',
                    char: atom.char,
                    count: atom.count,
                    origCount: atom.origCount,
                    canOpen: atom.canOpen,
                    canClose: atom.canClose,
                };
                this.delimiters.push(node);
            } else if (atom.type === InlineTokenType.TEXT) {
                node = { type: 'text', value: atom.value };
            } else if (atom.type === InlineTokenType.CODE) {
                node = { type: 'code', value: atom.value };
            } else if (atom.type === InlineTokenType.LBRACKET) {
                node = { type: 'lbracket', image: atom.image === true, pos: atom.pos };
            } else if (atom.type === InlineTokenType.RBRACKET) {
                node = {
                    type: 'rbracket',
                    pos: atom.pos,
                    tail: atom.tail || null,
                    tailRaw: atom.tailRaw || '',
                    refLabel: atom.refLabel === undefined ? null : atom.refLabel,
                    refRaw: atom.refRaw || '',
                };
            } else if (atom.type === InlineTokenType.AUTOLINK) {
                node = { type: 'autolink', dest: atom.dest, text: atom.text };
            } else {
                node = { type: atom.type };
            }

            this.list.append(node);
        }
    }

    //# 括号和链接
    _processBrackets() {
        const brackets = [];
        let node = this.list.head;

        while (node !== null) {
            const next = node.next;

            if (node.type === 'lbracket') {
                brackets.push({ node: node, image: node.image, active: true });
            } else if (node.type === 'rbracket') {
                if (brackets.length === 0) {
                    // 没有 opener 则保持字面量
                } else if (!this._tryCloseBracket(brackets, node)) {
                    brackets.pop();
                }
            }

            node = next;
        }

        this._processEmphasis(this.delimiters);
    }

    _tryCloseBracket(brackets, closerNode) {
        const bracket = brackets[brackets.length - 1];

        if (bracket.active === false) return false;

        const target = this._resolveTarget(bracket, closerNode);
        if (target === null) return false;

        const stack = this.delimiters;

        const after = [];
        while (stack.length > 0 && stack[stack.length - 1].seq > closerNode.seq) {
            after.push(stack.pop());
        }
        after.reverse();

        const inner = [];
        while (stack.length > 0 && stack[stack.length - 1].seq > bracket.node.seq) {
            inner.push(stack.pop());
        }
        inner.reverse();

        this._processEmphasis(inner);

        stack.push.apply(stack, after);

        const children = [];
        let node = bracket.node.next;
        while (node !== null && node !== closerNode) {
            const next = node.next;
            this.list.detach(node);

            if (node.type === 'autolink') {
                children.push({ type: 'text', value: node.text });
            } else {
                children.push(node);
            }

            node = next;
        }

        const link = {
            type: bracket.image ? 'image' : 'link',
            dest: target.dest,
            title: target.title,
            children: children,
        };

        const before = bracket.node.prev;
        const afterNode = closerNode.next;

        this.list.detach(bracket.node);
        this.list.detach(closerNode);

        link.prev = before;
        link.next = afterNode;
        if (before !== null) before.next = link;
        else this.list.head = link;
        if (afterNode !== null) afterNode.prev = link;
        else this.list.tail = link;

        brackets.pop();

        if (!bracket.image) {
            for (const b of brackets) {
                if (!b.image) b.active = false;
            }
        }

        return true;
    }

    _resolveTarget(bracket, closerNode) {
        if (closerNode.tail !== null) {
            return { dest: closerNode.tail.dest, title: closerNode.tail.title };
        }

        let label;

        if (closerNode.refLabel !== null && closerNode.refLabel !== '') {
            label = closerNode.refLabel;
        } else {
            label = this.source.slice(bracket.node.pos + 1, closerNode.pos);
        }

        const entry = this.refs.get(Util.normalizeLabel(label));
        if (!entry) return null;

        return { dest: entry.dest, title: entry.title };
    }

    //# 强调配对
    _processEmphasis(delims) {
        let ci = 0;

        while (ci < delims.length) {
            const closer = delims[ci];

            if (!closer.canClose || closer.count === 0) {
                ci += 1;
                continue;
            }

            let oi = ci - 1;
            let opener = null;

            while (oi >= 0) {
                const cand = delims[oi];

                if (cand.char === closer.char &&
                    cand.canOpen &&
                    cand.count > 0 &&
                    !this._violatesRuleOfThree(cand, closer)) {
                    if (closer.char !== '~' || (cand.count >= 2 && closer.count >= 2)) {
                        opener = cand;
                        break;
                    }
                }

                oi -= 1;
            }

            if (opener === null) {
                ci += 1;
                continue;
            }

            const use = closer.char === '~' ? 2 : (opener.count >= 2 && closer.count >= 2 ? 2 : 1);

            this._wrap(opener, closer, use);

            if (ci - oi - 1 > 0) delims.splice(io + 1, ci - oi - 1);
            ci = oi + 1;

            if (opener.count === 0) {
                delims.splice(oi, 1);
                ci -= 1;
            }
            if (closer.count === 0) {
                delims.splice(ci, 1);
            }
        }
    }

    _violatesRuleOfThree(opener, closer) {
        if (opener.char !== '*' && opener.char !== '_') return false;
        if (!(opener.canClose || closer.canOpen)) return false;
        if ((opener.origCount + closer.origCount) % 3 !== 0) return false;
        if (opener.origCount % 3 === 0 && closer.origCount % 3 === 0) return false;
        return true;
    }

    _wrap(opener, closer, use) {
        const emph = {
            type: closer.char === '~' ? 'delete' : (use === 2 ? 'strong' : 'emphasis'),
            children: [],
        };

        let node = opener.next;
        while (node !== null && node !== closer) {
            const next = node.next;
            this.list.detach(node);
            emph.children.push(node);
            node = next;
        }

        this.list.insertAfter(opener, emph);

        opener.count -= use;
        closer.count -= use;
    }

    //# 导出
    _mergeText(nodes) {
        const out = [];

        for (const node of nodes) {
            if (node.type === 'text' && node.value === '') continue;

            const last = out[out.length - 1];
            if (node.type === 'text' && last !== undefined && last.type === 'text') {
                last.value += node.value;
            } else {
                out.push(node);
            }
        }

        return out;
    }

    _toNode(node) {
        const self = this;

        if (node.type === 'delim') {
            return { type: 'text', value: node.char.repeat(node.count) };
        }
        if (node.type === 'lbracket') {
            return { type: 'text', value: node.image ? '![' : '[' };
        }
        if (node.type === 'rbracket') {
            return {
                type: 'text',
                value: ']' + (node.tail === null ? '' : node.tailRaw) + (node.refRaw || ''),
            };
        }
        if (node.type === 'link' || node.type === 'image') {
            return {
                type: node.type,
                dest: node.dest,
                title: node.title,
                children: this._mergeText(node.children.map(function (child) {
                    return self._toNode(child);
                })),
            };
        }
        if (node.type === 'emphasis' || node.type === 'strong' || node.type === 'delete') {
            return {
                type: node.type,
                children: this._mergeText(node.children.map(function (child) {
                    return self._toNode(child);
                })),
            };
        }
        if (node.type === 'text') return { type: 'text', value: node.value };
        if (node.type === 'code') return { type: 'code', value: node.value };
        if (node.type === 'autolink') {
            return {
                type: 'link',
                dest: node.dest,
                title: '',
                children: [{ type: 'text', value: node.text }],
            };
        }

        return { type: node.type };
    }

    _exportList() {
        const out = [];
        let node = this.list.head;

        while (node !== null) {
            out.push(this._toNode(node));
            node = node.next;
        }

        return this._mergeText(out);
    }
}

//! ----- 5. BlockLexer 块级词法 (递归容器) -----
const RE_BLANK = /^[ \t]*$/;
const RE_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const RE_FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const RE_HR = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const RE_SETXT = /^ {0,3}(=+|-+)[ \t]*$/;
const RE_BULLET = /^([-+*])([ \t]*)([\s\S]*)$/;
const RE_ORDERED = /^(\d{1,9})([.)])([ \t]*)([\s\S]*)$/;
const RE_DEFINITION = /^ {0,3}\[((?:[^\\\[\]]|\\.)+)\]:[ \t]*(.*)$/;

class BlockLexer {
    constructor(source, options) {
        const opts = options || {};

        this.source = Util.normalize(source);
        this.depth = opts.depth || 0;
    }

    static tokenize(source) {
        return new BlockLexer(source).tokenize();
    }

    //# 预处理
    _prepare(source) {
        const raw = Util.normalize(source).split('\n');
        const view = [];

        for (const line of raw) {
            view.push(this._expandLeading(line));
        }

        return { raw: raw, view: view };
    }

    _expandLeading(line) {
        let col = 0;
        let k = 0;
        let out = '';

        while (k < line.length) {
            const ch = line[k];

            if (ch === ' ') {
                col += 1;
                out += ' ';
                k += 1;
            } else if (ch === '\t') {
                const width = TAB_STOP - (col % TAB_STOP);
                out += ' '.repeat(width);
                col += width;
                k += 1;
            } else { break; }
        }

        return out + line.slice(k);
    }

    //# 缩进工具
    _indentOf(viewLine) {
        let k = 0;
        while (viewLine[k] === ' ') k += 1;
        return k;
    }

    _stripColumns(rawLine, columns) {
        let col = 0;
        let k = 0;

        while (k < rawLine.length && col < columns) {
            const ch = rawLine[k];

            if (ch === ' ') {
                col += 1;
                k += 1;
            } else if (ch === '\t') {
                const width = TAB_STOP - (col % TAB_STOP);
                if (col + width > columns) {
                    return ' '.repeat(col + width - columns) + rawLine.slice(k + 1);
                }
                col += width;
                k += 1;
            } else { break; }
        }

        return rawLine.slice(k);
    }

    _trimLeading(line) {
        return line.replace(/^[ \t]+/, '');
    }

    //# 行内识别
    _setextDepth(viewLine) {
        const m = RE_SETXT.exec(viewLine);
        if (!m) return 0;
        return m[1][0] === '=' ? 1 : 2;
    }

    _matchFence(viewLine) {
        const m = RE_FENCE.exec(viewLine);
        if (!m) return null;

        const fence = m[2];
        const rest = m[3];

        if (fence[0] === '`' && rest.indexOf('`') !== -1) return null;

        return {
            indent: m[1].length,
            marker: fence[0],
            length: fence.length,
            info: rest.trim(),
        };
    }

    _isHeading(viewLine) {
        return RE_HEADING.test(viewLine);
    }

    _isThematicBreak(viewLine) {
        return RE_HR.test(viewLine);
    }

    _matchQuoteStart(viewLine) {
        const lead = this._indentOf(viewLine);
        if (lead > 3) return null;
        if (viewLine[lead] !== '>') return null;
        return lead;
    }

    _isParagraphContent(rawLine) {
        const view = this._expandLeading(rawLine);
        if (RE_BLANK.test(view)) return false;
        if (this._indentOf(view) >= 4) return false;
        return !this._interruptsParagraph(view);
    }

    _matchListMarker(viewLine) {
        const lead = this._indentOf(viewLine);
        if (lead > 3) return null;

        const body = viewLine.slice(lead);
        let m = RE_BULLET.exec(body);
        let ordered = false;
        let number = 1;
        let markerChar;
        let markerWidth;
        let ws;
        let rest;

        if (m !== null) {
            markerChar = m[1];
            markerWidth = 1;
            ws = m[2].length;
            rest = m[3];
        } else {
            m = RE_ORDERED.exec(body);
            if (m === null) return null;

            ordered = true;
            number = parseInt(m[1], 10);
            markerChar = m[2];
            markerWidth = m[1].length + 1;
            ws = m[3].length;
            rest = m[4];
        }

        if (rest !== '' && ws === 0) return null;

        let effective = ws;
        if (rest === '' || ws > 4) effective = 1;

        return {
            ordered: ordered,
            number: number,
            marker: markerChar,
            lead: lead,
            markerWidth: markerWidth,
            effective: effective,
            contentIndent: lead + markerWidth + effective,
        };
    }

    _stripListPrefix(rawLine, marker) {
        let rest = this._stripColumns(rawLine, marker.lead);
        rest = rest.slice(marker.markerWidth);
        return this._stripColumns(rest, marker.effective);
    }

    _isListInterrupt(viewLine) {
        const marker = this._matchListMarker(viewLine);
        if (marker === null) return false;
        if (marker.ordered && marker.number !== 1) return false;
        return viewLine.slice(marker.contentIndent).trim() !== '';
    }

    _interruptsParagraph(viewLine) {
        return this._isHeading(viewLine) ||
            this._isThematicBreak(viewLine) ||
            this._matchFence(viewLine) !== null ||
            this._matchQuoteStart(viewLine) !== null ||
            this._isListInterrupt(viewLine) ||
            this._isContainerStart(viewLine);
    }

    _stripClosingHashes(text) {
        const m = /(^|[ \t])#+[ \t]*$/.exec(text);
        if (!m) return text.trim();
        return text.slice(0, m.index).trim();
    }

    //# 表格
    _endsWithUnescapedPipe(text) {
        if (text.charAt(text.length - 1) !== '|') return false;

        let n = 0;
        for (let k = text.length - 2; k >= 0 && text[k] === '\\'; k -= 1) n += 1;

        return n % 2 === 0;
    }

    _runLength(text, start, ch) {
        let k = start;
        while (text[k] === ch) k += 1;
        return k - start;
    }

    _splitTableRow(viewLine) {
        let text = viewLine.trim();

        if (text.charAt(0) === '|') text = text.slice(1);
        if (this._endsWithUnescapedPipe(text)) text = text.slice(0, -1);

        const cells = [];
        let buf = '';
        let codeRun = 0;
        let i = 0;

        while (i < text.length) {
            const ch = text[i];

            if (ch === '\\' && text[i + 1] === '|') {
                buf += '\\|';
                i += 2;
                continue;
            }

            if (ch === '`') {
                const run = this._runLength(text, i, '`');
                if (codeRun === 0) codeRun = run;
                else if (codeRun === run) codeRun = 0;

                buf += text.slice(i, i + run);
                i += run;
                continue;
            }

            if (ch === '|' && codeRun === 0) {
                cells.push(buf.trim());
                buf = '';
                i += 1;
                continue;
            }

            buf += ch;
            i += 1;
        }

        cells.push(buf.trim());
        return cells;
    }

    _parseDelimiterRow(viewLine) {
        const cells = this._splitTableRow(viewLine);
        if (cells.length === 0) return null;

        const align = [];

        for (const cell of cells) {
            const text = cell.trim();
            if (!/^:?-+:?$/.test(text)) return null;

            if (text.charAt(0) === ':' && text.charAt(text.length - 1) === ':') align.push('center');
            else if (text.charAt(0) === ':') align.push('left');
            else if (text.charAt(text.length - 1) === ':') align.push('right');
            else align.push('');
        }

        return align;
    }

    _matchTable(lines, start) {
        const headerLine = lines[start];
        if (headerLine.indexOf('|') === -1) return null;
        if (start + 1 >= lines.length) return null;

        const align = this._parseDelimiterRow(lines[start + 1]);
        if (align === null) return null;

        const header = this._splitTableRow(headerLine);
        if (header.length !== align.length) return null;

        const rows = [];
        let j = start + 2;

        while (j < lines.length &&
            !RE_BLANK.test(lines[j]) &&
            !this._interruptsParagraph(lines[j])) {
            const cells = this._splitTableRow(lines[j]);

            while (cells.length < header.length) cells.push('');

            rows.push(cells.slice(0, header.length));
            j += 1;
        }

        return { align: align, header: header, rows: rows, end: j };
    }

    //# 链接引用自定义
    _parseDefinitionRest(rest) {
        let i = Util.skipLinkSpace(rest, 0);
        if (i >= rest.length) return null;

        const isAngle = rest[i] === '<';
        const dest = Util.scanDestination(rest, i);
        if (dest === null) return null;
        if (!isAngle && dest.value === '') return null;

        i = Util.skipLinkSpace(rest, dest.end);

        let title = '';

        if (i < rest.length) {
            const t = Util.scanTitle(rest, i);
            if (t === null) return null;

            title = t.value;
            i = Util.skipLinkSpace(rest, t.end);

            if (i !== rest.length) return null;
        }

        return { dest: dest.value, title: title };
    }

    _matchDefinition(viewLine) {
        const m = RE_DEFINITION.exec(viewLine);
        if (m === null) return null;

        const parsed = this._parseDefinitionRest(m[2]);
        if (parsed === null) return null;

        return { label: m[1], dest: parsed.dest, title: parsed.title };
    }

    _parseStandaloneTitle(viewLine) {
        const lead = this._indentOf(viewLine);
        if (lead > 3) return null;

        const text = viewLine.slice(lead);
        const t = Util.scanTitle(text, 0);
        if (t === null) return null;
        if (text.slice(t.end).trim() !== '') return null;

        return t.value;
    }

    //# token 构造
    _makeToken(type, startIndex, rawLines, extra) {
        const lines = Array.isArray(rawLines) ? rawLines : [rawLines];

        return Object.assign({
            type: type,
            line: startIndex + 1,
            endLine: startIndex + lines.length,
            raw: lines.join('\n'),
        }, extra);
    }

    //# 递归入口
    _tokenizeInner(text, depth) {
        const inner = new BlockLexer(text, { depth: depth });
        const tokens = inner.tokenize();
        tokens.pop();
        return tokens;
    }

    //# 主循环
    tokenize() {
        const prepared = this._prepare(this.source);
        const lines = prepared.view;
        const raw = prepared.raw;
        const tokens = [];
        let i = 0;

        while (i < lines.length) {
            const line = lines[i];

            if (RE_BLANK.test(line)) {
                i += 1;
                continue;
            }

            //# 自定义容器
            const containerInfo = this.depth < MAX_NESTING ? this._matchContainerStart(line) : null;
            const containerConfig = containerInfo === null ? null : CONTAINERS[containerInfo.name];

            if (containerInfo !== null && containerConfig !== undefined) {
                const start = i;
                const indent = this._indentOf(line);
                const bodyIndices = [];
                const stack = [containerInfo.fenceLength];
                let codeFence = null;

                i += 1;

                while (i < lines.length) {
                    const view = lines[i];

                    if (codeFence !== null) {
                        if (this._isFenceClose(view, codeFence)) codeFence = null;
                        bodyIndices.push(i);
                        i += 1;
                        continue;
                    }

                    const fence = this._matchFence(view);
                    if (fence !== null) {
                        codeFence = fence;
                        bodyIndices.push(i);
                        i += 1;
                        continue;
                    }

                    const closeLen = this._matchContainerEnd(view);
                    if (closeLen > 0) {
                        if (closeLen >= stack[stack.length - 1]) {
                            stack.pop();
                            if (stack.length === 0) {
                                i += 1;
                                break;
                            }
                        }
                        bodyIndices.push(i);
                        i += 1;
                        continue;
                    }

                    const nested = this._matchContainerStart(view);
                    if (nested !== null && CONTAINERS[nested.name] !== undefined) {
                        stack.push(nested.fenceLength);
                    }

                    bodyIndices.push(i);
                    i += 1;
                }

                const bodyLines = [];
                for (const idx of bodyIndices) {
                    bodyLines.push(this._stripColumns(raw[idx], indent));
                }
                const bodyText = bodyLines.join('\n');

                tokens.push({
                    type: TokenType.CONTAINER_START,
                    line: start + 1,
                    endLine: start + 1,
                    raw: '',
                    name: containerInfo.name,
                    title: containerInfo.title,
                    contentMode: containerConfig.contentMode,
                    content: containerConfig.contentMode === 'raw' ? bodyText : '',
                });

                if (containerConfig.contentMode === 'markdown') {
                    const innerTokens = this._tokenizeInner(bodyText, this.depth + 1);

                    for (const inner of innerTokens) {
                        inner.line += start + 1;
                        inner.endLine += start + 1;
                    }

                    tokens.push.apply(tokens, innerTokens);
                }

                tokens.push({
                    type: TokenType.CONTAINER_END,
                    line: i,
                    endLine: i,
                    raw: '',
                });

                continue;
            }

            //# 引用块
            const quoteCols = this.depth < MAX_NESTING ? this._matchQuoteStart(line) : null;
            if (quoteCols !== null) {
                const start = i;
                const innerLines = [];
                let lastIsParagraph = false;

                while (i < lines.length) {
                    const cols = this._matchQuoteStart(lines[i]);

                    if (cols !== null) {
                        let content = this._stripColumns(raw[i], cols);
                        content = content.slice(1);
                        if (content[0] === ' ' || content[0] === '\t') content = content.slice(1);

                        innerLines.push(content);
                        lastIsParagraph = this._isParagraphContent(content);
                        i += 1;
                        continue;
                    }

                    if (RE_BLANK.test(lines[i])) {
                        const nextLine = lines[i + 1];

                        if (nextLine !== undefined && this._matchQuoteStart(nextLine) !== null) {
                            innerLines.push('');
                            lastIsParagraph = false;
                            i += 1;
                            continue;
                        }

                        break;
                    }

                    if (lastIsParagraph &&
                        this._indentOf(lines[i]) < 4 &&
                        !this._interruptsParagraph(lines[i])) {
                        innerLines.push(raw[i]);
                        i += 1;
                        continue;
                    }

                    break;
                }

                const innerTokens = this._tokenizeInner(innerLines.join('\n'), this.depth + 1);

                for (const inner of innerTokens) {
                    inner.line += start;
                    inner.endLine += start;
                }

                tokens.push({
                    type: TokenType.BLOCKQUOTE_START,
                    line: start + 1,
                    endLine: start + 1,
                    raw: '',
                });
                tokens.push.apply(tokens, innerTokens);
                tokens.push({
                    type: TokenType.BLOCKQUOTE_END,
                    line: i,
                    endLine: i,
                    raw: '',
                });
                continue;
            }

            //# 缩进代码块
            if (this._indentOf(line) >= 4) {
                const start = i;
                const body = [];

                while (i < lines.length) {
                    if (RE_BLANK.test(lines[i])) {
                        body.push('');
                        i += 1;
                        continue;
                    }
                    if (this._indentOf(lines[i]) < 4) break;

                    body.push(this._stripColumns(raw[i], 4));
                    i += 1;
                }

                while (body.length > 0 && body[body.length - 1] === '') body.pop();

                tokens.push(this._makeToken(TokenType.INDENTED_CODE, start, raw.slice(start, i), {
                    content: body.join('\n'),
                    indent: 4,
                }));
                continue;
            }

            //# 围栏代码块
            const fence = this._matchFence(line);
            if (fence) {
                const start = i;
                i += 1;

                const closer = new RegExp('^ {0,3}' + fence.marker + '{' + fence.length + ',}[ \\t]*$');
                const body = [];
                let closed = false;

                while (i < lines.length) {
                    if (closer.test(lines[i])) {
                        closed = true;
                        i += 1;
                        break;
                    }

                    body.push(this._stripColumns(raw[i], fence.indent));
                    i += 1;
                }

                tokens.push(this._makeToken(TokenType.CODE_FENCE, start, raw.slice(start, i), {
                    info: fence.info,
                    content: body.join('\n'),
                    closed: closed,
                    indent: fence.indent,
                }));
                continue;
            }

            //# ATX 标题
            const heading = RE_HEADING.exec(line);
            if (heading) {
                tokens.push(this._makeToken(TokenType.HEADING, i, [raw[i]], {
                    depth: heading[1].length,
                    text: this._stripClosingHashes(heading[2] || ''),
                    setext: false,
                }));
                i += 1;
                continue;
            }

            //# 分割线
            if (this._isThematicBreak(line)) {
                tokens.push(this._makeToken(TokenType.THEMATIC_BREAK, i, [raw[i]], {}));
                i += 1;
                continue;
            }

            //# 列表
            const listMarker = this.depth < MAX_NESTING ? this._matchListMarker(line) : null;
            if (listMarker !== null) {
                const listStart = i;
                const ordered = listMarker.ordered;
                const markerChar = listMarker.marker;
                const listTokens = [];
                let tight = true;

                while (i < lines.length) {
                    const marker = this._matchListMarker(lines[i]);
                    if (marker === null) break;
                    if (marker.ordered !== ordered || marker.marker !== markerChar) break;

                    const itemStart = i;
                    const contentIndent = marker.contentIndent;
                    const itemLines = [this._stripListPrefix(raw[i], marker)];
                    i += 1;

                    let pendingBlanks = 0;
                    let blankInside = false;

                    while (i < lines.length) {
                        const cur = lines[i];

                        if (RE_BLANK.test(cur)) {
                            pendingBlanks += 1;
                            i += 1;
                            continue;
                        }

                        if (this._indentOf(cur) >= contentIndent) {
                            if (pendingBlanks > 0) {
                                for (let b = 0; b < pendingBlanks; b += 1) itemLines.push('');
                                pendingBlanks = 0;
                                blankInside = true;
                            }

                            itemLines.push(this._stripColumns(raw[i], contentIndent));
                            i += 1;
                            continue;
                        }

                        const nextMarker = this._matchListMarker(cur);
                        if (nextMarker !== null &&
                            nextMarker.ordered === ordered &&
                            nextMarker.marker === markerChar) {
                            break;
                        }

                        if (pendingBlanks === 0 &&
                            this._isParagraphContent(itemLines[itemLines.length - 1]) &&
                            !this._interruptsParagraph(cur)) {
                            itemLines.push(this._trimLeading(raw[i]));
                            i += 1;
                            continue;
                        }

                        break;
                    }

                    if (blankInside) tight = false;

                    if (pendingBlanks > 0 && i < lines.length) {
                        const nextMarker = this._matchListMarker(lines[i]);

                        if (nextMarker !== null &&
                            nextMarker.ordered === ordered &&
                            nextMarker.marker === markerChar) {
                            tight = false;
                        }
                    }

                    const itemTokens = this._tokenizeInner(itemLines.join('\n'), this.depth + 1);

                    for (const t of itemTokens) {
                        t.line += itemStart;
                        t.endLine += itemStart;
                    }

                    listTokens.push({
                        type: TokenType.LIST_ITEM_START,
                        line: itemStart + 1,
                        endLine: itemStart + 1,
                        raw: '',
                    });
                    listTokens.push.apply(listTokens, itemTokens);
                    listTokens.push({
                        type: TokenType.LIST_ITEM_END,
                        line: i,
                        endLine: i,
                        raw: '',
                    });
                }

                tokens.push({
                    type: TokenType.LIST_START,
                    line: listStart + 1,
                    endLine: listStart + 1,
                    raw: '',
                    ordered: ordered,
                    start: ordered ? listMarker.number : 1,
                    tight: tight,
                });
                tokens.push.apply(tokens, listTokens);
                tokens.push({
                    type: TokenType.LIST_END,
                    line: i,
                    endLine: i,
                    raw: '',
                });
                continue;
            }

            //# 表格
            const table = this._matchTable(lines, i);
            if (table !== null) {
                tokens.push({
                    type: TokenType.TABLE,
                    line: i + 1,
                    endLine: table.end,
                    raw: raw.slice(i, table.end).join('\n'),
                    align: table.align,
                    header: table.header,
                    rows: table.rows,
                });
                i = table.end;
                continue;
            }

            //# 链接引用定义
            const definition = this._matchDefinition(line);
            if (definition !== null) {
                let title = definition.title;
                let end = i;

                if (title === '') {
                    const nextView = i + 1 < lines.length ? lines[i + 1] : null;

                    if (nextView !== null) {
                        const nextTitle = this._parseStandaloneTitle(nextView);

                        if (nextTitle !== null) {
                            title = nextTitle;
                            end = i + 1;
                        }
                    }
                }

                tokens.push({
                    type: TokenType.DEFINITION,
                    line: i + 1,
                    endLine: end + 1,
                    raw: raw.slice(i, end + 1).join('\n'),
                    label: definition.label,
                    dest: definition.dest,
                    title: title,
                });
                i = end + 1;
                continue;
            }

            //# 段落 / Setext 标题
            const start = i;
            const buf = [this._trimLeading(raw[i])];
            i += 1;
            let setext = 0;

            while (i < lines.length) {
                const next = lines[i];
                if (RE_BLANK.test(next)) break;

                if (this._matchTable(lines, i) !== null) break;

                const nextSetext = this._setextDepth(next);
                if (nextSetext > 0) {
                    setext = nextSetext;
                    i += 1;
                    break;
                }

                if (this._interruptsParagraph(next)) break;

                buf.push(this._trimLeading(raw[i]));
                i += 1;
            }

            if (setext > 0) {
                tokens.push(this._makeToken(TokenType.HEADING, start, raw.slice(start, i), {
                    depth: setext,
                    text: buf.join('\n'),
                    setext: true,
                }));
            } else {
                tokens.push(this._makeToken(TokenType.PARAGRAPH, start, raw.slice(start, i), {
                    text: buf.join('\n'),
                }));
            }
        }

        tokens.push({
            type: TokenType.EOF,
            line: lines.length,
            endLine: lines.length,
            raw: '',
        });

        return tokens;
    }

    //# 自定义容器
    _matchContainerStart(viewLine) {
        const m = /^ {0,3}(:{3,})[ \t]*([A-Za-z][A-Za-z0-9-]*)(?:[ \t]+(.*))?$/.exec(viewLine);
        if (m === null) return null;

        return {
            fenceLength: m[1].length,
            name: m[2],
            title: (m[3] || '').trim(),
        };
    }

    _matchContainerEnd(viewLine) {
        const m = /^ {0,3}(:{3,})[ \t]*$/.exec(viewLine);
        return m === null ? 0 : m[1].length;
    }

    _isFenceClose(viewLine, fence) {
        const re = new RegExp('^ {0,3}' + fence.marker + '{' + fence.length + ',}[ \\t]*$');
        return re.test(viewLine);
    }

    _isContainerStart(viewLine) {
        const info = this._matchContainerStart(viewLine);
        return info !== null && CONTAINERS[info.name] !== undefined;
    }
}

//! ----- 6. BlockParser 块级语法 (栈) -----
class BlockParser {
    constructor(tokens) {
        if (!Array.isArray(tokens) || tokens.length === 0) {
            throw new TypeError('BlockParser 需要非空的 token 数组');
        }

        this.tokens = tokens;
        this.pos = 0;
        this.refs = new Map();
    }

    static parse(tokens) {
        return new BlockParser(tokens).parse();
    }

    peek() {
        return this.tokens[this.pos];
    }

    next() {
        return this.tokens[this.pos++];
    }

    //# 引用定义
    _collectReferences() {
        const refs = new Map();

        for (const token of this.tokens) {
            if (token.type !== TokenType.DEFINITION) continue;

            const label = Util.normalizeLabel(token.label);
            if (label === '' || refs.has(label)) continue;

            refs.set(label, { dest: token.dest, title: token.title });
        }

        return refs;
    }

    //# 行内解析
    _parseInlines(text, refs) {
        return new InlineParser(text, refs).parse();
    }

    //# 主循环
    parse() {
        const document = { type: 'document', children: [] };
        const stack = [document];

        this.refs = this._collectReferences();

        for (; ;) {
            const token = this.peek();
            if (!token) throw new Error('token 流未以 EOF 结束');

            if (token.type === TokenType.EOF) {
                this.next();
                break;
            }

            if (token.type === TokenType.DEFINITION) {
                this.next();
                continue;
            }

            if (token.type === TokenType.CONTAINER_START) {
                this.next();

                const node = {
                    type: 'container',
                    name: token.name,
                    title: token.title,
                    contentMode: token.contentMode || 'markdown',
                    content: token.contentMode === 'raw' ? (token.content || '') : '',
                    children: [],
                    line: token.line,
                    endLine: token.endLine,
                };

                stack[stack.length - 1].children.push(node);
                stack.push(node);
                continue;
            }

            if (token.type === TokenType.CONTAINER_END) {
                this.next();

                if (stack.length <= 1) {
                    throw new Error('多余的 containerEnd (第 ' + token.line + ' 行)');
                }

                const closed = stack.pop();
                closed.endLine = token.endLine;
                continue;
            }

            if (token.type === TokenType.BLOCKQUOTE_START) {
                this.next();

                const node = {
                    type: 'blockquote',
                    children: [],
                    line: token.line,
                    endLine: token.endLine,
                };

                stack[stack.length - 1].children.push(node);
                stack.push(node);
                continue;
            }

            if (token.type === TokenType.BLOCKQUOTE_END) {
                this.next();

                if (stack.length <= 1) {
                    throw new Error('多余的 blockquoteEnd (第 ' + token.line + ' 行)');
                }

                const closed = stack.pop();
                closed.endLine = token.endLine;
                continue;
            }

            if (token.type === TokenType.LIST_START) {
                this.next();

                const node = {
                    type: 'list',
                    ordered: token.ordered,
                    start: token.start,
                    tight: token.tight,
                    children: [],
                    line: token.line,
                    endLine: token.endLine,
                };

                stack[stack.length - 1].children.push(node);
                stack.push(node);
                continue;
            }

            if (token.type === TokenType.LIST_ITEM_START) {
                this.next();

                const node = {
                    type: 'listItem',
                    children: [],
                    line: token.line,
                    endLine: token.endLine,
                };

                stack[stack.length - 1].children.push(node);
                stack.push(node);
                continue;
            }

            if (token.type === TokenType.LIST_ITEM_END || token.type === TokenType.LIST_END) {
                this.next();

                if (stack.length <= 1) {
                    throw new Error('多余的列表结束标记 (第 ' + token.line + ' 行)');
                }

                const closed = stack.pop();
                closed.endLine = token.endLine;

                if (closed.type === 'listItem') this._applyTaskMarker(closed);
                continue;
            }

            stack[stack.length - 1].children.push(this._parseBlock(token));
        }

        if (stack.length !== 1) throw new Error('存在未闭合的容器块');
        if (this.pos !== this.tokens.length) throw new Error('EOF 之后仍有多余 token');

        return document;
    }

    //# 单个块节点
    _parseBlock(token) {
        switch (token.type) {
            case TokenType.HEADING:
                this.next();
                return {
                    type: 'heading',
                    depth: token.depth,
                    children: this._parseInlines(token.text, this.refs),
                    line: token.line,
                    endLine: token.endLine,
                };

            case TokenType.PARAGRAPH:
                this.next();
                return {
                    type: 'paragraph',
                    children: this._parseInlines(token.text, this.refs),
                    line: token.line,
                    endLine: token.endLine,
                };

            case TokenType.THEMATIC_BREAK:
                this.next();
                return {
                    type: 'thematicBreak',
                    line: token.line,
                    endLine: token.endLine,
                };

            case TokenType.CODE_FENCE:
                this.next();
                return {
                    type: 'codeBlock',
                    info: token.info,
                    literal: token.content === '' ? '' : token.content + '\n',
                    fenced: true,
                    line: token.line,
                    endLine: token.endLine,
                };

            case TokenType.INDENTED_CODE:
                this.next();
                return {
                    type: 'codeBlock',
                    info: '',
                    literal: token.content === '' ? '' : token.content + '\n',
                    fenced: false,
                    line: token.line,
                    endLine: token.endLine,
                };

            case TokenType.TABLE: {
                this.next();

                const self = this;
                const header = token.header.map(function (cell) {
                    return self._parseInlines(cell, self.refs);
                });
                const rows = token.rows.map(function (row) {
                    return row.map(function (cell) {
                        return self._parseInlines(cell, self.refs);
                    });
                });

                return {
                    type: 'table',
                    align: token.align,
                    header: header,
                    rows: rows,
                    line: token.line,
                    endLine: token.endLine,
                };
            }

            default:
                throw new Error('未知 token 类型 "' + token.type + '" (第 ' + token.line + ' 行)');
        }
    }

    //# 任务列表
    _applyTaskMarker(item) {
        const first = item.children[0];
        if (!first || first.type !== 'paragraph' || first.children.length === 0) return;

        const head = first.children[0];
        if (head.type !== 'text') return;

        const m = /^\[([ xX])\][ \t]+/.exec(head.value);
        if (m === null) return;

        item.task = true;
        item.checked = m[1].toLowerCase() === 'x';
        head.value = head.value.slice(m[0].length);

        if (head.value === '') first.children.shift();
    }
}

//! ----- 7. Renderer 渲染 -----
const ESCAPES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
};

const SAFE_SCHEMES = ['http', 'https', 'mailto'];

const DEFAULT_OPTIONS = {
    wrapDocument: true,
    softbreak: '\n',
    hardbreak: '<br />\n',
    headingId: false, // false | true | function (text, depth, index) => string
    linkTarget: '',
    imageLoading: '',
    tags: {
        document: 'div',
        paragraph: 'p',
        emphasis: 'em',
        strong: 'strong',
        code: 'code',
    },
    classes: {
        document: 'mdt-doc',
        paragraph: 'mdt-p',
        heading: 'mdt-h',
        thematicBreak: 'mdt-hr',
        codeBlock: 'mdt-pre',
        code: 'mdt-code',
        langPrefix: 'mdt-lang-',
        emphasis: 'mdt-em',
        strong: 'mdt-strong',
        link: 'mdt-a',
        image: 'mdt-img',
        blockquote: 'mdt-quote',
        ul: 'mdt-ul',
        ol: 'mdt-ol',
        listItem: 'mdt-li',
        delete: 'mdt-del',
        taskCheckbox: 'mdt-task-checkbox',
        taskList: 'mdt-task-list',
        taskItem: 'mdt-task',
        table: 'mdt-table',
        tr: 'mdt-tr',
        th: 'mdt-th',
        td: 'mdt-td',
        alignPrefix: 'mdt-align-',
        toc: 'mdt-toc',
        tocList: 'mdt-toc-list',
        tocItem: 'mdt-toc-item',
        tocLink: 'mdt-toc-link',
        containerRaw: 'mdt-container-raw',
    },
};

class Renderer {
    constructor(options) {
        const merged = Renderer.mergeOptions(options);

        this.options = merged;
        this.classes = merged.classes;
        this.tags = merged.tags;
        this.headingCount = 0;
    }

    //# 配置与工具
    static mergeOptions(overrides) {
        const o = overrides || {};

        return {
            wrapDocument: o.wrapDocument !== undefined ? o.wrapDocument : DEFAULT_OPTIONS.wrapDocument,
            softbreak: o.softbreak !== undefined ? o.softbreak : DEFAULT_OPTIONS.softbreak,
            hardbreak: o.hardbreak !== undefined ? o.hardbreak : DEFAULT_OPTIONS.hardbreak,
            headingId: o.headingId !== undefined ? o.headingId : DEFAULT_OPTIONS.headingId,
            linkTarget: o.linkTarget !== undefined ? o.linkTarget : DEFAULT_OPTIONS.linkTarget,
            imageLoading: o.imageLoading !== undefined ? o.imageLoading : DEFAULT_OPTIONS.imageLoading,
            tags: Object.assign({}, DEFAULT_OPTIONS.tags, o.tags),
            classes: Object.assign({}, DEFAULT_OPTIONS.classes, o.classes),
        };
    }

    static escapeHtml(text) {
        return String(text).replace(/[&<>"]/g, function (ch) {
            return ESCAPES[ch];
        });
    }

    static sanitizeUrl(url) {
        const raw = String(url == null ? '' : url).trim();
        const probe = raw.replace(/[\u0000-\u0020\u007F]/g, '').toLowerCase();
        const m = /^([a-z][a-z0-9+.-]*):/.exec(probe);

        if (m !== null && SAFE_SCHEMES.indexOf(m[1]) === -1) return null;
        return Renderer.encodeUrl(raw);
    }

    static classAttr(classes) {
        const list = classes.filter(Boolean);
        if (list.length === 0) return '';
        return ' class="' + Renderer.escapeHtml(list.join(' ')) + '"';
    }

    static firstWord(info) {
        const raw = String(info == null ? '' : info).trim();
        if (raw === '') return '';
        return raw.split(/\s+/)[0].replace(/[^A-Za-z0-9_-]/g, '');
    }

    static plainText(nodes) {
        let out = '';

        for (const node of nodes) {
            if (node.type === 'text' || node.type === 'code') {
                out += node.value;
            } else if (Array.isArray(node.children)) {
                out += Renderer.plainText(node.children);
            }
        }

        return out;
    }

    static encodeUrl(url) {
        const raw = String(url == null ? '' : url);
        let out = '';

        for (let i = 0; i < raw.length;) {
            const cp = raw.codePointAt(i);
            const ch = String.fromCodePoint(cp);
            i += ch.length;

            if (ch === '%') {
                const hex = raw.slice(i, i + 2);
                out += /^[0-9A-Fa-f]{2}$/.test(hex) ? '%' : '%25';
                continue;
            }

            if (/[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=]/.test(ch)) {
                out += ch;
            } else {
                out += encodeURIComponent(ch);
            }
        }

        return out;
    }

    static headingIdFor(text, depth, index, option) {
        if (!option) return '';

        if (typeof option === 'function') {
            return String(option(text, depth, index) || '');
        }

        return 'MDT_heading-' + index;
    }

    //# 实例方法
    _headingId(text, depth) {
        const option = this.options.headingId;
        if (!option) return '';

        this.headingCount += 1;
        return Renderer.headingIdFor(text, depth, this.headingCount, option);
    }

    //# 入口
    render(ast) {
        if (!ast || ast.type !== 'document') {
            throw new TypeError('Renderer.render 需要一个 document 节点');
        }

        return this.renderDocument(ast);
    }

    renderDocument(node) {
        this.headingCount = 0;
        const blocks = [];

        for (const child of node.children) {
            const html = this.renderBlock(child);
            if (html !== '') blocks.push(html);
        }

        const body = blocks.join('\n');

        if (!this.options.wrapDocument) return body;

        return '<' + this.tags.document +
            Renderer.classAttr([this.classes.document]) + '>\n' +
            body + '\n</' + this.tags.document + '>';
    }

    //# 行内
    renderInlines(nodes) {
        let out = '';

        for (const node of nodes) {
            out += this.renderInline(node);
        }

        return out;
    }

    renderInline(node) {
        const cls = this.classes;
        const tags = this.tags;

        switch (node.type) {
            case 'text':
                return Renderer.escapeHtml(node.value);

            case 'code':
                return '<' + tags.code + Renderer.classAttr([cls.code]) + '>' +
                    Renderer.escapeHtml(node.value) + '</' + tags.code + '>';

            case 'softbreak':
                return this.options.softbreak;

            case 'hardbreak':
                return this.options.hardbreak;

            case 'emphasis':
                return '<' + tags.emphasis + Renderer.classAttr([cls.emphasis]) + '>' +
                    this.renderInlines(node.children) + '</' + tags.emphasis + '>';

            case 'strong':
                return '<' + tags.strong + Renderer.classAttr([cls.strong]) + '>' +
                    this.renderInlines(node.children) + '</' + tags.strong + '>';

            case 'delete':
                return '<del' + Renderer.classAttr([cls.delete]) + '>' +
                    this.renderInlines(node.children) + '</del>';

            case 'link': {
                const href = Renderer.sanitizeUrl(node.dest);
                if (href === null) {
                    console.warn('MDT renderer: 不安全的链接协议已降级为文本 ->' + node.dest);
                    return this.renderInlines(node.children);
                }

                const external = /^https?:\/\//i.test(href);
                const target = external && this.options.linkTarget ?
                    ' target="' + Renderer.escapeHtml(this.options.linkTarget) + '" rel="noopener noreferrer"' : '';
                const title = node.title ? ' title="' + Renderer.escapeHtml(node.title) + '"' : '';

                return '<a' + Renderer.classAttr([cls.link]) +
                    ' href="' + Renderer.escapeHtml(href) + '"' + target + title + '>' +
                    this.renderInlines(node.children) + '</a>';
            }

            case 'image': {
                const src = Renderer.sanitizeUrl(node.dest);

                if (src === null) {
                    console.warn('MDT renderer: 不安全的图片协议已降级为 alt 文本 ->' + node.dest);
                    return Renderer.escapeHtml(Renderer.plainText(node.children));
                }

                const title = node.title ? ' title="' + Renderer.escapeHtml(node.title) + '"' : '';
                const loading = this.options.imageLoading ?
                    ' loading="' + Renderer.escapeHtml(this.options.imageLoading) + '"' : '';

                return '<img' + Renderer.classAttr([cls.image]) +
                    ' src="' + Renderer.escapeHtml(src) + '"' +
                    ' alt="' + Renderer.escapeHtml(Renderer.plainText(node.children)) + '"' +
                    title + loading + ' />';
            }

            default:
                console.warn('MDT renderer: 未知行内节点 "' + node.type + '"');
                return Renderer.escapeHtml(Renderer.plainText([node]));
        }
    }

    //# 列表
    renderListItem(item, tight) {
        const parts = [];
        const isTask = item.task === true;
        const checkbox = isTask ? this.renderCheckbox(item.checked === true) : '';

        for (let idx = 0; idx < item.children.length; idx += 1) {
            const child = item.children[idx];

            if (idx === 0 && isTask && child.type === 'paragraph') {
                const inner = checkbox + ' ' + this.renderInlines(child.children);
                parts.push(tight ? inner : '<p' + Renderer.classAttr([this.classes.paragraph]) + '>' + inner + '</p>');
                continue;
            }

            if (tight && child.type === 'paragraph') {
                parts.push(this.renderInlines(child.children));
                continue;
            }

            parts.push(this.renderBlock(child));
        }

        const itemsClasses = [this.classes.listItem];
        if (isTask) itemsClasses.push(this.classes.taskItem);

        const inner = parts.join('\n');

        if (tight || parts.length === 0) {
            return '<li' + Renderer.classAttr(itemsClasses) + '>' + inner + '</li>';
        }

        return '<li' + Renderer.classAttr(itemsClasses) + '>\n' + inner + '\n</li>';
    }

    renderList(node) {
        const tag = node.ordered ? 'ol' : 'ul';
        const tagClasses = [node.ordered ? this.classes.ol : this.classes.ul];

        if (node.children.some(function (item) { return item.task === true })) {
            tagClasses.push(this.classes.taskList);
        }

        const start = node.ordered && node.start !== 1 ? ' start="' + node.start + '"' : '';

        const items = [];
        for (const item of node.children) {
            items.push(this.renderListItem(item, node.tight === true));
        }

        return '<' + tag + Renderer.classAttr(tagClasses) + start + '>\n' + items.join('\n') + '\n</' + tag + '>';
    }

    //# 块级
    renderBlock(node) {
        const cls = this.classes;
        const tags = this.tags;

        switch (node.type) {
            case 'heading': {
                const depth = Math.min(6, Math.max(1, node.depth));
                const tag = 'h' + depth;
                const text = Renderer.plainText(node.children);
                const id = this._headingId(text, depth);
                const idAttr = id ? ' id="' + Renderer.escapeHtml(id) + '"' : '';

                return '<' + tag + idAttr + Renderer.classAttr([cls.heading + depth]) + '>' +
                    this.renderInlines(node.children) + '</' + tag + '>';
            }

            case 'paragraph':
                return '<' + tags.paragraph + Renderer.classAttr([cls.paragraph]) + '>' +
                    this.renderInlines(node.children) +
                    '</' + tags.paragraph + '>';

            case 'thematicBreak':
                return '<hr' + Renderer.classAttr([cls.thematicBreak]) + ' />';

            case 'codeBlock': {
                const lang = Renderer.firstWord(node.info);
                const codeClasses = [cls.code];
                if (lang) codeClasses.push(cls.langPrefix + lang);

                return '<pre' + Renderer.classAttr([cls.codeBlock]) + '>' +
                    '<code' + Renderer.classAttr(codeClasses) + '>' +
                    Renderer.escapeHtml(node.literal) + '</code></pre>';
            }

            case 'blockquote': {
                const body = [];

                for (const child of node.children) body.push(this.renderBlock(child));

                const inner = body.filter(Boolean).join('\n');

                if (inner === '') {
                    return '<blockquote' + Renderer.classAttr([cls.blockquote]) + '></blockquote>';
                }

                return '<blockquote' + Renderer.classAttr([cls.blockquote]) + '>\n' +
                    inner + '\n</blockquote>';
            }

            case 'list':
                return this.renderList(node);

            case 'table':
                return this.renderTable(node);

            case 'container':
                return this.renderContainer(node);

            default:
                console.warn('MDT renderer: 未知块节点 "' + node.type + '"');
                return '';
        }
    }

    renderCheckbox(checked) {
        return '<input' + Renderer.classAttr([this.classes.taskCheckbox]) +
            ' type="checkbox"' + (checked ? ' checked' : '') + ' disabled />';
    }

    renderTable(node) {
        const cls = this.classes;
        const headCells = [];

        for (let c = 0; c < node.header.length; c += 1) {
            const cellClasses = [cls.th];
            if (node.align[c]) cellClasses.push(cls.alignPrefix + node.align[c]);

            headCells.push('<th' + Renderer.classAttr(cellClasses) + '>' +
                this.renderInlines(node.header[c]) + '</th>');
        }

        let html = '<table' + Renderer.classAttr([cls.table]) + '>\n<thead>\n' +
            '<tr' + Renderer.classAttr([cls.tr]) + '>\n' +
            headCells.join('\n') + '\n</tr>\n</thead>\n';

        if (node.rows.length > 0) {
            const bodyRows = [];

            for (const row of node.rows) {
                const cells = [];

                for (let c = 0; c < row.length; c += 1) {
                    const cellClasses = [cls.td];
                    if (node.align[c]) cellClasses.push(cls.alignPrefix + node.align[c]);

                    cells.push('<td' + Renderer.classAttr(cellClasses) + '>' +
                        this.renderInlines(row[c]) + '</td>');
                }

                bodyRows.push('<tr' + Renderer.classAttr([cls.tr]) + '>\n' + cells.join('\n') + '\n</tr>');
            }

            html += '<tbody>\n' + bodyRows.join('\n') + '\n</tbody>\n';
        }

        return html + '</table>';
    }

    renderContainer(node) {
        const cfg = getContainer(node.name);

        if (cfg === null) {
            console.warn('MDT renderer: 未知容器 "' + node.name + '"');
            return '';
        }

        if (typeof cfg.render === 'function') {
            return cfg.render(node, this);
        }

        const blockClasses = [cfg.baseClass, cfg.className];

        if (cfg.contentMode === 'raw') {
            const rawHtml = '<pre' + Renderer.classAttr([this.classes.containerRaw]) + '>' +
                Renderer.escapeHtml(node.content || '') + '</pre>';
            return this._renderContainerShell(cfg, node, rawHtml, blockClasses);
        }

        const body = [];
        for (const child of node.children) {
            const html = this.renderBlock(child);
            if (html !== '') body.push(html);
        }

        return this._renderContainerShell(cfg, node, body.join('\n'), blockClasses);
    }

    _renderContainerShell(cfg, node, inner, blockClasses) {
        const titleText = node.title !== '' ? node.title : cfg.title;
        const titleHtml = titleText !== ''
            ? '<' + cfg.titleTag + Renderer.classAttr([cfg.titleClass]) + '>' + Renderer.escapeHtml(titleText) + '</' + cfg.titleTag + '>'
            : '';
        const openAttr = cfg.tag === 'details' && cfg.open ? ' open' : '';

        if (cfg.tag === 'details') {
            return '<details' + Renderer.classAttr(blockClasses) + openAttr + '>\n' +
                (titleHtml ? titleHtml + '\n' : '') + inner + '\n</details>';
        }

        const parts = [];

        if (titleHtml) parts.push(titleHtml);
        if (inner) parts.push(inner);

        if (parts.length === 0) {
            return '<div' + Renderer.classAttr(blockClasses) + '></div>';
        }

        return '<div' + Renderer.classAttr(blockClasses) + '>\n' + parts.join('\n') + '\n</div>';
    }
}

//! ----- 9. 门面 + windows.MDT -----
function parseMarkdown(markdown) {
    return BlockParser.parse(BlockLexer.tokenize(markdown));
}

function parseInlines(text, refs) {
    return new InlineParser(text, refs).parse();
}

function renderAst(ast, overrides) {
    return new Renderer(overrides).render(ast);
}

function toHTML(markdown, overrides) {
    return renderAst(parseMarkdown(markdown), overrides);
}

function walk(node, visit) {
    visit(node);

    if (Array.isArray(node.children)) {
        for (const child of node.children) walk(child, visit);
    }

    if (Array.isArray(node.header)) {
        for (const cell of node.header) walkInlines(cell, visit);
    }

    if (Array.isArray(node.rows)) {
        for (const row of node.rows) {
            for (const cell of row) walkInlines(cell, visit);
        }
    }
}

function walkInlines(nodes, visit) {
    for (const node of nodes) walk(node, visit);
}

function collectHeadings(node, out) {
    if (node.type === 'heading') out.push(node);

    if (Array.isArray(node.children)) {
        for (const child of node.children) collectHeadings(child, out);
    }
}

function toc(ast, options) {
    const opts = options || {};
    const headings = [];
    collectHeadings(ast, headings);

    const root = { children: [] };
    const stack = [{ depth: 0, node: root }];

    for (let i = 0; i < headings.length; i += 1) {
        const node = headings[i];
        const depth = Math.min(6, Math.max(1, node.depth));
        const text = Renderer.plainText(node.children);
        const id = Renderer.headingIdFor(text, depth, i + 1, opts.headingId);

        while (stack.length > 1 && stack[stack.length - 1].depth >= depth) stack.pop();

        const item = { depth: depth, text: text, id: id, children: [] };
        stack[stack.length - 1].node.children.push(item);
        stack.push({ depth: depth, node: item });
    }

    return root.children;
}

function tocHTML(ast, options) {
    const opts = options || {};
    const cls = Renderer.mergeOptions(opts).classes;
    const tree = toc(ast, opts);

    function renderList(items) {
        const lis = [];

        for (const item of items) {
            const label = item.id
                ? '<a' + Renderer.classAttr([cls.tocLink]) +
                ' href="#' + Renderer.escapeHtml(item.id) + '">' +
                Renderer.escapeHtml(item.text) + '</a>'
                : '<span' + Renderer.classAttr([cls.tocLink]) + '>' +
                Renderer.escapeHtml(item.text) + '</span>';

            let li = '<li' + Renderer.classAttr([cls.tocItem]) + '>' + label;

            if (item.children.length > 0) li += '\n' + renderList(item.children);

            li += '</li>';
            lis.push(li);
        }

        return '<ul' + Renderer.classAttr([cls.tocList]) + '>\n' + lis.join('\n') + '\n</ul>';
    }

    if (tree.length === 0) return '<nav' + Renderer.classAttr([cls.toc]) + '></nav>';

    return '<nav' + Renderer.classAttr([cls.toc]) + '>\n' + renderList(tree) + '\n</nav>';
}

function summarizeToken(token) {
    switch (token.type) {
        case TokenType.HEADING:
            return 'depth=' + token.depth + (token.setext ? ' setext' : '') +
                ' text=' + JSON.stringify(token.text);
        case TokenType.PARAGRAPH:
            return 'text=' + JSON.stringify(token.text);
        case TokenType.CODE_FENCE:
            return 'info=' + JSON.stringify(token.info) +
                ' closed=' + token.closed +
                ' content=' + JSON.stringify(token.content);
        case TokenType.INDENTED_CODE:
            return 'content=' + JSON.stringify(token.content);
        case TokenType.BLOCKQUOTE_START:
            return '>';
        case TokenType.BLOCKQUOTE_END:
            return '<';
        case TokenType.LIST_START:
            return 'ordered=' + token.ordered + ' start=' + token.start + ' tight=' + token.tight;
        case TokenType.LIST_ITEM_START:
            return 'item';
        case TokenType.LIST_ITEM_END:
            return '/item';
        case TokenType.LIST_END:
            return '/list';
        case TokenType.TABLE:
            return 'cols=' + token.header.length + ' rows=' + token.rows.length +
                ' align=' + JSON.stringify(token.align);
        case TokenType.DEFINITION:
            return 'label=' + JSON.stringify(token.label) +
                ' dest=' + JSON.stringify(token.dest);
        default:
            return JSON.stringify(token.raw);
    }
}

registerContainer('note', { title: '注意' });
registerContainer('details', { title: '展开', tag: 'details' });

Object.assign(globalThis.MDT, {
    version: '1.2.0',

    TokenType: TokenType,
    InlineTokenType: InlineTokenType,
    Util: Util,

    BlockLexer: BlockLexer,
    BlockParser: BlockParser,
    Parser: BlockParser,
    InlineLexer: InlineLexer,
    InlineParser: InlineParser,
    Renderer: Renderer,

    parse: parseMarkdown,
    parseInlines: parseInlines,
    render: renderAst,
    toHTML: toHTML,
    normalizeLabel: Util.normalizeLabel,
    walk: walk,

    registerEntity: Util.registerEntity,
    registerEntities: Util.registerEntities,
    getEntities: Util.getEntities,
    registerContainer: registerContainer,
    getContainer: getContainer,
    getContainers: getContainers,
    toc: toc,
    tocHTML: tocHTML,

    renderer: {
        render: renderAst,
        toHTML: toHTML,
        defaults: DEFAULT_OPTIONS,
        create: function (overrides) {
            const r = new Renderer(overrides);

            return {
                document: function (node) { return r.renderDocument(node); },
                block: function (node) { return r.renderBlock(node); },
                inlines: function (nodes) { return r.renderInlines(nodes); },
            };
        },
    },

    debug: {
        print: function (source) {
            const tokens = BlockLexer.tokenize(source);

            for (const t of tokens) {
                if (t.type === TokenType.EOF) continue;

                console.log('[' + String(t.line).padStart(3) + '-' +
                    String(t.endLine).padEnd(3) + '] ' +
                    t.type.padEnd(14) + ' ' + summarizeToken(t));
            }

            console.log('tokens: ' + (tokens.length - 1));
            return tokens;
        },

        ast: function (source) {
            const ast = parseMarkdown(source);
            console.log(JSON.stringify(ast, null, 2));
            return ast;
        },

        html: function (markdown, overrides) {
            const html = toHTML(markdown, overrides);
            console.log(html);
            return html;
        },
    },
});

// 导出: CommonJS / AMD; 浏览器已通过 globalThis.MDT 暴露
if (typeof module !== 'undefined' && module.exports) {
    module.exports = globalThis.MDT;
}

if (typeof define === 'function' && define.amd) {
    define(function () { return globalThis.MDT; });
}
