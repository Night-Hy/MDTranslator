# MDT · mdt.js 使用说明

`mdt.js` 是一个浏览器端 Markdown 解析器，把 Markdown 文本转换为 HTML 字符串。内部按 **Lexer → Parser → AST → Renderer** 分层，遵循 CommonMark 核心规范，并支持部分 GFM 扩展（表格、任务列表、删除线、自动链接）。

- 单文件、无依赖、无构建，原生 JavaScript（ES2020）
- 只输出字符串，不自动操作 DOM
- 对外通过 `MDT` 对象提供全部能力
- 支持浏览器全局、CommonJS、AMD 三种加载方式

## 目录

- [MDT · mdt.js 使用说明](#mdt--mdtjs-使用说明)
  - [目录](#目录)
  - [加载](#加载)
    - [浏览器](#浏览器)
    - [Node.js](#nodejs)
    - [AMD](#amd)
  - [快速开始](#快速开始)
  - [API 总览](#api-总览)
    - [分步执行](#分步执行)
    - [单独解析行内](#单独解析行内)
    - [遍历 AST](#遍历-ast)
    - [MDT.Util](#mdtutil)
  - [渲染配置](#渲染配置)
  - [标题锚点](#标题锚点)
  - [目录 TOC](#目录-toc)
  - [外链选项](#外链选项)
  - [图片增强](#图片增强)
  - [实体扩展](#实体扩展)
  - [URL 编码](#url-编码)
  - [自定义容器](#自定义容器)
    - [渲染结果](#渲染结果)
    - [注册自定义容器](#注册自定义容器)
    - [raw 内容与组件占位](#raw-内容与组件占位)
  - [AST 结构](#ast-结构)
  - [安全规则](#安全规则)
  - [自定义样式](#自定义样式)
    - [单次覆盖](#单次覆盖)
    - [修改全局默认值](#修改全局默认值)
    - [局部渲染器](#局部渲染器)
    - [直接使用 Renderer](#直接使用-renderer)
  - [调试](#调试)
  - [常用示例](#常用示例)
    - [渲染片段](#渲染片段)
    - [先拿 AST 再渲染](#先拿-ast-再渲染)
    - [生成带目录的文档](#生成带目录的文档)
    - [表格内的链接也能被收集](#表格内的链接也能被收集)
    - [注册实体](#注册实体)
    - [挂载到页面](#挂载到页面)
  - [已知限制](#已知限制)
  - [版本](#版本)

## 加载

### 浏览器

```html
<script src="mdt.js"></script>
<script>
  console.log(MDT.toHTML('# Hello'));
</script>
```

`mdt.js` 只向全局暴露一个 `MDT` 对象。

### Node.js

```js
const MDT = require('./mdt.js');

console.log(MDT.toHTML('# Hello'));
```

也可以用 `vm` 直接求值（适合测试脚本）：

```js
const fs = require('fs');
const vm = require('vm');

vm.runInThisContext(fs.readFileSync('mdt.js', 'utf8'));
console.log(MDT.toHTML('# Hello'));
```

### AMD

```js
define(['./mdt'], function (MDT) {
    console.log(MDT.toHTML('# Hello'));
});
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

渲染结果经过转义与 URL 协议过滤、编码，可安全挂到页面上：

```js
const el = document.getElementById('MDT_output');
el.innerHTML = MDT.toHTML(markdown);
```

## API 总览

| 成员 | 说明 | 返回值 |
| :--- | :--- | :--- |
| `MDT.version` | 版本号 | `'1.1.0'` |
| `MDT.toHTML(markdown, options)` | 解析并渲染 | HTML 字符串 |
| `MDT.parse(markdown)` | 只解析 | document 节点 |
| `MDT.render(ast, options)` | 渲染已有 AST | HTML 字符串 |
| `MDT.parseInlines(text, refs)` | 单独解析行内文本 | 行内节点数组 |
| `MDT.walk(node, visit)` | 深度优先遍历 AST（含表格单元格） | 无 |
| `MDT.registerContainer(name, options)` | 注册自定义容器 | 容器配置 |
| `MDT.getContainer(name)` | 获取某个容器配置 | 配置对象或 `null` |
| `MDT.getContainers()` | 获取容器配置副本 | 对象 |
| `MDT.registerEntity(name, value)` | 注册单个命名实体 | `Util` |
| `MDT.registerEntities(map)` | 批量注册命名实体 | `Util` |
| `MDT.getEntities()` | 获取当前实体表（副本） | 对象 |
| `MDT.toc(ast, options)` | 生成目录树数据 | 数组 |
| `MDT.tocHTML(ast, options)` | 生成目录导航 HTML | 字符串 |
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

### 分步执行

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

### 单独解析行内

```js
MDT.parseInlines('**x**');
// [ { type: 'strong', children: [ { type: 'text', value: 'x' } ] } ]
```

### 遍历 AST

```js
const links = [];

MDT.walk(MDT.parse(source), function (node) {
    if (node.type === 'link') links.push(node.dest);
});
```

`walk` 会进入 `children`，也会进入 `table` 节点的 `header` / `rows` 单元格数组。

### MDT.Util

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
| `Util.registerEntity(name, value)` | 注册命名实体 |
| `Util.registerEntities(map)` | 批量注册命名实体 |
| `Util.getEntities()` | 获取实体表副本 |

## 渲染配置

`options` 字段（均可省略）：

| 字段 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `wrapDocument` | `true` | 是否包一层 `<div class="mdt-doc">` |
| `softbreak` | `"\n"` | 软换行输出 |
| `hardbreak` | `"<br />\n"` | 硬换行输出 |
| `headingId` | `false` | 标题 id：`false` / `true` / 自定义函数 |
| `linkTarget` | `""` | 外链 `target`，如 `"_blank"` |
| `imageLoading` | `""` | 图片 `loading`，如 `"lazy"` |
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
| 目录容器 | `mdt-toc` |
| 目录列表 | `mdt-toc-list` |
| 目录项 | `mdt-toc-item` |
| 目录链接 | `mdt-toc-link` |
| 容器（默认） | `mdt-admonition` + `mdt-admonition-<name>` |
| 容器标题 | `mdt-admonition-title` |
| raw 容器内容 | `mdt-container-raw` |

## 标题锚点

默认不生成 `id`。开启后，标题 id 按文档顺序生成：

```js
MDT.toHTML('## 功能\n\n### 安装', {
    wrapDocument: false,
    headingId: true,
});
```

```html
<h2 id="MDT_heading-1" class="mdt-h2">功能</h2>
<h3 id="MDT_heading-2" class="mdt-h3">安装</h3>
```

也可以传入自定义函数，参数依次为 `(text, depth, index)`：

```js
MDT.toHTML('## 功能', {
    headingId: function (text, depth, index) {
        return 'MDT_section-' + index;
    },
});
// <h2 id="MDT_section-1" class="mdt-h2">功能</h2>
```

注意：

- `text` 是标题的行内纯文本（强调、代码等会被摊平）；
- 自定义函数返回空字符串时不生成 id；
- id 的唯一性由调用方保证，默认的 `MDT_heading-N` 是唯一的；
- 同一渲染器实例若多次调用 `renderDocument()`，计数会在每次开始时重置。

## 目录 TOC

TOC 从 AST 提取所有标题，生成目录树；配合 `headingId` 可以生成可跳转的目录。

```js
const source = '# 指南\n\n## 安装\n\n### 依赖\n\n## 用法';
const ast = MDT.parse(source);

MDT.toc(ast, { headingId: true });
// [
//   {
//     depth: 1, text: '指南', id: 'MDT_heading-1',
//     children: [
//       { depth: 2, text: '安装', id: 'MDT_heading-2', children: [
//           { depth: 3, text: '依赖', id: 'MDT_heading-3', children: [] }
//       ] },
//       { depth: 2, text: '用法', id: 'MDT_heading-4', children: [] }
//     ]
//   }
// ]
```

每个目录项包含 `depth`、`text`、`id`、`children`。层级更深的标题成为上一项的子项；同级或更浅则回到上层。

渲染成 HTML：

```js
const html = MDT.toHTML(source, { headingId: true });
const nav = MDT.tocHTML(ast, { headingId: true });
```

```html
<nav class="mdt-toc">
<ul class="mdt-toc-list">
<li class="mdt-toc-item">
  <a class="mdt-toc-link" href="#MDT_heading-1">指南</a>
  <ul class="mdt-toc-list">
    ...
  </ul>
</li>
</ul>
</nav>
```

两个要点：

1. **一致性**：正文的 `toHTML` 和 `tocHTML` 必须使用相同的 `headingId` 配置（`true` 或同一个函数），否则 `href="#..."` 会指向不存在的 id；
2. **没有标题 id 时**：`toc` 仍返回树，`tocHTML` 会把每项渲染成 `<span class="mdt-toc-link">` 而不是 `<a>`。

`toc` 只收集块级 heading 节点（包括引用块、列表项内的标题），按文档顺序遍历。

## 外链选项

设置 `linkTarget` 后，`http://` 和 `https://` 开头的链接会带上 `target` 和 `rel`：

```js
MDT.toHTML('[x](https://a.com)', { wrapDocument: false, linkTarget: '_blank' });
// <p class="mdt-p"><a class="mdt-a" href="https://a.com" target="_blank" rel="noopener noreferrer">x</a></p>
```

相对链接不会加：

```js
MDT.toHTML('[x](/local)', { wrapDocument: false, linkTarget: '_blank' });
// <p class="mdt-p"><a class="mdt-a" href="/local">x</a></p>
```

`rel` 固定为 `noopener noreferrer`，避免新窗口页能访问 `window.opener`。

## 图片增强

`imageLoading` 会作为 `<img>` 的 `loading` 属性输出：

```js
MDT.toHTML('![a](/i.png)', { wrapDocument: false, imageLoading: 'lazy' });
// <p class="mdt-p"><img class="mdt-img" src="/i.png" alt="a" loading="lazy" /></p>
```

不传时不输出 `loading` 属性，保持原行为。

## 实体扩展

默认只支持 `amp`、`lt`、`gt`、`quot`、`apos`、`nbsp` 与数字实体。可以按需注册更多命名实体：

```js
MDT.registerEntity('copy', '©');

MDT.registerEntities({
    hellip: '…',
    mdash: '—',
    ldquo: '“',
    rdquo: '”',
});

MDT.toHTML('&copy; &hellip; &mdash;'); // <p class="mdt-p">© … —</p>
```

| 方法 | 说明 |
| :--- | :--- |
| `MDT.registerEntity(name, value)` | 注册单个实体；名字须为字母开头、2~32 位字母数字 |
| `MDT.registerEntities(map)` | 批量注册对象中的所有键值 |
| `MDT.getEntities()` | 返回当前实体表的**副本**，修改副本不影响全局 |

注意：

- 注册是**全局**的，会影响之后所有解析；
- 实体值在输出时仍会被转义，即使值里包含 `<`、`&` 也不会造成注入；
- 数字实体（`&#65;`、`&#x41;`）无需注册，始终支持。

## URL 编码

渲染器会在输出 `href` / `src` 前做两件事：

1. **协议白名单**：只允许 `http`、`https`、`mailto` 和无协议的相对地址；
2. **最小 percent-encode**：编码空格、非 ASCII、非法字符；保留已有合法的 `%XX`；孤立的 `%` 编码为 `%25`。

```js
MDT.toHTML('[x](</a b/中>)', { wrapDocument: false });
// href="/a%20b/%E4%B8%AD"

MDT.toHTML('[x](/a?b=1&c=2)', { wrapDocument: false });
// href="/a?b=1&amp;c=2"   （& 保留，随属性转义）
```

相关静态方法：

- `MDT.Renderer.sanitizeUrl(url)`：协议检查 + 编码，返回 `string | null`；
- `MDT.Renderer.encodeUrl(url)`：只做 percent-encode。

## 自定义容器

容器是一个可以放入普通 Markdown 块的包裹块，使用 `:::` 开头和结尾：

```md
::: note 注意
容器内容支持 **Markdown**。

- 列表项
- 第二个列表项
:::
```

不写标题时使用容器的默认标题；也可以写 `::: note 自定义标题`。

默认只内置两个容器：

| 名称 | 默认标题 | 说明 |
| :--- | :--- | :--- |
| `note` | 注意 | 输出 `<div class="mdt-admonition mdt-admonition-note">` |
| `details` | 展开 | 输出 `<details>` + `<summary>` |

```md
::: details 展开
折叠内容
:::
```

容器支持嵌套，结束标记按冒号长度匹配；例如外层用 `::::`、内层用 `:::`：

```md
:::: note 外层
::: details 内层
嵌套内容
:::
::::
```

### 渲染结果

`note`：

```html
<div class="mdt-admonition mdt-admonition-note">
<div class="mdt-admonition-title">注意</div>
<p class="mdt-p">容器内容支持 <strong class="mdt-strong">Markdown</strong>。</p>
</div>
```

`details`：

```html
<details class="mdt-admonition mdt-admonition-details">
<summary class="mdt-admonition-title">展开</summary>
<p class="mdt-p">折叠内容</p>
</details>
```

### 注册自定义容器

```js
MDT.registerContainer('tip', {
    title: '提示',
});

MDT.toHTML('::: tip 小提示\n内容\n:::', { wrapDocument: false });
// <div class="mdt-admonition mdt-admonition-tip">
// <div class="mdt-admonition-title">小提示</div>
// <p class="mdt-p">内容</p>
// </div>
```

配置字段：

| 字段 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `title` | `''` | 未写标题时使用的默认标题 |
| `tag` | `'div'` | 外层标签：`div` 或 `details` |
| `contentMode` | `'markdown'` | `markdown` 正常解析；`raw` 保留原文 |
| `baseClass` | `'mdt-admonition'` | 外层基础 class |
| `className` | `'mdt-admonition-' + name` | 外层容器 class |
| `titleTag` | `div`；`details` 时为 `summary` | 标题标签 |
| `titleClass` | `'mdt-admonition-title'` | 标题 class |
| `open` | `false` | `details` 是否默认展开 |
| `render` | `null` | 自定义渲染函数 `(node, renderer) => string` |

约束：

- 容器名必须字母开头，只含字母、数字和连字符；
- class 必须以 `mdt-` 开头，只含小写字母、数字和连字符；
- `titleTag` 只支持 `div` 和 `summary`；
- 未注册的容器名称会按普通段落处理；
- 标题是纯文本，输出时会转义。

### raw 内容与组件占位

`contentMode: 'raw'` 不解析容器内部 Markdown，原文保存在节点 `content` 中，适合交给外部组件处理。默认渲染为：

```html
<pre class="mdt-container-raw">原始内容</pre>
```

也可以提供 `render` 回调生成组件占位：

```js
MDT.registerContainer('vue', {
    contentMode: 'raw',
    render: function (node) {
        return '<div class="mdt-vue" data-mdt-component="' +
            MDT.Renderer.escapeHtml(node.title) +
            '" data-mdt-props="' +
            MDT.Renderer.escapeHtml(node.content) +
            '"></div>';
    },
});
```

```md
::: vue Counter
count: 1
:::
```

输出：

```html
<div class="mdt-vue" data-mdt-component="Counter" data-mdt-props="count: 1"></div>
```

Vue / React 组件由宿主页面在挂载 HTML 后查找这些占位节点再执行；`mdt.js` 本身不执行组件。注意 `render` 回调属于可信代码，返回的 HTML 不经过二次转义，回调内需要自行对属性值调用 `MDT.Renderer.escapeHtml()`。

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
| `container` | `name`、`title`、`contentMode`、`content`、`children` |

行内节点：`text`、`code`、`softbreak`、`hardbreak`、`emphasis`、`strong`、`delete`、`link`、`image`。

说明：

- `codeBlock.literal` 以 `\n` 结尾（空代码块除外），渲染时不要再补换行；
- `list.tight` 为 `true` 时，列表项内的段落不包 `<p>`；
- `table` 不使用 `children`，而是 `header` 与 `rows` 两个二维数组，元素是行内节点数组；
- `MDT.walk` 会同时遍历 `children`、`table.header`、`table.rows`。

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

全局默认值是共享对象，修改后对所有后续调用生效；只想局部修改时用 `create()`。

### 局部渲染器

```js
const r = MDT.renderer.create({ classes: { paragraph: 'mdt-lead' } });

r.block(MDT.parse('文本').children[0]);
// <p class="mdt-lead">文本</p>

r.inlines(MDT.parseInlines('**x**'));
// <strong class="mdt-strong">x</strong>
```

`MDT.renderer.create()` 返回三个方法：`document(node)`、`block(node)`、`inlines(nodes)`。

### 直接使用 Renderer

```js
const renderer = new MDT.Renderer({ wrapDocument: false });

renderer.render(ast);
renderer.renderBlock(ast.children[0]);
renderer.renderInlines(ast.children[0].children);
```

静态工具：`escapeHtml()`、`sanitizeUrl()`、`encodeUrl()`、`classAttr()`、`firstWord()`、`plainText()`、`headingIdFor()`、`mergeOptions()`。

## 调试

```js
MDT.debug.print('> a');    // 打印 token 流
MDT.debug.ast('> a');      // 打印 AST JSON
MDT.debug.html('> a');     // 打印 HTML
```

三个方法在打印的同时都会返回对应结果。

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

### 生成带目录的文档

```js
const source = '## 一\n\n### 一的子节\n\n## 二';
const ast = MDT.parse(source);
const toc = MDT.tocHTML(ast, { headingId: true });
const body = MDT.toHTML(source, { headingId: true });

const page = '<div class="mdt-layout">' + toc + body + '</div>';
```

### 表格内的链接也能被收集

```js
const links = [];

MDT.walk(MDT.parse('| a |\n| - |\n| [x](/u) |'), function (node) {
    if (node.type === 'link') links.push(node.dest);
});
// links: ['/u']
```

### 注册实体

```js
MDT.registerEntities({ copy: '©', hellip: '…' });
MDT.toHTML('&copy; &hellip;'); // <p class="mdt-p">© …</p>
```

### 挂载到页面

```js
const el = document.querySelector('.mdt-preview');
el.innerHTML = MDT.toHTML(source);
```

## 已知限制

- 原始 HTML 不解析，统一按文本转义
- 命名实体默认只支持 6 个，可通过 `registerEntity(s)` 扩展
- URL 协议白名单为 `http`、`https`、`mailto` 与相对地址
- 容器嵌套上限 100 层，超出部分退化为普通文本
- 自动链接边界按 GFM，中文标点后不识别，需要空格分隔
- 列表松紧判定、嵌套边界为近似实现
- 自定义 `headingId` 不保证唯一，重复时由调用方负责
- 表格体行可以不含竖线（按 GFM 规则，普通文本行也可进入表格）
- 自定义容器必须先用 `registerContainer()` 注册，默认只内置 `note` 和 `details`
- 容器的 `render` 回调返回 HTML 不经过二次转义，应由可信代码生成
- 没有脚注、代码高亮、数学公式

## 版本

- `MDT.version`：`'1.2.0'`
