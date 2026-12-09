# MDT · mdt.js 使用说明

`mdt.js` 是一个浏览器端 Markdown 解析器，把 Markdown 文本转换为 HTML 字符串。内部按 **Lexer → Parser → AST → Renderer** 分层，遵循 CommonMark 核心规范，并支持部分 GFM 扩展（表格、任务列表、删除线、自动链接）。

- 单文件、无依赖、无构建，原生 JavaScript（ES2020）
- 只输出字符串，不自动操作 DOM
- 所有对外能力挂在全局 `MDT` 对象上

## 目录

- [加载](#加载)
- [快速开始](#快速开始)
- [API 总览](#api-总览)
- [渲染配置](#渲染配置)
- [AST 结构](#ast-结构)
- [安全规则](#安全规则)
- [语法与 class 对照](#语法与-class-对照)
- [自定义样式](#自定义样式)
- [调试](#调试)
- [常用示例](#常用示例)
- [已知限制](#已知限制)

## 加载

### 浏览器

```html
<script src="mdt.js"></script>
<script>
  console.log(MDT.toHTML('# Hello'));
</script>
```

`mdt.js` 会在全局创建唯一的 `MDT` 对象，不暴露其它变量。

### Node.js

`mdt.js` 是普通脚本而非 ES Module，在 Node 中可以用 `vm` 求值：

```js
const fs = require('fs');
const vm = require('vm');

vm.runInThisContext(fs.readFileSync('mdt.js', 'utf8'));

console.log(MDT.toHTML('# Hello'));
```

## 快速开始

```js
MDT.toHTML('# Hello');
```

输出：

```html
<div class="mdt-doc">
<h1 class="mdt-h1">Hello</h1>
</div>
```

不需要最外层容器时：

```js
MDT.toHTML('# Hello', { wrapDocument: false });
// <h1 class="mdt-h1">Hello</h1>
```

渲染结果已经过转义与 URL 协议过滤，可以直接挂到页面上：

```js
const el = document.getElementById('MDT_output');
el.innerHTML = MDT.toHTML(markdown);
```

## API 总览

| 成员 | 说明 | 返回值 |
| :--- | :--- | :--- |
| `MDT.version` | 版本号 | `'1.0.0'` |
| `MDT.toHTML(markdown, options)` | 解析并渲染 | HTML 字符串 |
| `MDT.parse(markdown)` | 只解析 | document 节点 |
| `MDT.render(ast, options)` | 渲染已有 AST | HTML 字符串 |
| `MDT.parseInlines(text, refs)` | 单独解析行内文本 | 行内节点数组 |
| `MDT.walk(node, visit)` | 深度优先遍历 AST | 无 |
| `MDT.renderer` | 渲染器命名空间 | 见下 |
| `MDT.debug` | 调试工具 | 见下 |
| `MDT.Util` | 词法工具 | 见下 |

分层类：

| 成员 | 入口 |
| :--- | :--- |
| `MDT.BlockLexer` | `MDT.BlockLexer.tokenize(markdown)` |
| `MDT.BlockParser` | `MDT.BlockParser.parse(tokens)`（别名 `MDT.Parser`） |
| `MDT.InlineLexer` | `MDT.InlineLexer.scan(text)` |
| `MDT.InlineParser` | `MDT.InlineParser.parse(text, refs)` |
| `MDT.Renderer` | `new MDT.Renderer(options)` |
| `MDT.TokenType` | 块级 token 类型常量 |
| `MDT.InlineTokenType` | 行内 atom / 节点类型常量 |

### 示例：分步执行

```js
const tokens = MDT.BlockLexer.tokenize('> a');
tokens.map(t => t.type);
// [ 'blockquoteStart', 'paragraph', 'blockquoteEnd', 'eof' ]

const ast = MDT.BlockParser.parse(tokens);
const html = new MDT.Renderer({ wrapDocument: false }).render(ast);
// <blockquote class="mdt-quote">
// <p class="mdt-p">a</p>
// </blockquote>
```

### 示例：单独解析行内

```js
MDT.parseInlines('**x**');
// [ { type: 'strong', children: [ { type: 'text', value: 'x' } ] } ]
```

### 示例：遍历 AST

```js
const links = [];

MDT.walk(MDT.parse(source), function (node) {
    if (node.type === 'link') links.push(node.dest);
});
```

### MDT.Util

静态工具方法，主要供内部与扩展使用：

| 方法 | 说明 |
| :--- | :--- |
| `Util.normalize(text)` | 统一换行、去 BOM |
| `Util.isPunct(ch)` | 是否标点（ASCII 或 Unicode P 类） |
| `Util.parseEntity(source, i)` | 在指定位置解析实体 |
| `Util.decodeEntities(text)` | 解码字符串中的实体 |
| `Util.skipLinkSpace(source, i)` | 跳过链接尾部空白 |
| `Util.scanDestination(source, i)` | 扫描链接目的地 |
| `Util.scanTitle(source, i)` | 扫描链接标题 |
| `Util.parseLinkTail(source, start)` | 解析 `(dest "title")` |
| `Util.normalizeLabel(text)` | 引用标签归一化 |

## 渲染配置

`options` 字段（均可省略）：

| 字段 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `wrapDocument` | `true` | 是否包一层 `<div class="mdt-doc">` |
| `softbreak` | `"\n"` | 软换行输出 |
| `hardbreak` | `"<br />\n"` | 硬换行输出 |
| `tags` | 见下 | 可替换的标签名 |
| `classes` | 见下 | 所有 class 名 |

可替换的 `tags`：`document`、`paragraph`、`emphasis`、`strong`、`code`。标题固定为 `h1` ~ `h6`，其余标签固定。

默认 `classes`：

| 节点 | class |
| :--- | :--- |
| 文档容器 | `mdt-doc` |
| 段落 | `mdt-p` |
| 标题 | `mdt-h1` ~ `mdt-h6` |
| 分隔线 | `mdt-hr` |
| 代码块 | `mdt-pre` |
| 代码（块内 / 行内） | `mdt-code` |
| 代码语言 | `mdt-lang-<info>` |
| 强调 | `mdt-em` |
| 加粗 | `mdt-strong` |
| 删除线 | `mdt-del` |
| 链接 | `mdt-a` |
| 图片 | `mdt-img` |
| 引用 | `mdt-quote` |
| 无序 / 有序列表 | `mdt-ul` / `mdt-ol` |
| 列表项 | `mdt-li` |
| 任务列表 | `mdt-task-list` |
| 任务项 | `mdt-task` |
| 复选框 | `mdt-task-checkbox` |
| 表格 | `mdt-table` |
| 表格行 | `mdt-tr` |
| 表头 / 单元格 | `mdt-th` / `mdt-td` |
| 对齐 | `mdt-align-left` / `mdt-align-center` / `mdt-align-right` |

## AST 结构

块节点：

| type | 主要字段 |
| :--- | :--- |
| `document` | `children` |
| `heading` | `depth`、`children`、`line`、`endLine` |
| `paragraph` | `children`、`line`、`endLine` |
| `thematicBreak` | `line`、`endLine` |
| `codeBlock` | `info`、`literal`、`fenced`、`line`、`endLine` |
| `blockquote` | `children`、`line`、`endLine` |
| `list` | `ordered`、`start`、`tight`、`children` |
| `listItem` | `children`、`task`、`checked` |
| `table` | `align`、`header`、`rows` |

行内节点：`text`、`code`、`softbreak`、`hardbreak`、`emphasis`、`strong`、`delete`、`link`、`image`。

说明：

- `codeBlock.literal` 以 `\n` 结尾（空代码块除外），渲染时不要再补换行；
- `list.tight` 为 `true` 时，列表项内的段落不包 `<p>`；
- `table` 不使用 `children`，而是 `header` 与 `rows` 两个二维数组，元素是行内节点数组。

示例：

```js
MDT.parse('## 标题');
```

```json
{
  "type": "document",
  "children": [
    {
      "type": "heading",
      "depth": 2,
      "children": [{ "type": "text", "value": "标题" }],
      "line": 1,
      "endLine": 1
    }
  ]
}
```

## 安全规则

渲染器保证：

1. 文本与属性值统一转义 `& < > "`；
2. 链接、图片的 URL 经过协议白名单：`http`、`https`、`mailto`、相对地址；
3. 命中黑名单协议时，链接降级为纯文本，图片降级为 `alt` 文本；
4. 原始 HTML 不解析，一律按文本转义输出。

```js
MDT.toHTML('[x](javascript:alert(1))', { wrapDocument: false });
// <p class="mdt-p">x</p>

MDT.toHTML('<script>alert(1)</script>', { wrapDocument: false });
// <p class="mdt-p">&lt;script&gt;alert(1)&lt;/script&gt;</p>
```

使用约束：只允许把 `MDT.toHTML()` 的返回值写入 `innerHTML`；不要把用户原始 Markdown 直接写入 `innerHTML` / `outerHTML`。

## 语法与 class 对照

| Markdown 语法 | HTML 标签 | class |
| :--- | :--- | :--- |
| `# 标题` | `h1` ~ `h6` | `mdt-h1` ~ `mdt-h6` |
| 标题 + `===` / `---` | `h1` / `h2` | `mdt-h1` / `mdt-h2` |
| 普通段落 | `p` | `mdt-p` |
| `---` | `hr` | `mdt-hr` |
| `> 引用` | `blockquote` | `mdt-quote` |
| `- 项` | `ul` | `mdt-ul` |
| `1. 项` | `ol` | `mdt-ol` |
| 列表项 | `li` | `mdt-li` |
| `- [x] 任务` | `ul` / `li` / `input` | `mdt-task-list` / `mdt-task` / `mdt-task-checkbox` |
| 表格 | `table` / `tr` / `th` / `td` | `mdt-table` / `mdt-tr` / `mdt-th` / `mdt-td` |
| 表格对齐 | `th` / `td` | `mdt-align-left` 等 |
| 围栏代码 | `pre` > `code` | `mdt-pre` / `mdt-code` / `mdt-lang-<info>` |
| 缩进代码 | `pre` > `code` | `mdt-pre` / `mdt-code` |
| `[x]: /url "t"` | 不输出 | — |
| `**粗体**` | `strong` | `mdt-strong` |
| `*斜体*` | `em` | `mdt-em` |
| `~~删除~~` | `del` | `mdt-del` |
| `` `代码` `` | `code` | `mdt-code` |
| `[文本](/url)` | `a` | `mdt-a` |
| `![alt](/img)` | `img` | `mdt-img` |
| `https://x` / `<a@b.com>` | `a` | `mdt-a` |
| 行尾两空格 / 反斜杠 | `br` | 无 |
| 普通换行 | 换行符 | 无 |
| `&amp;` | 文本 | 无 |
| 整篇文档 | `div` | `mdt-doc` |

## 自定义样式

### 单次覆盖

```js
MDT.toHTML('**x**', {
    tags: { strong: 'b' },
    classes: { strong: 'mdt-bold' },
});
// <div class="mdt-doc">
// <p class="mdt-p"><b class="mdt-bold">x</b></p>
// </div>
```

### 修改全局默认值

```js
MDT.renderer.defaults.classes.paragraph = 'mdt-lead';

MDT.toHTML('文本');
// 之后的调用都会使用 mdt-lead
```

### 局部渲染器

```js
const r = MDT.renderer.create({ classes: { paragraph: 'mdt-lead' } });

r.block(MDT.parse('文本').children[0]);
// <p class="mdt-lead">文本</p>

r.inlines(MDT.parseInlines('**x**'));
// <strong class="mdt-strong">x</strong>
```

`MDT.renderer.create()` 返回三个方法：`document(node)`、`block(node)`、`inlines(nodes)`，都绑定同一个渲染配置。

### 直接使用 Renderer

```js
const renderer = new MDT.Renderer({ wrapDocument: false });

renderer.render(ast);
renderer.renderBlock(ast.children[0]);
renderer.renderInlines(ast.children[0].children);
```

静态工具：`MDT.Renderer.escapeHtml()`、`MDT.Renderer.sanitizeUrl()`、`MDT.Renderer.classAttr()`、`MDT.Renderer.firstWord()`、`MDT.Renderer.plainText()`。

## 调试

```js
MDT.debug.print('> a');    // 打印 token 流
MDT.debug.ast('> a');      // 打印 AST JSON
MDT.debug.html('> a');     // 打印 HTML
```

三个方法在打印的同时都会返回对应结果，便于继续处理。

## 常用示例

### 渲染片段

```js
MDT.toHTML('这是 **加粗**', { wrapDocument: false });
```

### 先拿 AST 再渲染

```js
const ast = MDT.parse(source);
const html = MDT.render(ast, { wrapDocument: false });
```

### 自定义段落标签与样式

```js
MDT.toHTML('注意', {
    tags: { paragraph: 'div' },
    classes: { paragraph: 'mdt-note' },
});
```

### 收集所有链接

```js
const links = [];

MDT.walk(MDT.parse(source), function (node) {
    if (node.type === 'link') links.push(node.dest);
});
```

### 挂载到页面

```js
const el = document.querySelector('.mdt-preview');
el.innerHTML = MDT.toHTML(source);
```

## 已知限制

- 原始 HTML 不解析，统一按文本转义
- 命名实体只支持 `amp`、`lt`、`gt`、`quot`、`apos`、`nbsp` 与数字实体
- URL 协议白名单为 `http`、`https`、`mailto` 与相对地址
- 容器嵌套上限 100 层，超出部分退化为普通文本
- 表格单元格内的行内解析不接收引用定义，`[x][ref]` 不会变成链接
- 自动链接边界按 GFM，中文标点后不识别，需要空格分隔
- 列表松紧判定、嵌套边界为近似实现
- 没有代码高亮、目录锚点、数学公式、脚注

## 版本

- `MDT.version`：`'1.0.0'`
