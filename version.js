/*
 * Hiện phiên bản đang chạy trên web: thời điểm deploy (ngày + giờ + phút, giờ Việt Nam) và mã commit.
 *
 * Lấy tự động từ GitHub Deployments API (môi trường "github-pages"), nên không cần sửa tay khi deploy:
 * mỗi lần push lên nhánh main, GitHub Pages deploy lại và thông tin ở đây tự cập nhật.
 * Nếu bản mới đang deploy dở, trang hiện "đang deploy…" và tự kiểm tra lại sau ít giây.
 */
(() => {
  'use strict';

  // Repo mặc định – dùng khi chạy trên máy (localhost) hoặc tên miền riêng
  const FALLBACK = { owner: 'trongtranptit', repo: 'gop-hoa-don' };
  const TZ = 'Asia/Ho_Chi_Minh';
  const CACHE_KEY = 'gop-hoa-don:version';
  const CACHE_MS = 2 * 60 * 1000; // tránh gọi API mỗi lần tải lại (giới hạn 60 lượt/giờ)
  const POLL_MS = 20 * 1000;
  const MAX_POLLS = 15;

  const el = document.getElementById('appVersion');
  if (!el) return;

  /** <owner>.github.io/<repo>/ → {owner, repo}; nơi khác → repo mặc định */
  function detectRepo() {
    const m = /^([\w-]+)\.github\.io$/i.exec(location.hostname);
    const seg = location.pathname.split('/').filter(Boolean)[0];
    if (m && seg) return { owner: m[1], repo: seg, onPages: true };
    return { ...FALLBACK, onPages: false };
  }
  const R = detectRepo();

  /** ISO → "29/12/2026 08:51" theo giờ Việt Nam */
  function fmt(iso) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(iso));
    const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
    return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
  }

  async function gh(path) {
    const res = await fetch(`https://api.github.com/repos/${R.owner}/${R.repo}${path}`, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    if (!res.ok) {
      const limited = res.status === 403 || res.status === 429;
      throw new Error(limited ? 'GitHub tạm giới hạn số lượt hỏi, thử lại sau ít phút' : `GitHub API ${res.status}`);
    }
    return res.json();
  }

  const PENDING = new Set(['queued', 'in_progress', 'waiting', 'pending']);

  async function fetchInfo() {
    const deployments = await gh('/deployments?environment=github-pages&per_page=5');
    let live = null;
    let pending = null;
    for (const d of deployments) {
      const statuses = await gh(`/deployments/${d.id}/statuses?per_page=1`); // mới nhất trước
      const st = statuses[0];
      const state = st ? st.state : 'pending';
      if (state === 'success') {
        live = { sha: d.sha, time: st.created_at };
        break;
      }
      if (state === 'inactive') {
        // Bản từng chạy thành công rồi bị bản mới hơn thay thế. Khi bản mới còn đang deploy dở,
        // đây chính là bản web đang chạy → lấy đúng mốc "success" trong lịch sử trạng thái của nó.
        const all = await gh(`/deployments/${d.id}/statuses?per_page=20`);
        const ok = all.find((s) => s.state === 'success');
        if (ok) {
          live = { sha: d.sha, time: ok.created_at };
          break;
        }
        continue;
      }
      if (!pending && PENDING.has(state)) pending = { sha: d.sha, time: d.created_at };
      // failure / error → xét tiếp lần deploy trước đó
    }
    if (live) {
      try {
        const c = await gh(`/commits/${live.sha}`);
        live.message = (c.commit && c.commit.message ? c.commit.message : '').split('\n')[0];
        live.url = c.html_url;
      } catch (_) {
        /* không có message cũng không sao */
      }
    }
    return { live, pending, at: Date.now() };
  }

  function readCache() {
    try {
      const v = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
      return v && Date.now() - v.at < CACHE_MS && !v.pending ? v : null;
    } catch (_) {
      return null;
    }
  }
  function writeCache(v) {
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify(v));
    } catch (_) {
      /* trình duyệt chặn storage → bỏ qua */
    }
  }

  function render(info) {
    el.textContent = '';
    el.classList.remove('is-error', 'is-pending');
    const { live, pending } = info;

    if (!R.onPages) el.append('Đang chạy trên máy · Bản trên web: ');
    else el.append('Phiên bản: ');

    if (live) {
      const time = document.createElement('b');
      time.textContent = fmt(live.time);
      el.append(time, ' · ');
      const sha = document.createElement(live.url ? 'a' : 'span');
      sha.textContent = live.sha.slice(0, 7);
      sha.className = 'sha';
      if (live.url) {
        sha.href = live.url;
        sha.target = '_blank';
        sha.rel = 'noopener';
      }
      el.append(sha);
      window.__appVersionInfo = { time: live.time, label: fmt(live.time), sha: live.sha.slice(0, 7) };
    } else {
      el.append('chưa có bản deploy');
    }

    if (pending) {
      el.classList.add('is-pending');
      const s = document.createElement('span');
      s.className = 'pending';
      s.textContent = ` · đang deploy bản mới (${pending.sha.slice(0, 7)})…`;
      el.append(s);
    }

    el.title = [
      live ? `Deploy xong lúc ${fmt(live.time)} (giờ Việt Nam)` : '',
      live && live.message ? `Commit ${live.sha.slice(0, 7)}: ${live.message}` : '',
      pending ? `Bản mới ${pending.sha.slice(0, 7)} đang được deploy, trang sẽ tự cập nhật thông tin.` : '',
      'Nếu vừa deploy mà chưa thấy thay đổi, nhấn Ctrl + F5 (Mac: Cmd + Shift + R) để tải lại.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  let polls = 0;
  async function update(useCache) {
    try {
      const info = (useCache && readCache()) || (await fetchInfo());
      writeCache(info);
      render(info);
      if (info.pending && polls++ < MAX_POLLS) setTimeout(() => update(false), POLL_MS);
    } catch (err) {
      el.classList.add('is-error');
      el.textContent = 'Phiên bản: không lấy được thông tin';
      el.title = String(err && err.message ? err.message : err);
    }
  }

  update(true);
})();
