/*
 * Gộp hóa đơn HTML → một file, mỗi hóa đơn một trang A4.
 * Chạy hoàn toàn phía trình duyệt, không gửi dữ liệu đi đâu.
 *
 * Cách hoạt động:
 *  1. Đọc mọi file người dùng chọn. File .html/.htm là hóa đơn, các file khác
 *     (ảnh, css, font) là tài nguyên để nhúng vào.
 *  2. Mỗi hóa đơn: lấy <body>, gom <style>/<link> CSS, thêm tiền tố #inv-N vào
 *     mọi selector để CSS của hóa đơn này không ảnh hưởng hóa đơn khác.
 *     Ảnh và url() tương đối được chuyển thành data URI.
 *  3. Mỗi hóa đơn đặt trong một khung 210×297mm, ngắt trang sau mỗi khung.
 *  4. Nếu bật "vừa 1 trang": đo kích thước thực của từng hóa đơn trong khung
 *     xem trước rồi thu nhỏ (CSS zoom) hóa đơn nào vượt khổ A4.
 */
(() => {
  'use strict';

  const A4_W = 210; // mm
  const A4_H = 297; // mm
  const HTML_RE = /\.(html?|xhtml)$/i;

  /** @type {{id:number, path:string, name:string, file:File}[]} */
  let invoices = [];
  /** Tài nguyên đi kèm: đường dẫn (chữ thường) → File */
  let assets = new Map();
  let nextId = 1;
  let mergedHtml = '';
  let previewUrl = null;

  const $ = (id) => document.getElementById(id);
  const ui = {
    dropzone: $('dropzone'),
    pickFolder: $('pickFolder'),
    pickFiles: $('pickFiles'),
    list: $('fileList'),
    count: $('count'),
    emptyHint: $('emptyHint'),
    sortAsc: $('sortAsc'),
    sortDesc: $('sortDesc'),
    clearAll: $('clearAll'),
    margin: $('optMargin'),
    fit: $('optFit'),
    split: $('optSplit'),
    duplex: $('optDuplex'),
    name: $('optName'),
    merge: $('btnMerge'),
    download: $('btnDownload'),
    print: $('btnPrint'),
    status: $('status'),
    frame: $('previewFrame'),
    previewEmpty: $('previewEmpty'),
    pageInfo: $('pageInfo'),
  };

  const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });

  // ---------------------------------------------------------------------------
  // Nhận file
  // ---------------------------------------------------------------------------

  function addFiles(entries) {
    // entries: [{file, path}]
    let added = 0;
    const newInvoices = [];
    for (const { file, path } of entries) {
      const clean = normalizePath(path || file.name);
      if (clean.split('/').some((seg) => seg.startsWith('.') || seg === '__MACOSX')) continue;
      if (HTML_RE.test(clean)) {
        if (invoices.some((inv) => inv.path === clean)) continue;
        newInvoices.push({ id: nextId++, path: clean, name: clean.split('/').pop(), file });
        added++;
      } else {
        assets.set(clean.toLowerCase(), file);
      }
    }
    newInvoices.sort((a, b) => collator.compare(a.path, b.path));
    invoices = invoices.concat(newInvoices);
    renderList();
    invalidate();
    setStatus(added ? `Đã thêm ${added} hóa đơn.` : 'Không tìm thấy file .html mới nào.', !added);
  }

  ui.pickFolder.addEventListener('change', (e) => {
    addFiles([...e.target.files].map((file) => ({ file, path: file.webkitRelativePath || file.name })));
    e.target.value = '';
  });
  ui.pickFiles.addEventListener('change', (e) => {
    addFiles([...e.target.files].map((file) => ({ file, path: file.name })));
    e.target.value = '';
  });

  ['dragenter', 'dragover'].forEach((t) =>
    ui.dropzone.addEventListener(t, (e) => {
      e.preventDefault();
      ui.dropzone.classList.add('over');
    })
  );
  ['dragleave', 'drop'].forEach((t) =>
    ui.dropzone.addEventListener(t, () => ui.dropzone.classList.remove('over'))
  );
  ui.dropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    const items = [...(e.dataTransfer.items || [])];
    const roots = items.map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);
    if (roots.length) {
      setStatus('Đang đọc thư mục…');
      const out = [];
      for (const entry of roots) await walkEntry(entry, out);
      addFiles(out);
    } else {
      addFiles([...e.dataTransfer.files].map((file) => ({ file, path: file.name })));
    }
  });
  // Chặn trình duyệt mở file khi thả lệch ra ngoài vùng thả
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  async function walkEntry(entry, out) {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ file, path: entry.fullPath.replace(/^\//, '') });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      // readEntries trả về theo từng đợt, phải gọi đến khi rỗng
      for (;;) {
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const child of batch) await walkEntry(child, out);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Danh sách & thứ tự
  // ---------------------------------------------------------------------------

  function renderList() {
    ui.list.innerHTML = '';
    invoices.forEach((inv, i) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = inv.path;
      name.title = inv.path;
      if (inv.pageCount > 1) {
        const badge = document.createElement('span');
        badge.className = 'pages';
        badge.textContent = `${inv.pageCount} trang`;
        badge.title = 'Hóa đơn này có nhiều trang';
        name.append(' ', badge);
      }
      const tools = document.createElement('span');
      tools.className = 'tools';
      tools.append(
        toolBtn('↑', 'Lên', () => move(i, -1), i === 0),
        toolBtn('↓', 'Xuống', () => move(i, 1), i === invoices.length - 1),
        toolBtn('✕', 'Bỏ', () => removeAt(i), false, 'del')
      );
      li.append(name, tools);
      ui.list.append(li);
    });
    ui.count.textContent = invoices.length;
    ui.emptyHint.hidden = invoices.length > 0;
    ui.merge.disabled = invoices.length === 0;
  }

  function toolBtn(label, title, onClick, disabled, cls) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = title;
    b.disabled = disabled;
    if (disabled) b.style.visibility = 'hidden';
    if (cls) b.className = cls;
    b.addEventListener('click', onClick);
    return b;
  }

  function move(i, d) {
    const j = i + d;
    if (j < 0 || j >= invoices.length) return;
    [invoices[i], invoices[j]] = [invoices[j], invoices[i]];
    renderList();
    invalidate();
  }
  function removeAt(i) {
    invoices.splice(i, 1);
    renderList();
    invalidate();
  }

  ui.sortAsc.addEventListener('click', () => {
    invoices.sort((a, b) => collator.compare(a.path, b.path));
    renderList();
    invalidate();
  });
  ui.sortDesc.addEventListener('click', () => {
    invoices.sort((a, b) => collator.compare(b.path, a.path));
    renderList();
    invalidate();
  });
  ui.clearAll.addEventListener('click', () => {
    invoices = [];
    assets = new Map();
    renderList();
    invalidate();
    clearPreview();
    setStatus('');
  });
  [ui.margin, ui.fit, ui.duplex].forEach((el) => el.addEventListener('change', invalidate));
  ui.split.addEventListener('change', () => {
    invoices.forEach((inv) => delete inv.pageCount);
    renderList();
    invalidate();
  });

  /** Có thay đổi → bản gộp cũ không còn đúng */
  function invalidate() {
    if (!mergedHtml) return;
    mergedHtml = '';
    ui.download.disabled = true;
    ui.print.disabled = true;
    ui.merge.textContent = 'Gộp lại & xem trước';
  }

  function setStatus(msg, isError) {
    ui.status.textContent = msg;
    ui.status.classList.toggle('error', !!isError);
  }

  // ---------------------------------------------------------------------------
  // Đọc file
  // ---------------------------------------------------------------------------

  async function readHtmlText(file) {
    const buf = await file.arrayBuffer();
    let text = new TextDecoder('utf-8').decode(buf);
    // Bỏ BOM
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const m = /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i.exec(text.slice(0, 4096));
    const label = m && m[1].toLowerCase();
    if (label && label !== 'utf-8' && label !== 'utf8') {
      try {
        text = new TextDecoder(label).decode(buf);
      } catch (_) {
        /* bảng mã lạ → giữ UTF-8 */
      }
    }
    return text;
  }

  const dataUriCache = new Map();
  function fileToDataUri(file) {
    if (!dataUriCache.has(file)) {
      dataUriCache.set(
        file,
        new Promise((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(r.result);
          r.onerror = () => rej(r.error);
          r.readAsDataURL(file);
        })
      );
    }
    return dataUriCache.get(file);
  }

  function normalizePath(p) {
    const out = [];
    for (const seg of p.replace(/\\/g, '/').split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') out.pop();
      else out.push(seg);
    }
    return out.join('/');
  }

  /** Giải đường dẫn tương đối `ref` từ file `basePath` → File trong assets, hoặc null */
  function findAsset(basePath, ref) {
    if (!ref) return null;
    ref = ref.trim();
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref)) return null; // http:, data:, //cdn, #id
    let clean = ref.split(/[?#]/)[0];
    try {
      clean = decodeURIComponent(clean);
    } catch (_) {
      /* giữ nguyên */
    }
    const dir = basePath.includes('/') ? basePath.slice(0, basePath.lastIndexOf('/') + 1) : '';
    const candidates = clean.startsWith('/')
      ? [normalizePath(clean)]
      : [normalizePath(dir + clean), normalizePath(clean)];
    for (const c of candidates) {
      const f = assets.get(c.toLowerCase());
      if (f) return f;
    }
    // Thử khớp theo đuôi đường dẫn (khi người dùng chọn thư mục con)
    const tail = '/' + normalizePath(clean).toLowerCase();
    for (const [k, f] of assets) if (('/' + k).endsWith(tail)) return f;
    return null;
  }

  async function replaceAsync(str, re, fn) {
    const jobs = [];
    str.replace(re, (...args) => {
      jobs.push(fn(...args));
      return '';
    });
    const results = await Promise.all(jobs);
    let i = 0;
    return str.replace(re, () => results[i++]);
  }

  const CSS_URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;

  /** Đổi url(...) tương đối trong CSS thành data URI */
  function inlineCssUrls(css, basePath) {
    return replaceAsync(css, CSS_URL_RE, async (whole, q, ref) => {
      const f = findAsset(basePath, ref);
      if (!f) return whole;
      return `url("${await fileToDataUri(f)}")`;
    });
  }

  // ---------------------------------------------------------------------------
  // Cô lập CSS của từng hóa đơn
  // ---------------------------------------------------------------------------

  /** Tách danh sách selector theo dấu phẩy ở cấp ngoài cùng */
  function splitSelectors(sel) {
    const parts = [];
    let depth = 0;
    let quote = '';
    let cur = '';
    for (const ch of sel) {
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '(' || ch === '[') depth++;
      else if (ch === ')' || ch === ']') depth--;
      else if (ch === ',' && depth === 0) {
        parts.push(cur.trim());
        cur = '';
        continue;
      }
      cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts;
  }

  function scopeSelector(sel, scope) {
    return splitSelectors(sel)
      .map((s) => {
        // html / :root / html body … → gốc của hóa đơn
        let rest = s.replace(/^(?::root|html)(?![\w-])/i, '\u0000').trim();
        if (rest.startsWith('\u0000')) {
          rest = rest.slice(1).replace(/^\s*>?\s*/, '');
          if (!rest) return scope;
          if (/^body(?![\w-])/i.test(rest)) return scope + rest.slice(4);
          return `${scope} ${rest}`;
        }
        if (/^body(?![\w-])/i.test(rest)) return scope + rest.slice(4);
        // Selector đơn (vd .lop-cua-body) có thể nhắm vào chính <body> gốc
        if (!/[\s>+~]/.test(rest) && !rest.startsWith(':')) {
          return `${scope} ${rest}, ${scope}:is(${rest})`;
        }
        return `${scope} ${rest}`;
      })
      .join(', ');
  }

  function scopeRules(rules, scope) {
    let out = '';
    for (const rule of rules) {
      if (rule.type === CSSRule.STYLE_RULE) {
        const sel = rule.selectorText;
        const text = rule.cssText;
        const body = text.startsWith(sel) ? text.slice(sel.length) : text.slice(text.indexOf('{'));
        out += scopeSelector(sel, scope) + ' ' + body + '\n';
      } else if (rule.type === CSSRule.PAGE_RULE || rule.type === CSSRule.IMPORT_RULE) {
        // @page do công cụ quản lý; @import không hỗ trợ ở đây
      } else if (rule.cssRules && rule.type !== CSSRule.KEYFRAMES_RULE) {
        // @media, @supports, @container, @layer {…}
        const head = rule.cssText.slice(0, rule.cssText.indexOf('{'));
        out += `${head}{\n${scopeRules(rule.cssRules, scope)}}\n`;
      } else {
        out += rule.cssText + '\n'; // @font-face, @keyframes, …
      }
    }
    return out;
  }

  function scopeCss(css, scope) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      return scopeRules(sheet.cssRules, scope);
    } catch (err) {
      console.warn('Không phân tích được CSS, bỏ qua', err);
      return '';
    }
  }

  // ---------------------------------------------------------------------------
  // Chuẩn bị một hóa đơn
  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // Tách hóa đơn nhiều trang
  // ---------------------------------------------------------------------------
  //
  // Một file .html có thể chứa nhiều trang của cùng một hóa đơn. Nhận biết trang theo thứ tự ưu tiên:
  //  1) Thẻ có class="VATTEMP" (VNPT): MỖI thẻ VATTEMP là đầu một trang mới, kể cả khi các thẻ
  //     bị lồng vào nhau (file XHTML có <div ... /> khiến trình duyệt mở thẻ mà không đóng).
  //  2) Khung trang quen thuộc khác (.pagecurrent, .invoice-page, …) – cần từ 2 khung trở lên.
  //  3) Dấu ngắt trang trong CSS (kể cả trong @media print) hoặc thuộc tính style:
  //     page-break-before/after: always, break-before/after: page, …
  // Nội dung được cắt bằng Range.cloneContents(): các phần tử cha bị cắt ngang được nhân bản kèm
  // class/id, nên CSS của hóa đơn vẫn áp dụng đúng trên từng trang.

  const VATTEMP_SELECTOR = '[class~="VATTEMP" i]';
  const PAGE_CONTAINER_SELECTORS = [
    '.pagecurrent',
    '.invoice-page',
    '.page-a4',
    '.a4-page',
    '.page',
  ];
  const BREAK_VALUE_RE = /^\s*(always|page|left|right|recto|verso)\s*$/i;
  const INLINE_BREAK_RE = /(?:page-)?break-(before|after)\s*:\s*(?:always|page|left|right|recto|verso)\b/gi;

  /** Bỏ các phần tử nằm lọt trong phần tử khác cùng danh sách */
  function topLevelOnly(list) {
    return list.filter((el) => !list.some((other) => other !== el && other.contains(el)));
  }

  function findPageContainers(body) {
    // VATTEMP: lấy tất cả theo thứ tự xuất hiện, không bỏ thẻ lồng nhau
    const vat = [...body.querySelectorAll(VATTEMP_SELECTOR)];
    if (vat.length >= 2) return vat;
    if (vat.length === 1) return null; // hóa đơn VNPT 1 trang
    for (const sel of PAGE_CONTAINER_SELECTORS) {
      const els = topLevelOnly([...body.querySelectorAll(sel)]);
      if (els.length >= 2) return els;
    }
    return null;
  }

  function collectCssBreaks(rules, body, out) {
    for (const rule of rules) {
      if (rule.type === CSSRule.STYLE_RULE) {
        const st = rule.style;
        const before =
          BREAK_VALUE_RE.test(st.getPropertyValue('break-before')) ||
          BREAK_VALUE_RE.test(st.getPropertyValue('page-break-before'));
        const after =
          BREAK_VALUE_RE.test(st.getPropertyValue('break-after')) ||
          BREAK_VALUE_RE.test(st.getPropertyValue('page-break-after'));
        if (!before && !after) continue;
        let els;
        try {
          els = body.querySelectorAll(rule.selectorText);
        } catch (_) {
          continue; // selector có pseudo-element, … → bỏ qua
        }
        for (const el of els) {
          if (before) out.push({ el, side: 'before' });
          if (after) out.push({ el, side: 'after' });
        }
      } else if (rule.cssRules && rule.type !== CSSRule.KEYFRAMES_RULE) {
        collectCssBreaks(rule.cssRules, body, out); // @media print, @supports, …
      }
    }
  }

  function hasVisibleContent(el) {
    return (
      el.textContent.replace(/[\s\u00a0]+/g, '') !== '' ||
      !!el.querySelector('img, svg, canvas, table, hr, video, object, input, [style*="background" i]')
    );
  }

  /** Trả về mảng HTML, mỗi phần tử là nội dung một trang */
  function splitPages(doc, body, css) {
    const marks = [];
    const containers = findPageContainers(body);
    if (containers) {
      containers.slice(1).forEach((el) => marks.push({ el, side: 'before' }));
      // Trang 2, 3… thường bị script của hóa đơn ẩn đi (chỉ hiện trang đang xem) → hiện lại
      containers.forEach((el) => {
        if (/display\s*:\s*none/i.test(el.getAttribute('style') || '')) el.style.removeProperty('display');
      });
    } else {
      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        collectCssBreaks(sheet.cssRules, body, marks);
      } catch (_) {
        /* CSS lỗi → bỏ qua */
      }
      for (const el of body.querySelectorAll('[style*="break-" i]')) {
        for (const m of (el.getAttribute('style') || '').matchAll(INLINE_BREAK_RE)) {
          marks.push({ el, side: m[1].toLowerCase() });
        }
      }
    }

    const points = [];
    for (const { el, side } of marks) {
      if (el === body || !body.contains(el)) continue;
      const r = doc.createRange();
      if (side === 'before') r.setStartBefore(el);
      else r.setStartAfter(el);
      r.collapse(true);
      points.push(r);
    }
    if (!points.length) return [body.innerHTML];
    points.sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b));

    const end = doc.createRange();
    end.selectNodeContents(body);
    end.collapse(false);

    const pages = [];
    let from = doc.createRange();
    from.setStart(body, 0);
    for (const to of [...points, end]) {
      const r = doc.createRange();
      r.setStart(from.startContainer, from.startOffset);
      r.setEnd(to.startContainer, to.startOffset);
      if (!r.collapsed) {
        const holder = doc.createElement('div');
        holder.append(r.cloneContents());
        if (hasVisibleContent(holder)) pages.push(holder.innerHTML);
      }
      from = to;
    }
    return pages.length ? pages : [body.innerHTML];
  }

  /** Thanh chuyển trang (« 1 2 3 ») do script hóa đơn vẽ ra – vô nghĩa khi in */
  function removePaginationBars(body) {
    for (const el of body.querySelectorAll('[class*="pagination" i]')) {
      if (!el.isConnected) continue;
      const isBar = el.querySelector('#prev, #next, .number') || el.textContent.trim().length < 40;
      if (isBar && !el.querySelector('table')) el.remove();
    }
  }

  const VOID_TAGS = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
  ]);
  const SELF_CLOSING_RE =
    /<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*\/>/g;

  /**
   * Hóa đơn VNPT là XHTML: <div class="x" />, <span ... />, <label /> là thẻ rỗng.
   * Trình duyệt đọc theo luật HTML nên coi đó là thẻ MỞ không đóng → các trang (VATTEMP) bị lồng
   * vào nhau. Viết lại thành <div class="x"></div> để giữ đúng cấu trúc tác giả muốn.
   */
  function fixSelfClosingTags(html) {
    return html.replace(SELF_CLOSING_RE, (whole, tag, attrs) =>
      VOID_TAGS.has(tag.toLowerCase()) ? whole : `<${tag}${attrs}></${tag}>`
    );
  }

  async function prepareInvoice(inv, index, split) {
    const scope = `#inv-${index + 1}`;
    const html = fixSelfClosingTags(await readHtmlText(inv.file));
    const doc = new DOMParser().parseFromString(html, 'text/html');

    // 1. Gom CSS (theo đúng thứ tự xuất hiện)
    const cssChunks = [];
    const externalLinks = [];
    for (const el of doc.querySelectorAll('style, link[rel~="stylesheet" i]')) {
      if (el.tagName === 'STYLE') {
        const media = el.getAttribute('media');
        let css = await inlineCssUrls(el.textContent, inv.path);
        if (media && !/^\s*all\s*$/i.test(media)) css = `@media ${media} {\n${css}\n}`;
        cssChunks.push(css);
      } else {
        const href = el.getAttribute('href');
        const f = findAsset(inv.path, href);
        if (f) {
          const cssPath = normalizePath(
            (inv.path.includes('/') ? inv.path.slice(0, inv.path.lastIndexOf('/') + 1) : '') + href.split(/[?#]/)[0]
          );
          const css = await inlineCssUrls(await f.text(), cssPath);
          const media = el.getAttribute('media');
          cssChunks.push(media && !/^\s*all\s*$/i.test(media) ? `@media ${media} {\n${css}\n}` : css);
        } else if (/^(https?:)?\/\//i.test(href || '')) {
          externalLinks.push(href); // CSS từ CDN: giữ nguyên link
        }
      }
      el.remove();
    }

    const body = doc.body || doc.documentElement;

    // 2. Bỏ thứ có thể chạy code hoặc gây rối khi gộp
    body.querySelectorAll('script, noscript, base, meta, title, link, iframe[src^="javascript:" i]').forEach((el) => el.remove());
    for (const el of body.querySelectorAll('*')) {
      for (const attr of [...el.attributes]) {
        const n = attr.name.toLowerCase();
        if (n.startsWith('on')) el.removeAttribute(attr.name);
        else if ((n === 'href' || n === 'src' || n === 'action') && /^\s*javascript:/i.test(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
    }
    // 3. Nhúng ảnh tương đối
    const imgJobs = [];
    for (const img of body.querySelectorAll('img[src], input[type=image][src], image')) {
      const attr = img.hasAttribute('src') ? 'src' : img.hasAttribute('href') ? 'href' : 'xlink:href';
      const f = findAsset(inv.path, img.getAttribute(attr));
      if (f) imgJobs.push(fileToDataUri(f).then((uri) => img.setAttribute(attr, uri)));
      img.removeAttribute('srcset');
      img.removeAttribute('loading'); // tránh lazy-load làm sai phép đo/in
    }
    for (const el of body.querySelectorAll('[style*="url(" i]')) {
      imgJobs.push(inlineCssUrls(el.getAttribute('style'), inv.path).then((s) => el.setAttribute('style', s)));
    }
    for (const el of body.querySelectorAll('[background]')) {
      const f = findAsset(inv.path, el.getAttribute('background'));
      if (f) imgJobs.push(fileToDataUri(f).then((uri) => el.setAttribute('background', uri)));
    }
    await Promise.all(imgJobs);

    // 4. Thuộc tính của <body> gốc (class, style, …) chuyển sang khung bọc
    const bodyAttrs = [];
    if (doc.body) {
      for (const a of doc.body.attributes) {
        const n = a.name.toLowerCase();
        if (n === 'id' || n.startsWith('on')) continue;
        bodyAttrs.push([a.name, a.value]);
      }
    }

    // 5. Tách trang (nếu hóa đơn có nhiều trang)
    const rawCss = cssChunks.join('\n');
    let pages;
    if (split) {
      removePaginationBars(body);
      pages = splitPages(doc, body, rawCss);
    } else {
      pages = [body.innerHTML];
    }

    return {
      index,
      scope,
      name: inv.path,
      css: scopeCss(rawCss, scope),
      externalLinks,
      bodyAttrs,
      pages,
    };
  }

  // ---------------------------------------------------------------------------
  // Dựng file gộp
  // ---------------------------------------------------------------------------

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  /**
   * Thứ tự các tờ A4 trong file gộp, có chèn trang trắng để in 2 mặt không bị lẫn hóa đơn.
   * Mỗi phần tử: { i, j } = trang j của hóa đơn i, hoặc { blank: true } = trang trắng.
   *
   * mode:
   *  - 'multi': hóa đơn NHIỀU trang chiếm trọn tờ riêng: bắt đầu ở mặt trước (thêm 1 trang trắng
   *             phía trước nếu nó rơi vào mặt sau) và thêm 1 trang trắng ở cuối nếu số trang lẻ.
   *             Hóa đơn 1 trang vẫn in chung tờ với nhau (mặt trước + mặt sau).
   *  - 'all':   mọi hóa đơn có số trang lẻ (kể cả 1 trang) đều thêm trang trắng → mỗi hóa đơn 1 tờ riêng.
   *  - 'none':  không thêm trang trắng.
   */
  function planLayout(parts, mode) {
    const layout = [];
    parts.forEach((p, i) => {
      const n = p.pages.length;
      const ownSheet = mode === 'all' || (mode === 'multi' && n > 1);
      if (ownSheet && layout.length % 2 === 1) layout.push({ blank: true }); // đang ở mặt sau → sang tờ mới
      for (let j = 0; j < n; j++) layout.push({ i, j });
      if (ownSheet && n % 2 === 1) layout.push({ blank: true }); // số trang lẻ → bù trang trắng cuối
    });
    return layout;
  }

  /** Ghi phiên bản công cụ vào file gộp (do version.js cung cấp khi chạy trên web) */
  function generatorTag() {
    const v = window.__appVersionInfo;
    const now = new Date().toISOString();
    return `Gộp hóa đơn HTML${v ? ` – phiên bản ${v.label} (${v.sha})` : ''} – tạo lúc ${now}`;
  }

  function buildMerged(parts, opts, scales, layout) {
    const m = opts.margin;
    const innerW = A4_W - 2 * m;
    const innerH = A4_H - 2 * m;
    const links = [...new Set(parts.flatMap((p) => p.externalLinks))]
      .map((h) => `<link rel="stylesheet" href="${esc(h)}">`)
      .join('\n');

    const base = `
@page { size: A4; margin: 0; }
html, body { margin: 0; padding: 0; }
body { background: #d9dce1; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.mp-page {
  position: relative;
  width: ${A4_W}mm; height: ${A4_H}mm;
  padding: ${m}mm;
  box-sizing: border-box;
  margin: 8mm auto;
  overflow: hidden;
  background: #fff;
  box-shadow: 0 2px 10px rgba(0,0,0,.18);
  break-after: page; page-break-after: always;
  break-inside: avoid; page-break-inside: avoid;
}
.mp-page:last-child { break-after: auto; page-break-after: auto; }
.mp-fit { width: ${innerW}mm; margin: 0 auto; }
.mp-root { display: flow-root; box-sizing: border-box; width: 100%; margin: 0; }
/* Ngắt trang chỉ do công cụ quyết định (mỗi .mp-page = 1 tờ A4) */
.mp-page * {
  break-before: auto !important; break-after: auto !important;
  page-break-before: auto !important; page-break-after: auto !important;
}
/* Trang trắng để in 2 mặt: chỉ hiện nhãn khi xem trên màn hình, khi in là tờ trắng hoàn toàn */
.mp-blank { display: flex; align-items: center; justify-content: center; }
.mp-blank::after {
  content: "Trang trắng (để in 2 mặt)";
  font: 14px/1.4 system-ui, sans-serif; color: #b0b4ba;
  border: 1px dashed #d0d3d8; border-radius: 6px; padding: 6px 12px;
}
@media print {
  body { background: none; }
  .mp-page { margin: 0; box-shadow: none; }
  .mp-blank::after { content: none; display: none; }
}`;

    const styles = parts.map((p) => `/* ${p.name.replace(/\*\//g, '* /')} */\n${p.css}`).join('\n');

    let k = 0; // chỉ số trang hóa đơn (không tính trang trắng) – khớp với mảng scales
    const pages = layout
      .map((item) => {
        if (item.blank) return '<section class="mp-page mp-blank" aria-label="Trang trắng"></section>';
        const { i, j } = item;
        const p = parts[i];
        const attrs = p.bodyAttrs
          .filter(([n]) => n.toLowerCase() !== 'class')
          .map(([n, v]) => ` ${n}="${esc(v)}"`)
          .join('');
        const cls = (p.bodyAttrs.find(([n]) => n.toLowerCase() === 'class') || [, ''])[1];
        const sc = scales && scales[k];
        k++;
        const fit = sc && sc.s < 1 ? sc : null;
        // Khung bọc rộng đúng bằng nội dung thật (vd hóa đơn cố định 880px), rồi thu nhỏ cả khung
        // → sau khi zoom, bề rộng hiển thị ≤ bề rộng trang và hóa đơn nằm giữa, không bị cắt mép.
        const fitStyle = fit
          ? ` style="zoom:${fit.s.toFixed(4)};width:${Math.ceil(fit.w)}px;max-width:none"`
          : '';
        // Các trang của cùng một hóa đơn dùng chung id phạm vi để CSS áp dụng như nhau
        return `<section class="mp-page" data-inv="${i}" data-source="${esc(p.name)}" data-page="${j + 1}/${p.pages.length}">
<div class="mp-fit"${fitStyle}>
<div id="${p.scope.slice(1)}" class="mp-root${cls ? ' ' + esc(cls) : ''}"${attrs}>
${p.pages[j]}
</div>
</div>
</section>`;
      })
      .join('\n');

    return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title)}</title>
<meta name="generator" content="${esc(generatorTag())}">
${links}
<style>${base}</style>
<style>
${styles}
</style>
</head>
<body>
${pages}
</body>
</html>`;
  }

  function loadPreview(html) {
    return new Promise((resolve) => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      ui.frame.onload = async () => {
        const doc = ui.frame.contentDocument;
        // Chờ font và ảnh xong để đo chính xác
        try {
          await doc.fonts.ready;
        } catch (_) {}
        await Promise.all(
          [...doc.images].map((img) =>
            img.complete
              ? null
              : new Promise((r) => {
                  img.addEventListener('load', r, { once: true });
                  img.addEventListener('error', r, { once: true });
                })
          )
        );
        resolve(doc);
      };
      ui.frame.src = previewUrl;
      ui.previewEmpty.hidden = true;
    });
  }

  /**
   * Đo từng trang và tính hệ số thu nhỏ để vừa A4.
   * Các trang của cùng một hóa đơn dùng chung một tỷ lệ (tỷ lệ nhỏ nhất) để cỡ chữ đồng đều.
   */
  function measureScales(doc) {
    const pages = [...doc.querySelectorAll('.mp-page:not(.mp-blank)')];
    const scales = pages.map((page) => measurePage(doc, page));
    const minByInv = new Map();
    pages.forEach((page, k) => {
      const inv = page.dataset.inv;
      minByInv.set(inv, Math.min(minByInv.has(inv) ? minByInv.get(inv) : 1, scales[k].s));
    });
    pages.forEach((page, k) => {
      scales[k].s = minByInv.get(page.dataset.inv);
    });
    return scales;
  }

  function measurePage(doc, page) {
      const fit = page.querySelector('.mp-fit');
      const root = page.querySelector('.mp-root');
      const cs = doc.defaultView.getComputedStyle(page);
      const availW = fit.getBoundingClientRect().width;
      const availH =
        page.getBoundingClientRect().height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const rect = root.getBoundingClientRect();
      const rs = doc.defaultView.getComputedStyle(root);
      // margin: auto trên phần tử rộng hơn khung cho ra lề âm → chỉ cộng lề dương
      const m = (v) => Math.max(0, parseFloat(v) || 0);
      const w = Math.max(root.scrollWidth, rect.width) + m(rs.marginLeft) + m(rs.marginRight);
      const h = Math.max(root.scrollHeight, rect.height) + m(rs.marginTop) + m(rs.marginBottom);
      // Dung sai 1px cho sai số làm tròn
      if (w <= availW + 1 && h <= availH + 1) return { s: 1, w: availW };
      const s = Math.min(1, availW / w, availH / h);
      // Chừa 0.5% an toàn để không tràn sang trang 2 do làm tròn
      return { s: s * 0.995, w: Math.max(availW, w) };
  }

  async function merge() {
    if (!invoices.length) return;
    ui.merge.disabled = true;
    ui.download.disabled = true;
    ui.print.disabled = true;
    try {
      const opts = {
        margin: Math.max(0, Math.min(40, parseFloat(ui.margin.value) || 0)),
        title: ui.name.value.trim() || 'hoa-don-gop',
      };
      const parts = [];
      for (let i = 0; i < invoices.length; i++) {
        setStatus(`Đang xử lý ${i + 1}/${invoices.length}: ${invoices[i].name}`);
        const part = await prepareInvoice(invoices[i], i, ui.split.checked);
        invoices[i].pageCount = part.pages.length;
        parts.push(part);
      }
      renderList();
      const multi = parts.filter((p) => p.pages.length > 1).length;
      const layout = planLayout(parts, ui.duplex.value);
      const totalPages = layout.length;
      const blanks = layout.filter((x) => x.blank).length;

      setStatus('Đang dựng bản xem trước…');
      let html = buildMerged(parts, opts, null, layout);
      let doc = await loadPreview(html);

      let shrunk = 0;
      if (ui.fit.checked) {
        const scales = measureScales(doc);
        const shrunkInv = new Set();
        doc.querySelectorAll('.mp-page:not(.mp-blank)').forEach((page, k) => {
          if (scales[k].s < 1) shrunkInv.add(page.dataset.inv);
        });
        shrunk = shrunkInv.size;
        if (shrunk) {
          html = buildMerged(parts, opts, scales, layout);
          doc = await loadPreview(html);
        }
      }

      mergedHtml = html;
      ui.download.disabled = false;
      ui.print.disabled = false;
      ui.merge.textContent = 'Gộp lại & xem trước';
      ui.pageInfo.textContent =
        `${totalPages} trang A4` + (blanks ? ` (gồm ${blanks} trang trắng) · ${Math.ceil(totalPages / 2)} tờ in 2 mặt` : '');
      setStatus(
        `Xong: ${parts.length} hóa đơn → ${totalPages} trang.` +
          (multi ? ` Có ${multi} hóa đơn nhiều trang.` : '') +
          (blanks ? ` Đã thêm ${blanks} trang trắng để in 2 mặt.` : '') +
          (shrunk ? ` Đã thu nhỏ ${shrunk} hóa đơn cho vừa trang.` : '')
      );
    } catch (err) {
      console.error(err);
      setStatus('Lỗi: ' + (err && err.message ? err.message : err), true);
    } finally {
      ui.merge.disabled = invoices.length === 0;
    }
  }

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    ui.frame.removeAttribute('src');
    ui.previewEmpty.hidden = false;
    ui.pageInfo.textContent = '';
    mergedHtml = '';
    ui.download.disabled = true;
    ui.print.disabled = true;
    ui.merge.textContent = 'Gộp & xem trước';
  }

  ui.merge.addEventListener('click', merge);

  ui.download.addEventListener('click', () => {
    if (!mergedHtml) return;
    const name = (ui.name.value.trim() || 'hoa-don-gop').replace(/[\\/:*?"<>|]+/g, '-');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([mergedHtml], { type: 'text/html;charset=utf-8' }));
    a.download = /\.html?$/i.test(name) ? name : name + '.html';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });

  ui.print.addEventListener('click', () => {
    if (!mergedHtml || !ui.frame.contentWindow) return;
    ui.frame.contentWindow.focus();
    ui.frame.contentWindow.print();
  });

  renderList();

  // Cho phép kiểm thử tự động
  window.__mergeTool = {
    addFiles, merge, fixSelfClosingTags, splitPages, planLayout,
    get html() { return mergedHtml; },
  };
})();
