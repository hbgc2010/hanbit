/* 한빛은혜교회 포털
 * - 방문자: 구글시트 내용을 읽어 화면을 보여줍니다.
 * - 관리자: 비밀번호로 로그인하면 화면에서 바로 추가·수정·삭제·순서변경·사진올리기를 할 수 있습니다.
 *   (저장은 구글시트에 설치한 Apps Script가 대신 해 줍니다. 서버 불필요)
 */
(function () {
  'use strict';
  var CFG = window.PORTAL_CONFIG || {};
  var API = (CFG.SCRIPT_URL || '').trim();
  var TABS = { settings: '설정', banners: '배너', dday: '디데이', apps: '앱링크' };
  var $ = function (id) { return document.getElementById(id); };
  var DAY = 86400000;
  var DATA = null, ADMIN = false, PW = '', PENDING = 0;
  var MEMBER = { token: '', name: '' };   // 승인된 교인으로 로그인한 상태 (브라우저에 보관)
  try { MEMBER.token = localStorage.getItem('memberToken') || ''; MEMBER.name = localStorage.getItem('memberName') || ''; localStorage.removeItem('portalCache'); } catch (e) { }
  var EMOJIS = ['⛪', '📖', '🙏', '🤝', '🙌', '📝', '📰', '💌', '💝', '🏢', '🎄', '🕯️', '🎉', '⛺', '📅', '🎵', '✝️', '👨‍👩‍👧', '📢', '🍚', '📸', '🎓', '❤️', '🌱'];

  /* ================= 작은 도구들 ================= */
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;   // textContent: 시트 내용이 코드로 실행되지 않게 함
    return e;
  }
  function btn(label, cls, onclick) {
    var b = el('button', cls || 'btn', label); b.type = 'button';
    if (onclick) b.addEventListener('click', onclick);
    return b;
  }
  function safeUrl(u) {
    u = (u || '').trim();
    if (!u) return '';
    try {
      var x = new URL(u, location.href);
      return (x.protocol === 'http:' || x.protocol === 'https:') ? x.href : '';
    } catch (e) { return ''; }
  }
  function imgUrl(u) {   // 구글 드라이브 공유 링크도 이미지 주소로 바꿔줌
    u = (u || '').trim();
    var m = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/) || u.match(/drive\.google\.com\/(?:open|uc)\?[^#]*id=([\w-]+)/);
    if (m) return 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1600';
    return safeUrl(u);
  }
  function show(v) {   // '표시' 칸: 비어 있거나 Y면 보임, N/아니오/X 등이면 숨김
    v = (v || '').trim().toLowerCase();
    return ['n', 'no', '아니오', '아니요', 'x', '0', 'false', '숨김', '안함'].indexOf(v) < 0;
  }
  function parseDate(s) {
    var m = (s || '').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(d) { return d ? d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) : ''; }
  function today() { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
  function num(v, d) { var n = parseFloat(v); return isNaN(n) ? d : n; }
  function isEmoji(s) { return !!s && !/^https?:|^\.?\.?\//.test(s) && s.length <= 12; }
  function byOrder(a, b) { return num(a['순서'], 999) - num(b['순서'], 999); }
  // 앱을 눌렀을 때 열리는 것: link(링크 주소) / image(이미지 파일) / pdf(PDF 파일) / board(주보 게시판)
  function appKind(a) { var k = (a['종류'] || '').trim(); return (k === 'image' || k === 'pdf' || k === 'board' || k === 'sermon' || k === 'give' || k === 'worship' || k === 'news' || k === 'about') ? k : 'link'; }
  function isLocked(a) { return a.locked === '1' || a.locked === 1 || a.locked === true; }
  function appUrl(a) { var k = appKind(a); return k === 'link' ? safeUrl(a['링크']) : (k === 'board' ? '#bulletin' : k === 'sermon' ? '#sermon' : k === 'give' ? '#give' : k === 'worship' ? '#worship' : k === 'news' ? '#news' : k === 'about' ? '#about' : safeUrl(a['파일'])); }
  function driveId(u) { var m = (u || '').match(/drive\.google\.com\/(?:file\/d\/|(?:open|uc|thumbnail)\?[^#]*id=)([\w-]+)/); return m ? m[1] : ''; }

  var toastTimer;
  function toast(text, kind) {
    var t = $('toast'); t.textContent = text; t.className = 'toast ' + (kind || ''); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, kind === 'err' ? 5000 : 2500);
  }

  /* ================= 아이콘: 이모지를 가는 선(outline) 아이콘으로 ================= */
  // 24×24 선 아이콘(굵기 1.6, 끝이 둥근 선). class="a" 부분은 포인트 색(파랑)으로 칠해집니다.
  // 화면에 나오는 이모지(관리자가 고른 아이콘 포함) 중 아래 목록에 있는 것은 자동으로 이 아이콘으로 바뀌고,
  // 목록에 없는 이모지는 그대로 보입니다. (저장되는 값은 바뀌지 않습니다)
  var ICONS = {
    church: '<path class="a" d="M12 2.5v3.5M10.2 4.2h3.6"/><path d="M12 6 5 10.2V21h14V10.2z"/><path d="M10 21v-4.5a2 2 0 0 1 4 0V21"/><path d="M2.5 21h19"/>',
    book: '<path d="M12 6.8C10.2 5.4 7.2 4.9 3.5 5.3v12.9c3.7-.4 6.7.1 8.5 1.6 1.8-1.5 4.8-2 8.5-1.6V5.3c-3.7-.4-6.7.1-8.5 1.5z"/><path class="a" d="M12 6.8v12.9"/>',
    pray: '<path d="M12 4c-.8 1.3-3.6 4.2-3.6 7.8V18l3.6 2.6"/><path d="M12 4c.8 1.3 3.6 4.2 3.6 7.8V18L12 20.6"/><path class="a" d="M12 4v16.6"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19v-1.2a4.3 4.3 0 0 1 4.3-4.3h2.4a4.3 4.3 0 0 1 4.3 4.3V19"/><circle class="a" cx="17" cy="9" r="2.4"/><path class="a" d="M17.5 13.6a3.8 3.8 0 0 1 3.5 3.8V19"/>',
    raise: '<circle cx="12" cy="6.5" r="2.3"/><path d="M12 9v6M9 20l3-5 3 5"/><path class="a" d="M6 3.5 8.6 11M18 3.5 15.4 11"/>',
    memo: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path class="a" d="M9 12.5h6M9 16.5h4"/>',
    paper: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path class="a" d="M12 10.5v6M9.5 12.7h5"/>',
    mail: '<rect x="3" y="5.5" width="18" height="13" rx="1"/><path class="a" d="m3.5 7 8.5 6.2L20.5 7"/>',
    hearthand: '<path class="a" d="M12 10.2s-3.4-2-3.4-4.6A2 2 0 0 1 12 4.7a2 2 0 0 1 3.4.9c0 2.6-3.4 4.6-3.4 4.6z"/><path d="M3 15.5h3.2l3.8 1.6h4a1.5 1.5 0 0 0 0-3H11"/><path d="m10 17.1 5.2-.6L21 13.4"/><path d="M3 13.5v7h3.2"/>',
    heart: '<path d="M12 20.2S4.5 15.7 4.5 10A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19.5 10c0 5.7-7.5 10.2-7.5 10.2z"/>',
    building: '<path d="M5 21V4h9v17"/><path d="M14 9h5v12"/><path class="a" d="M8 8h3M8 12h3M8 16h3"/><path d="M3 21h18"/>',
    tree: '<path d="M12 3 17 10h-3l4 6H6l4-6H7z"/><path class="a" d="M12 16v5"/>',
    candle: '<path class="a" d="M12 2.8c1.6 1.4 2.1 3 0 4.6-2.1-1.6-1.6-3.2 0-4.6z"/><path d="M9 10.5h6V21H9z"/><path d="M12 7.4v3.1"/>',
    party: '<path d="m4 20 4.2-11.5L15.5 16z"/><path class="a" d="m13 5 1.2 1.6M18 4v2.2M20.5 9.5h-2.3M13.8 9.8l1.2-1"/>',
    tent: '<path d="M12 4 3 20h18z"/><path class="a" d="M9 20l3-5 3 5"/>',
    calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="1"/><path d="M4 10h16M8 3.5v4M16 3.5v4"/><path class="a" d="M8 14h3"/>',
    music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle class="a" cx="16.5" cy="16" r="2.5"/>',
    cross: '<path class="a" d="M12 3v18M6.5 8.5h11"/>',
    family: '<circle cx="8" cy="7.5" r="2.4"/><circle cx="16" cy="7.5" r="2.4"/><circle class="a" cx="12" cy="14.2" r="1.9"/><path d="M3.5 19v-1a3.8 3.8 0 0 1 3.8-3.8M20.5 19v-1a3.8 3.8 0 0 0-3.8-3.8"/><path class="a" d="M9.2 20.5v-1.2a2.8 2.8 0 0 1 5.6 0v1.2"/>',
    megaphone: '<path d="M4 10v4h3l8 4V6L7 10z"/><path class="a" d="M18 9a4 4 0 0 1 0 6"/>',
    bowl: '<path d="M4 12h16a8 8 0 0 1-16 0z"/><path class="a" d="M9 8.5c0-1.4 1-2 1-3.5M14 8.5c0-1.4 1-2 1-3.5"/>',
    camera: '<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle class="a" cx="12" cy="13.2" r="3.4"/>',
    grad: '<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-4.5"/><path class="a" d="M22 9v6"/>',
    sprout: '<path d="M12 21v-9"/><path class="a" d="M12 12C12 8 9 6 5 6c0 4 2 6 7 6z"/><path d="M12 14c0-3 2-5 6-5 0 3-1.5 5-6 5z"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path class="a" d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    lock: '<rect x="5.5" y="10.5" width="13" height="10" rx="1.2"/><path class="a" d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    pin: '<path d="M9 3h6l-1 6 3 3H7l3-3z"/><path class="a" d="M12 12v9"/>',
    install: '<rect x="7" y="2.5" width="10" height="19" rx="1.8"/><path class="a" d="M12 7v7M9 11.5l3 3 3-3"/>',
    image: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="m4 16 5-5 4 4 3-3 4 4"/><circle class="a" cx="9" cy="9.3" r="1.1"/>',
    file: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path class="a" d="M9 13h6M9 17h6"/>',
    clip: '<path d="m20 11-8 8a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8"/>',
    pencil: '<path d="m4 20 1-4L16 5l3 3L8 19z"/><path class="a" d="m14 7 3 3"/>',
    gear: '<circle class="a" cx="12" cy="12" r="3"/><path d="M19.4 13a7.7 7.7 0 0 0 0-2l2-1.5-2-3.5-2.3.9a7.5 7.5 0 0 0-1.7-1L15 3.5h-4l-.4 2.4a7.5 7.5 0 0 0-1.7 1l-2.3-.9-2 3.5L4.6 11a7.7 7.7 0 0 0 0 2l-2 1.5 2 3.5 2.3-.9c.5.4 1.1.7 1.7 1l.4 2.4h4l.4-2.4c.6-.3 1.2-.6 1.7-1l2.3.9 2-3.5z"/>',
    layout: '<rect x="4" y="4" width="7" height="7"/><rect class="a" x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>',
    wrench: '<path d="M20.5 7a5 5 0 0 1-6.6 4.6L6.5 19a2.1 2.1 0 0 1-3-3l7.4-7.4A5 5 0 0 1 17 3l-3 3 .6 3.4L18 10z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path class="a" d="M4.5 21a7.5 7.5 0 0 1 15 0"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"/>',
    chat: '<path d="M4 5.5h16v11H9.5L4 20.5z"/>',
    check: '<circle cx="12" cy="12" r="9"/><path class="a" d="m8 12.5 3 3 5-6"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path class="a" d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3 7 7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7"/>',
    moon: '<path d="M20 14.6A8 8 0 0 1 9.4 4 8 8 0 1 0 20 14.6z"/>',
    auto: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/>'
  };
  // 바꿀 이모지 목록 (변이 선택자 U+FE0F 는 있든 없든 같게 취급)
  var EMOJI_ICON = {
    '👨‍👩‍👧': 'family', '⛪': 'church', '📖': 'book', '🙏': 'pray', '🤝': 'users', '🙌': 'raise', '📝': 'memo', '📰': 'paper', '💌': 'mail',
    '💝': 'hearthand', '🏢': 'building', '🎄': 'tree', '🕯': 'candle', '🎉': 'party', '⛺': 'tent', '📅': 'calendar', '🎵': 'music',
    '✝': 'cross', '📢': 'megaphone', '🍚': 'bowl', '📸': 'camera', '📷': 'camera', '🎓': 'grad', '❤': 'heart', '🌱': 'sprout',
    '🔗': 'link', '🔒': 'lock', '📌': 'pin', '📲': 'install', '🖼': 'image', '📄': 'file', '📎': 'clip', '✏': 'pencil', '⚙': 'gear',
    '👥': 'users', '🧩': 'layout', '🔧': 'wrench', '👤': 'user', '📞': 'phone', '💬': 'chat', '✅': 'check', '🔤': 'pencil', '🎨': 'layout', '🗂': 'list', '☀': 'sun', '🌙': 'moon', '🌗': 'auto'
  };
  var ICON_RE = new RegExp('(' + Object.keys(EMOJI_ICON).sort(function (a, b) { return b.length - a.length; })
    .map(function (k) { return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')\\uFE0F?', 'g');
  // 사용자가 쓴 글(앱 이름·카테고리 이름 등)은 건드리지 않고, 화면의 도구·표시·아이콘 영역만 바꿉니다.
  var ICON_SCOPE = '.bd-head, .bd-btns, .bd-thumb, .bd-nav, .bd-mode, .bd-main, .bd-minfo, .sm-main, .sm-thumb, .sm-sec, .gv-body, .gv-note, .ws-body, .nw-body, .ab-tabs, .ab-body, .top, .adminbar, .member-row, .foot, .tabbar, .modal, .toast, .sec-tools, .app-ico, .dd-ico, .app-vis, .app-kind, .cell-tools, .badge, .inapp-bar, .totop, .mv';
  function iconEl(name) {
    var sp = document.createElement('span');
    sp.className = 'ic ic-' + name; sp.setAttribute('aria-hidden', 'true');
    sp.innerHTML = '<svg viewBox="0 0 24 24" focusable="false">' + ICONS[name] + '</svg>';
    return sp;
  }
  function iconify(root) {
    if (!root) return;
    if (root.nodeType === 3) root = root.parentNode;
    if (!root || root.nodeType !== 1) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), nodes = [], n;
    while ((n = w.nextNode())) { ICON_RE.lastIndex = 0; if (ICON_RE.test(n.nodeValue)) nodes.push(n); }
    nodes.forEach(function (t) {
      var p = t.parentElement;
      if (!p || !t.parentNode || !p.closest(ICON_SCOPE) || p.closest('script,style,textarea,input,.noicon')) return;
      var txt = t.nodeValue, frag = document.createDocumentFragment(), last = 0, m;
      ICON_RE.lastIndex = 0;
      while ((m = ICON_RE.exec(txt))) {
        if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
        var nm = EMOJI_ICON[m[1]];
        frag.appendChild(nm ? iconEl(nm) : document.createTextNode(m[0]));
        last = m.index + m[0].length;
      }
      if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
      t.parentNode.replaceChild(frag, t);
    });
  }
  iconify(document.body);
  if (window.MutationObserver) {
    new MutationObserver(function (ms) { ms.forEach(function (m) { m.addedNodes.forEach(function (x) { iconify(x); }); }); })
      .observe(document.body, { childList: true, subtree: true });
  }

  /* ================= 스크롤 움직임 ================= */
  // 화면에 들어올 때 부드럽게 나타나기(한 번 본 항목은 다시 움직이지 않음), 머리글 그림자,
  // 배너 시차 효과, 읽기 진행 막대, 맨 위로 버튼. '움직임 줄이기' 설정을 쓰는 기기에서는 모두 꺼집니다.
  // ── 효과 세기: 0 끔 / 1 약하게 / 2 보통 / 3 강하게 ── 관리자가 컴퓨터(PC)와 스마트폰을 따로 정합니다.
  var REDUCED = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);   // 기기의 '애니메이션 끄기' 설정이 켜져 있는지
  var IS_PC = !!(window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches);   // 마우스를 쓰는 컴퓨터인지
  var FX = 2, MOTION = true, STAG = 70, SEEN = {}, IO = null, FXPREVIEW = null, TILT = null;
  function fxClamp(v) { var n = parseInt(v, 10); return String(isNaN(n) || n < 0 || n > 3 ? 2 : n); }
  function fxForce(s) { var f = (s['움직임시스템무시'] || '').trim(); return f !== '' && show(f); }
  function ensureIO() {
    if (IO || !('IntersectionObserver' in window)) return;
    IO = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        // 화면 아래쪽에서 기다리는 항목은 그대로 두고, 이미 지나쳐 위로 올라간 항목은 바로 보이게 함
        if (!e.isIntersecting && e.boundingClientRect.top >= 0) return;
        e.target.classList.add('in');
        countUp(e.target);
        var k = e.target.getAttribute('data-rk'); if (k) SEEN[k] = 1;
        IO.unobserve(e.target);
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -5% 0px' });
  }
  // 설정(시트)과 기기에 맞게 효과 세기를 정해 화면에 적용
  function applyFx(s) {
    var n = parseInt(fxClamp(IS_PC ? s['움직임PC'] : s['움직임모바일']), 10), force = fxForce(s);
    if (REDUCED && !force) n = 0;                       // 기기가 '애니메이션 끄기' 상태이면 존중 (관리자가 무시하도록 정한 경우 제외)
    if (!('IntersectionObserver' in window)) n = 0;
    FX = n; MOTION = n > 0; STAG = [0, 40, 70, 110][n];
    var h = document.documentElement;
    h.classList.remove('fx-0', 'fx-1', 'fx-2', 'fx-3'); h.classList.add('fx-' + n);
    h.classList.toggle('motion', n > 0); h.classList.toggle('fx-force', REDUCED && force && n > 0);
    if (n > 0) ensureIO();
    untilt();
    window.dispatchEvent(new Event('scroll'));
  }
  // 강하게(3) + 마우스: 카드가 마우스를 따라 살짝 기울어짐
  function untilt() { if (TILT) { TILT.style.transform = ''; TILT.style.zIndex = ''; TILT = null; } }
  document.addEventListener('pointermove', function (e) {
    if (FX < 3 || !IS_PC || e.pointerType !== 'mouse' || document.body.classList.contains('modal-open') || document.body.classList.contains('editing')) { untilt(); return; }
    var c = e.target.closest ? e.target.closest('.app:not(.pv), .dd-in') : null;
    if (!c) { untilt(); return; }
    if (TILT && TILT !== c) untilt();
    var r = c.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
    c.style.transform = 'perspective(700px) rotateX(' + (-py * 9).toFixed(2) + 'deg) rotateY(' + (px * 9).toFixed(2) + 'deg) scale(1.04)';
    c.style.zIndex = '3'; TILT = c;
  }, { passive: true });
  document.addEventListener('mouseout', function (e) { if (!e.relatedTarget) untilt(); });
  // D-day 숫자가 나타날 때 0에서 올라가는 효과
  function countUp(root) {
    root.querySelectorAll('[data-n]').forEach(function (n) {
      var to = +n.getAttribute('data-n'), t0 = performance.now();
      (function f(t) {
        var p = Math.min(1, (t - t0) / 800);
        n.textContent = 'D-' + Math.round(to * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(f);
      })(t0);
    });
  }
  function reveal(node, key, i) {
    if (!MOTION || !IO || SEEN[key]) return node;
    node.classList.add('reveal'); node.setAttribute('data-rk', key);
    if (i) node.style.setProperty('--d', Math.min(i, 8) * STAG + 'ms');
    IO.observe(node);
    return node;
  }
  applyFx({});   // 설정을 받기 전에는 기본값(보통)으로 시작
  (function scrollFx() {
    var hdr = document.querySelector('.top'), bar = el('div', 'progress');
    var up = el('button', 'totop', '↑'); up.type = 'button'; up.hidden = true; up.setAttribute('aria-label', '맨 위로');
    up.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: MOTION ? 'smooth' : 'auto' }); });
    document.body.appendChild(bar); document.body.appendChild(up);
    var tick = false;
    function on() {
      tick = false;
      var y = window.pageYOffset, max = document.documentElement.scrollHeight - window.innerHeight;
      hdr.classList.toggle('scrolled', y > 8);
      bar.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, y / max) : 0) + ')';
      up.hidden = y < 500;
    }
    window.addEventListener('scroll', function () { if (!tick) { tick = true; requestAnimationFrame(on); } }, { passive: true });
    on();
  })();

  /* ================= CSV (관리 서버 없이 읽기만 할 때) ================= */
  function parseCSV(t) {
    var rows = [], row = [], f = '', q = false, i, c;
    t = t.replace(/^﻿/, '');
    for (i = 0; i < t.length; i++) {
      c = t[i];
      if (q) {
        if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  function toObjects(rows) {
    if (!rows.length) return [];
    var head = rows[0].map(function (h) { return h.trim(); });
    return rows.slice(1).filter(function (r) { return r.some(function (x) { return x.trim() !== ''; }); })
      .map(function (r) { var o = {}; head.forEach(function (h, i) { o[h] = (r[i] || '').trim(); }); return o; });
  }
  function fetchTab(name) {
    var url = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(CFG.SHEET_ID) +
      '/gviz/tq?tqx=out:csv&headers=1&sheet=' + encodeURIComponent(name);
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(name + ' ' + r.status);
      return r.text();
    }).then(function (t) {
      if (/^\s*<(!doctype|html)/i.test(t)) throw new Error(name + ' 비공개');
      return toObjects(parseCSV(t));
    });
  }

  /* ================= 데이터 읽기 ================= */
  function fetchPublic() {   // 누구나 받는 데이터 (교인 전용 내용은 서버가 빼고 보냄)
    return fetch(API + (API.indexOf('?') < 0 ? '?' : '&') + 'action=data', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (!j.ok) throw new Error(j.error || '오류'); return j.data; });
  }
  function fetchLive() {
    if (API) {
      if (MEMBER.token) {   // 로그인한 교인: 교인 전용 내용까지 받음
        return mcall({ action: 'memberData', token: MEMBER.token })
          .then(function (j) { if (j.name) MEMBER.name = j.name; saveMember(); return j.data; })
          .catch(function (err) { if (err.expired) { memberClear(); toast('교인 로그인이 만료되었습니다. 다시 로그인해 주세요.', 'err'); return fetchPublic(); } throw err; });
      }
      return fetchPublic();
    }
    return Promise.all([fetchTab(TABS.settings), fetchTab(TABS.banners), fetchTab(TABS.dday), fetchTab(TABS.apps)])
      .then(function (r) { return { settings: r[0], banners: r[1], dday: r[2], apps: r[3] }; });
  }
  // 저장해 두는 내용은 '누구나 보는 내용'뿐입니다. (관리자·교인 전용 내용은 브라우저에 남기지 않음)
  function readCache() { try { return JSON.parse(localStorage.getItem('portalCache2') || 'null'); } catch (e) { return null; } }
  function writeCache(d) { if (ADMIN || MEMBER.token) return; try { localStorage.setItem('portalCache2', JSON.stringify(d)); } catch (e) { } }
  function refreshData() { fetchLive().then(function (d) { DATA = d; writeCache(d); render(); }).catch(function () { }); }
  // 로그아웃 직후, 서버 응답을 기다리는 동안에도 교인 전용·숨김 내용이 화면에 남지 않게 걸러 줌
  function publicView(d) {
    var c = JSON.parse(JSON.stringify(d || {})), vis = function (x) { return show(x['표시']); };
    c.banners = (c.banners || []).filter(vis); c.dday = []; c.calendar = [];   // 일정은 로그인해야 보임
    var drop = {}; (c.gated || []).forEach(function (k) { ({ give: ['헌금안내'], worship: ['예배안내'], about: ['교회소개'] }[k] || []).forEach(function (s) { drop[s] = 1; }); });
    c.settings = (c.settings || []).filter(function (r) { return !drop[r['항목']]; });
    c.apps = (c.apps || []).filter(vis).filter(function (a) { return (a['공개범위'] || '').trim() !== 'member-hidden'; }).map(function (a) {
      if ((a['공개범위'] || '').trim() === 'member') { a['링크'] = ''; a['파일'] = ''; a['파일명'] = ''; a.locked = '1'; }
      return a;
    });
    return c;
  }
  // 교인용 요청 (관리자 비밀번호와 무관)
  function mcall(payload) {
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json(); }, function () { throw new Error('인터넷 연결을 확인해 주세요.'); })
      .then(function (j) { if (!j.ok) { var e = new Error(j.error || '처리하지 못했습니다.'); e.expired = j.code === 'expired'; throw e; } return j; });
  }
  /* ===== 교인 전용 내장 페이지 (주보·설교·교우소식·예배 안내·온라인 헌금·교회 소개) ===== */
  // 서버가 알려 주는 DATA.gated 목록에 든 종류는 로그인한 교인·관리자만 열 수 있습니다.
  function gatedKind(kind) { return !ADMIN && !MEMBER.token && !!(DATA && DATA.gated && DATA.gated.indexOf(kind) >= 0); }
  function gateCloser(kind) { return { board: closeBoard, sermon: closeSermons, give: closeGive, worship: closeWorship, news: closeNews, about: closeAbout }[kind]; }
  function memberWall(kind) { var f = gateCloser(kind); if (f) f(); openMemberLogin('교인 전용 페이지입니다. 로그인해 주세요.'); }
  function enforceGates() {   // 화면에 열려 있는 교인 전용 페이지를, 로그아웃·데이터 갱신 때 닫음
    if (ADMIN || MEMBER.token || !DATA || !DATA.gated) return;
    var roots = { board: BD.root, sermon: SM.root, give: GV.root, worship: WS.root, news: NW.root, about: AB.root }, hit = '';
    DATA.gated.forEach(function (k) { if (roots[k]) { gateCloser(k)(); hit = k; } });
    if (hit) openMemberLogin('교인 전용 페이지입니다. 로그인해 주세요.');
  }
  // 게시판 글 받기: 교인·관리자는 증명(로그인 정보)을 붙여 요청, 비회원은 공개된 페이지만 받을 수 있음
  function pageGet(action, kind) {
    var plain = function () {
      return fetch(API + (API.indexOf('?') < 0 ? '?' : '&') + 'action=' + action, { cache: 'no-store' }).then(function (r) { return r.json(); })
        .then(function (j) { if (!j.ok) { var e = new Error(j.error || '오류'); e.wall = j.code === 'member'; throw e; } return j; });
    };
    var p = ADMIN ? call({ action: 'memberPage', page: action }).catch(function (e) { if (/알 수 없는/.test(e.message)) return plain(); throw e; })
      : MEMBER.token ? mcall({ action: 'memberPage', page: action, token: MEMBER.token }) : plain();
    return p.catch(function (e) {
      if (e.expired) { memberClear(); e.wall = true; }
      if (e.wall) setTimeout(function () { memberWall(kind); }, 0);
      throw e;
    });
  }
  function saveMember() { try { localStorage.setItem('memberToken', MEMBER.token); localStorage.setItem('memberName', MEMBER.name); } catch (e) { } }
  function memberClear() { MEMBER.token = ''; MEMBER.name = ''; try { localStorage.removeItem('memberToken'); localStorage.removeItem('memberName'); localStorage.removeItem('portalCache2'); } catch (e) { } }

  /* ================= 주간/야간 모드 ================= */
  var mq = matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    var mode = 'auto';
    try { mode = localStorage.getItem('theme') || 'auto'; } catch (e) { }
    var dark = mode === 'dark';
    if (mode === 'auto') {
      var light = matchMedia('(prefers-color-scheme: light)').matches;
      var h = new Date().getHours();
      dark = mq.matches ? true : (light ? false : (h >= 18 || h < 6));
    }
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    document.querySelectorAll('.theme button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    });
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = dark ? '#0f1823' : '#ffffff';
    // 주간/야간에 따라 달라지는 이미지(로고, 야간 배너 사진)를 바꿔 보여줌
    if (DATA && DATA.settings) {
      renderHeader(S());
      renderMotto(S());
      if (typeof AB !== 'undefined' && AB.root) paintAbout(true);
      if ((DATA.banners || []).some(function (b) { return b['야간이미지']; })) renderBanners(DATA.banners || [], S());
    }
  }
  document.querySelectorAll('.theme button').forEach(function (b) {
    b.addEventListener('click', function () {
      try { localStorage.setItem('theme', b.dataset.mode); } catch (e) { }
      applyTheme();
    });
  });
  if (mq.addEventListener) mq.addEventListener('change', applyTheme);
  applyTheme();

  /* ================= 화면 그리기 ================= */
  var FALLBACK_LOGO = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="20" r="19" fill="#1f5e3b"/>' +
    '<path d="M20 7v26M12 15h16" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/>' +
    '<path d="M8 33c4-5 8-7 12-7s8 2 12 7" stroke="#e5c87a" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>');

  function settingsMap(rows) {
    var m = {}; (rows || []).forEach(function (r) { var k = r['항목'] || ''; if (k) m[k] = r['내용'] || ''; }); return m;
  }
  function S() { return settingsMap(DATA && DATA.settings); }

  function render() {
    enforceGates();
    var s = S();
    applyFx(FXPREVIEW ? Object.assign({}, s, FXPREVIEW) : s);
    applyTexts(s);
    renderHeader(s);
    renderBanners(DATA.banners || [], s);
    renderMotto(s);
    renderDday(DATA.dday || [], s);
    applyDecor(s);
    renderPhotos(s);
    renderMap(s);
    prepApps(DATA.apps || []);
    renderAdminChrome();
    renderMemberNav();
    renderTabbar();
  }

  function renderHeader(s) {
    var gnb = document.querySelector('.gnb'); if (gnb) gnb.hidden = !show(s['상단메뉴표시']);   // 맨 위 메뉴 숨기기 설정
    var name = s['교회명'] || '한빛은혜교회';
    $('churchName').textContent = name;
    $('tagline').textContent = s['소개문구'] || '';
    document.title = name;
    // 야간 모드에는 '야간 로고'가 있으면 그것을, 없으면 주간 로고를 흰 받침 위에 보여줌
    var logo = $('logo'), isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    var night = imgUrl(s['야간로고']), useNight = isDark && !!night;
    var want = (useNight ? night : imgUrl(s['로고'])) || 'assets/logo.webp';
    logo.classList.toggle('night', useNight);
    if (logo.getAttribute('data-want') !== want) {
      logo.setAttribute('data-want', want);
      logo.closest('.brand').classList.remove('nologo');
      logo.onerror = function () {   // 로고 파일이 없으면 기본 십자가 + 교회 이름 글자로 대체
        logo.onerror = null; logo.src = FALLBACK_LOGO; logo.closest('.brand').classList.add('nologo');
      };
      logo.src = want;
    }
    $('footText').textContent = s['하단문구'] || ('© ' + name);
  }

  /* ---- 교회 표어 ---- */
  function renderMotto(s) {
    var title = (s['표어'] || '').trim(), en = (s['표어영문'] || '').trim();
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    var mday = imgUrl((s['표어이미지'] || '').trim()), mnight = imgUrl((s['표어이미지야간'] || '').trim());   // 표어를 그림(이미지)으로 올린 경우
    var mimg = (dark && mnight && mday) ? mnight : mday;
    $('mottoSec').hidden = !title && !mimg && !ADMIN;
    $('mottoYear').textContent = (s['표어연도'] || '').trim() || String(new Date().getFullYear());
    $('mottoTitle').textContent = title || '올해의 교회 표어를 넣어 주세요';
    $('mottoTitle').classList.toggle('blank', !title);
    $('mottoTitle').hidden = !!mimg;
    var mi = $('mottoImg'); mi.hidden = !mimg; mi.alt = title || '교회 표어';
    if (mimg && mi.getAttribute('src') !== mimg) mi.src = mimg;
    if (!mimg) mi.removeAttribute('src');
    var pct = Math.min(100, Math.max(20, num(s['표어그림크기'], 60)));
    mi.style.setProperty('--mp', (pct / 100).toFixed(2));
    // 야간 모드에서 어두운 글씨 그림이 묻히지 않게: 반전 / 밝은 판 / 그대로 / 자동
    var nm = s['표어그림야간'] || 'auto';
    mi.classList.remove('n-invert', 'n-panel');
    if (mimg && dark && mimg === mday) {
      if (nm === 'invert') mi.classList.add('n-invert');
      else if (nm === 'panel') mi.classList.add('n-panel');
      else if (nm === 'auto') mottoAuto(mi, mimg);
    }
    $('mottoEn').textContent = en; $('mottoEn').hidden = !en;
  }
  // 자동: 투명 바탕에 어두운 글씨 그림이면 밝게 반전(그림 파일을 분석할 수 없을 때도 반전)
  var MOTTO_AUTO = {};
  function mottoAuto(mi, src) {
    function apply(kind) {
      MOTTO_AUTO[src] = kind;
      if (mi.getAttribute('src') !== src) return;
      mi.classList.toggle('n-invert', kind === 'invert'); mi.classList.toggle('n-panel', kind === 'panel');
    }
    if (MOTTO_AUTO[src]) return apply(MOTTO_AUTO[src]);
    var im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = function () {
      try {
        var w = 160, h = Math.max(1, Math.round(im.naturalHeight * w / Math.max(1, im.naturalWidth)));
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        var g = c.getContext('2d'); g.drawImage(im, 0, 0, w, h);
        var d = g.getImageData(0, 0, w, h).data, n = 0, solid = 0, lum = 0;
        for (var i = 0; i < d.length; i += 4) {
          if (d[i + 3] > 40) { n++; lum += (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255; }
          if (d[i + 3] > 245) solid++;
        }
        var total = w * h;
        if (!n) return apply('none');
        if (solid / total > 0.9) return apply('none');   // 사진처럼 바탕이 꽉 찬 그림은 그대로
        apply(lum / n < 0.5 ? 'invert' : 'none');
      } catch (e) { apply('invert'); }
    };
    im.onerror = function () { apply('invert'); };
    im.src = src;
  }
  function openMottoForm() {
    var s = S();
    formModal('교회 표어', [
      { k: '표어', f: fText('표어 (글자)', s['표어'], { max: 40, hint: '글자 표어입니다. 아래에 표어 그림을 올리면 그림이 대신 보이고, 이 글자는 그림 설명(읽어 주는 글)으로 쓰입니다.' }) },
      { k: '표어이미지', f: fImage('표어 그림 (선택)', s['표어이미지'], { max: 1600, bg: 'light', hint: '📐 권장 크기 가로 1200×300px 안팎, 배경이 투명한 PNG. 붓글씨·캘리그래피로 만든 표어 그림을 올리면 글자 대신 그림으로 나옵니다. [지우기]를 누르고 저장하면 다시 글자로 돌아갑니다.' }) },
      { k: '표어그림크기', f: fSelect('표어 그림 크기', String(Math.min(100, Math.max(20, num(s['표어그림크기'], 60)))), [['30', '30% (아주 작게)'], ['40', '40%'], ['50', '50% (작게)'], ['60', '60% (보통)'], ['70', '70%'], ['80', '80% (크게)'], ['90', '90%'], ['100', '100% (가장 크게)']], '그림이 있는 칸의 가로 폭(최대 900px)에 대한 비율입니다. 컴퓨터와 휴대폰 모두 같은 비율로 적용됩니다.') },
      { k: '표어그림야간', f: fSelect('야간 모드에서 표어 그림', s['표어그림야간'] || 'auto', [['auto', '자동 (권장)'], ['invert', '항상 밝게 반전'], ['none', '그대로'], ['panel', '밝은 판 위에 올리기 (배경이 생김)']], '자동: 어두운 색 글씨 그림이면 야간에 밝게 반전해 줍니다. (배경을 깔지 않아 깔끔합니다.) 밝은색·컬러 그림이라 반전이 어색하면 [그대로]를 고르세요.') },
      { k: '표어이미지야간', f: fImage('야간용 표어 그림 (선택)', s['표어이미지야간'], { max: 1600, bg: 'dark', hint: '직접 만든 야간용 그림이 있으면 올려 주세요. 있으면 야간 모드에서 위 설정 대신 이 그림을 그대로 보여 줍니다.' }) },
      { k: '표어영문', f: fText('영어 표어 (선택)', s['표어영문'], { max: 100 }) },
      { k: '표어연도', f: fText('연도 표시 (선택)', s['표어연도'], { max: 10, hint: '비우면 올해 연도가 표시됩니다.' }) }
    ], { onSave: function (v) { return saveChecked(v); } });
  }

  /* ---- 배너 ---- */
  var slideIdx = 0, slideN = 0, timer = null, sec = 5;
  function visibleBanners(list) {
    var t = today();
    return list.filter(function (b) {
      if (!show(b['표시'])) return false;
      var s = parseDate(b['시작일']), e = parseDate(b['종료일']);
      if (s && t < s) return false;
      if (e && t > e) return false;
      return true;
    }).sort(byOrder);
  }
  function renderBanners(list, s) {
    var items = visibleBanners(list);
    var track = $('track'); track.textContent = ''; $('dots').textContent = '';
    $('banner').style.removeProperty('--bar');
    slideN = items.length;
    $('bannerSec').hidden = slideN === 0 && !ADMIN;
    sec = Math.max(2, num(s['배너전환초'], 5));

    if (!slideN) {
      if (ADMIN) {
        var ph = el('div', 'slide plain'), cap = el('div', 'cap'), cin = el('div', 'wrap cap-in');
        cin.appendChild(el('strong', null, '지금 보이는 배너가 없습니다'));
        cin.appendChild(el('span', null, '[⚙️ 관리 메뉴] → [배너 관리]에서 새 배너를 추가해 보세요'));
        cap.appendChild(cin); ph.appendChild(cap); track.appendChild(ph);
      }
      $('prev').hidden = $('next').hidden = $('dots').hidden = true;
      track.style.transform = ''; clearInterval(timer);
      return;
    }
    items.forEach(function (b, i) {
      var href = safeUrl(b['링크']);
      var s2 = el(href ? 'a' : 'div', 'slide');
      if (href) { s2.href = href; if (new URL(href).origin !== location.origin) { s2.target = '_blank'; s2.rel = 'noopener'; } }
      var dk = document.documentElement.getAttribute('data-theme') === 'dark';
      var im = imgUrl(dk && b['야간이미지'] ? b['야간이미지'] : b['이미지']);
      if (im) {
        var img = el('img', 'slide-img'); img.alt = b['제목'] || ''; img.loading = i ? 'lazy' : 'eager'; img.src = im;
        img.onerror = function () { img.remove(); s2.classList.add('plain'); };
        if (!i) img.onload = function () {   // 첫 배너 사진의 가로·세로 비율에 맞춰 배너 높이를 정함
          if (img.naturalHeight) $('banner').style.setProperty('--bar', Math.min(4, Math.max(1.5, img.naturalWidth / img.naturalHeight)).toFixed(3));
        };
        s2.appendChild(img);
      } else s2.classList.add('plain');
      if (b['제목'] || b['부제']) {
        var cap2 = el('div', 'cap'), inn = el('div', 'wrap cap-in');
        if (b['제목']) inn.appendChild(el('strong', null, b['제목']));
        if (b['부제']) inn.appendChild(el('span', null, b['부제']));
        cap2.appendChild(inn); s2.appendChild(cap2);
      }
      track.appendChild(s2);
      var d = el('button', 'dot'); d.type = 'button'; d.setAttribute('aria-label', (i + 1) + '번 배너');
      d.addEventListener('click', function () { go(i, true); });
      $('dots').appendChild(d);
    });
    var multi = slideN > 1;
    $('prev').hidden = $('next').hidden = $('dots').hidden = !multi;
    go(Math.min(slideIdx, slideN - 1)); restart();
  }
  function go(i, user) {
    if (!slideN) return;
    slideIdx = (i + slideN) % slideN;
    $('track').style.transform = 'translateX(' + (-100 * slideIdx) + '%)';
    $('dots').querySelectorAll('.dot').forEach(function (d, k) { d.classList.toggle('on', k === slideIdx); });
    Array.prototype.forEach.call($('track').children, function (s, k) { s.classList.toggle('active', k === slideIdx); });
    if (user) restart();
  }
  function restart() {
    clearInterval(timer);
    if (slideN < 2 || ADMINBUSY || !MOTION) return;
    timer = setInterval(function () { go(slideIdx + 1); }, sec * 1000);
  }
  var ADMINBUSY = false;   // 수정창이 열려 있는 동안은 배너 자동 넘김 정지
  $('prev').addEventListener('click', function () { go(slideIdx - 1, true); });
  $('next').addEventListener('click', function () { go(slideIdx + 1, true); });
  (function swipe() {
    var b = $('banner'), x0 = null;
    b.addEventListener('pointerdown', function (e) { x0 = e.clientX; });
    b.addEventListener('pointerup', function (e) {
      if (x0 == null) return;
      var dx = e.clientX - x0; x0 = null;
      if (Math.abs(dx) > 40) go(slideIdx + (dx < 0 ? 1 : -1), true);
    });
    b.addEventListener('mouseenter', function () { clearInterval(timer); });
    b.addEventListener('mouseleave', restart);
    b.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') go(slideIdx - 1, true);
      if (e.key === 'ArrowRight') go(slideIdx + 1, true);
    });
  })();

  /* ---- 교회 일정: D-day 카드 / 목록형 / 달력형 (관리자가 고름) ---- */
  function ddLabel(diff) { return diff === 0 ? 'D-DAY' : diff > 0 ? 'D-' + diff : 'D+' + (-diff); }
  function dateText(dt) { return dt.getFullYear() + '.' + (dt.getMonth() + 1) + '.' + dt.getDate() + ' (' + '일월화수목금토'[dt.getDay()] + ')'; }
  function canSeeSchedule() { return ADMIN || !!MEMBER.token; }   // 교회 일정은 로그인한 교인과 관리자에게만

  // '09:30' 모양으로 맞춤 (시트에 '오전 9:30'처럼 직접 적은 것도 읽음)
  function timeVal(v) {
    var m = String(v || '').trim().match(/^(오전|오후)?\s*(\d{1,2}):(\d{2})/);
    if (!m) return '';
    var h = +m[2];
    if (m[1] === '오후' && h < 12) h += 12;
    if (m[1] === '오전' && h === 12) h = 0;
    return (h > 23 || +m[3] > 59) ? '' : pad(h) + ':' + m[3];
  }
  function timeKo(t) { var h = +t.slice(0, 2); return (h < 12 ? '오전 ' : '오후 ') + ((h % 12) || 12) + ':' + t.slice(3); }
  function timeRange(d) { var a = timeVal(d['시간']), b = timeVal(d['끝시간']); return a ? timeKo(a) + (b ? ' ~ ' + timeKo(b) : '') : ''; }
  // 방문자가 자기 구글 캘린더에 일정을 담는 주소
  function gcalUrl(it) {
    var d = it.d, a = timeVal(d['시간']), b = timeVal(d['끝시간']), day = function (x) { return fmtDate(x).replace(/-/g, ''); }, dates;
    if (a) {
      var from = new Date(it.dt.getTime()), to;
      from.setHours(+a.slice(0, 2), +a.slice(3));
      if (b && b > a) { to = new Date(it.dt.getTime()); to.setHours(+b.slice(0, 2), +b.slice(3)); }
      else to = new Date(from.getTime() + 3600000);
      var stamp = function (x) { return day(x) + 'T' + pad(x.getHours()) + pad(x.getMinutes()) + '00'; };
      dates = stamp(from) + '/' + stamp(to);
    } else {
      var last = parseDate(d['끝날짜']) || it.dt;
      dates = day(it.dt) + '/' + day(new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1));
    }
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&ctz=Asia/Seoul&text=' + encodeURIComponent(d['이름'] || '') + '&dates=' + dates;
  }

  function collectItems(list, s) {
    var t = today(), showPast = (s['지난일정표시'] || '').trim() !== '' && show(s['지난일정표시']), items = [];
    var span = num(s['캘린더기간'], 60);
    list.concat(DATA.calendar || []).forEach(function (d) {
      var dt = parseDate(d['날짜']); if (!dt) return;
      var hidden = !show(d['표시']), diff = Math.round((dt - t) / DAY), end = parseDate(d['끝날짜']);
      if (diff < 0 && end && end >= t) diff = 0;                       // 며칠 동안 이어지는 일정은 끝날 때까지 '오늘'
      if (d.google && diff > span) return;                             // 구글 캘린더의 먼 일정은 정한 기간까지만
      if (!ADMIN && (hidden || (diff < 0 && !showPast))) return;
      items.push({ d: d, dt: dt, diff: diff, hidden: hidden });
    });
    items.sort(function (a, b) { return (a.dt - b.dt) || timeVal(a.d['시간']).localeCompare(timeVal(b.d['시간'])); });
    return items;
  }

  function ddEditBtn(it) {
    var ed = btn('✏️', 'adm-edit', function () { openDdayForm(it.d); });
    ed.title = '수정'; ed.setAttribute('aria-label', it.d['이름'] + ' 수정');
    return ed;
  }
  function calLink(it) {
    var a = el('a', 'dd-cal', '＋ 내 캘린더'); a.href = gcalUrl(it); a.target = '_blank'; a.rel = 'noopener';
    a.title = '내 구글 캘린더에 추가'; a.setAttribute('aria-label', it.d['이름'] + ' 일정을 내 구글 캘린더에 추가');
    return a;
  }

  // 목록형: 같은 날짜의 일정을 한 묶음으로
  function ddRow(it, s) {
    var href = safeUrl(it.d['링크']) || safeUrl(s['일정게시판링크']);
    var li = el('li', 'dr' + (it.diff < 0 ? ' past' : '') + ((it.hidden || it.over) ? ' hid' : ''));
    var box = el(href ? 'a' : 'div', 'dr-in'); if (href) { box.href = href; box.target = '_blank'; box.rel = 'noopener'; }
    box.appendChild(el('span', 'dd-time', timeVal(it.d['시간']) ? timeKo(timeVal(it.d['시간'])) : '종일'));
    var di = el('span', 'dd-ico'), pi = parseIcon(it.d['아이콘']);
    if (pi) di.appendChild(iconEl(pi.name)); else di.textContent = it.d['아이콘'] || '📌';
    box.appendChild(di);
    var tx = el('span', 'dr-tx');
    tx.appendChild(el('span', 'dd-name', it.d['이름']));
    var sub = [], b = timeVal(it.d['끝시간']), end = parseDate(it.d['끝날짜']);
    if (b) sub.push(timeKo(b) + '까지');
    if (end) sub.push((end.getMonth() + 1) + '월 ' + end.getDate() + '일까지');
    if (ADMIN && it.d.google) sub.push('구글 캘린더 일정');
    if (ADMIN && it.hidden) sub.push('숨김');
    if (ADMIN && it.over) sub.push('개수 제한으로 숨김');
    if (sub.length) tx.appendChild(el('small', null, sub.join(' · ')));
    box.appendChild(tx);
    li.appendChild(box);
    if (ADMIN) li.appendChild(ddEditBtn(it));
    else if (it.diff >= 0) li.appendChild(calLink(it));
    return li;
  }
  function ddGroups(host, items, s) {
    var key = '', inner = null, now = today(), n = 0;
    items.forEach(function (it) {
      var k = fmtDate(it.dt);
      if (k !== key) {
        key = k;
        var g = el('li', 'dg' + (it.diff === 0 ? ' today' : '') + (it.diff < 0 ? ' past' : ''));
        var h = el('div', 'dg-date');
        h.appendChild(el('strong', null, String(it.dt.getDate())));
        h.appendChild(el('span', 'dd-date', (it.dt.getFullYear() !== now.getFullYear() ? it.dt.getFullYear() + '년 ' : '') + (it.dt.getMonth() + 1) + '월 ' + '일월화수목금토'[it.dt.getDay()] + '요일'));
        h.appendChild(el('em', null, ddLabel(it.diff)));
        g.appendChild(h);
        inner = el('ul', 'dg-list'); g.appendChild(inner); host.appendChild(g);
        reveal(g, 'dg:' + k, n++);
      }
      inner.appendChild(ddRow(it, s));
    });
  }

  function renderDday(list, s) {
    var see = canSeeSchedule();
    document.querySelectorAll('.gnb a[href="#ddaySec"], .tabbar [data-tab=dday]').forEach(function (a) { a.hidden = !see; });
    var ul = $('ddayList');
    ul.textContent = ''; ul.className = 'dg-wrap';
    var note = $('gcalMsg'); if (note) note.remove();
    if (!see) { $('ddaySec').hidden = true; return; }
    var items = collectItems(list, s), max = parseInt(s['일정최대개수'], 10) || 0;
    $('ddaySec').hidden = items.length === 0 && !ADMIN;
    if (ADMIN && DATA.calendarError) { note = el('p', 'mf-note', '⚠️ ' + DATA.calendarError); note.id = 'gcalMsg'; ul.insertAdjacentElement('beforebegin', note); }
    if (!ADMIN && max > 0) items = items.slice(0, max);
    items.forEach(function (it, i) { it.over = ADMIN && max > 0 && i >= max; });
    ddGroups(ul, items, s);
  }

  /* ---- 앱 목록 ---- */
  var APPS = [], CATS = [], ALLCATS = [], cat = '전체';
  // 링크 박스의 색·투명도·글자색 적용 (시트의 '배경색' '투명도' '글자색' 칸)
  function hexRgb(c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }
  // 색·투명도·글자색 값으로 배경과 글자색을 계산 (앱 박스와 카테고리 상자가 함께 사용)
  function calcStyle(o) {
    var c = (o['배경색'] || '').trim(), hasC = /^#[0-9a-f]{6}$/i.test(c);
    var op = Math.min(100, Math.max(10, num(o['투명도'], 100)));
    if (!hasC && op >= 100) return null;
    var tc = (o['글자색'] || '').trim(), color = '', bg;
    if (hasC) {
      var rgb = hexRgb(c), lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
      bg = 'rgba(' + rgb.join(',') + ',' + (op / 100) + ')';
      if (op >= 50) color = lum < 0.6 ? '#ffffff' : '#1d2421';
    } else {
      bg = 'color-mix(in srgb, var(--card) ' + op + '%, transparent)';
    }
    if (tc === 'light') color = '#ffffff'; else if (tc === 'dark') color = '#1d2421';
    return { bg: bg, color: color };
  }
  function styleCard(card, a) {
    var s = calcStyle(a); if (!s) return;
    card.classList.add('custom'); card.style.background = s.bg;
    if (s.color) { card.style.color = s.color; card.classList.add('tinted'); }
  }
  function styleBox(box, o) {   // 카테고리 상자(제목 + 앱 칸 전체)
    var s = calcStyle(o); if (!s) return;
    box.classList.add('catbox'); box.style.background = s.bg;
    if (s.color) { box.style.color = s.color; box.classList.add('tinted'); }
  }
  function catInfo(name) {
    var l = DATA.categories || [];
    for (var i = 0; i < l.length; i++) if ((l[i]['이름'] || '').trim() === name) return l[i];
    return {};
  }
  function prepApps(list) {
    APPS = list.filter(function (a) { return a['이름'] && (ADMIN || (show(a['표시']) && (appUrl(a) || isLocked(a)))); })
      .map(function (a, i) { a._i = i; a._cat = a['카테고리'] || '기타'; return a; })
      .sort(function (a, b) { return byOrder(a, b) || a._i - b._i; });
    CATS = [];
    APPS.forEach(function (a) { if (CATS.indexOf(a._cat) < 0) CATS.push(a._cat); });
    ALLCATS = CATS.slice();   // 관리자에게는 아직 앱이 없는 카테고리도 보여 줍니다
    if (ADMIN) (DATA.categories || []).forEach(function (c) { var n = (c['이름'] || '').trim(); if (n && ALLCATS.indexOf(n) < 0) ALLCATS.push(n); });
    var chips = $('chips'); chips.textContent = '';
    ['전체'].concat(ALLCATS).forEach(function (c, ci) {
      var b = el('button', 'chip', c === '전체' ? txt('chips') : c); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('data-cat', c);
      b.addEventListener('click', function () { cat = c; renderApps(); swap(); });
      reveal(b, 'chip:' + c, ci);
      chips.appendChild(b);
    });
    if (cat !== '전체' && ALLCATS.indexOf(cat) < 0) cat = '전체';
    renderApps();
  }
  function renderApps() {
    var q = $('search').value.trim().toLowerCase();
    document.querySelectorAll('.chip').forEach(function (b) {
      var on = b.getAttribute('data-cat') === cat; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on));
    });
    var box = $('apps'); box.textContent = ''; box.classList.remove('skel-grid');
    var st0 = S(), rowMode = (st0['앱배열'] || '') === 'row', editing = ADMIN && EDITING;
    var en = (st0['앱영문제목'] || '').trim(), ko = (st0['앱한글제목'] || '').trim();
    $('appsTtl').hidden = !en && !ko; $('appsTtlEn').textContent = en; $('appsTtlKo').textContent = ko;
    var groups = {}, order = [];
    APPS.forEach(function (a) {
      if (cat !== '전체' && a._cat !== cat) return;
      if (q && (a['이름'] + ' ' + (a['설명'] || '') + ' ' + a._cat).toLowerCase().indexOf(q) < 0) return;
      if (!groups[a._cat]) { groups[a._cat] = []; order.push(a._cat); }
      groups[a._cat].push(a);
    });
    if (ADMIN && !q) ALLCATS.forEach(function (c) { if (!groups[c] && (cat === '전체' || cat === c)) { groups[c] = []; order.push(c); } });
    $('appsEmpty').hidden = order.length > 0;
    $('appsEmpty').textContent = ADMIN ? '아직 앱이 없습니다. [⚙️ 관리 메뉴] → [앱 추가]를 눌러 보세요.' : txt('appsEmpty');
    var canMove = ADMIN && !q && !rowMode;
    if (rowMode && order.length) {   // 한 줄 배열: 분류 제목 없이 모두 한 줄에
      var all = [];
      order.forEach(function (c) { all = all.concat(groups[c]); });
      groups = { '': all }; order = [''];
    }
    order.forEach(function (c) {
      var v = appView(c, rowMode), tile = v.m === 'photo', slide = rowMode || v.a === 'row';
      var sec2 = el('section', 'group shape-' + v.m + (v.c ? ' has-cols' : ''));
      if (v.z) sec2.style.setProperty('--ik', v.z / 100);
      if (v.c) {   // 한 줄 개수: 좁은 화면에서는 알아서 줄임
        var wide = v.m === 'list' ? 2 : (v.m === 'small' || v.m === 'round' ? 6 : 4);
        var tiny = v.m === 'list' ? 2 : (v.m === 'small' || v.m === 'round' ? 5 : 3);
        sec2.style.setProperty('--cols', v.c); sec2.style.setProperty('--tcols', Math.min(v.c, wide)); sec2.style.setProperty('--mcols', Math.min(v.c, tiny));
      }
      // 처음 보여 줄 개수 (검색·카테고리 선택·항목 편집 중에는 모두 보임)
      var list = groups[c], key = rowMode ? '*' : c, limited = v.n > 0 && !q && !editing && cat === '전체' && list.length > v.n;
      var shown = limited && !EXPANDED[key] ? list.slice(0, v.n) : list;
      if (!rowMode) styleBox(sec2, catInfo(c));
      var title = el('h3', 'group-title'); title.appendChild(el('span', null, c));
      if (ADMIN && !rowMode) {
        var mv = el('span', 'mv');
        if (canMove && cat === '전체' && CATS.indexOf(c) >= 0) {
          var up = btn('▲', 'adm-mini', function () { moveCategory(c, -1); }); up.title = '카테고리를 위로';
          var dn = btn('▼', 'adm-mini', function () { moveCategory(c, 1); }); dn.title = '카테고리를 아래로';
          up.disabled = CATS.indexOf(c) === 0; dn.disabled = CATS.indexOf(c) === CATS.length - 1;
          mv.appendChild(up); mv.appendChild(dn);
        }
        var ce = btn('✏️ 카테고리 수정', 'btn sm ghost', function () { openCategoryForm(c); });
        ce.setAttribute('aria-label', c + ' 카테고리 수정');
        var cv = btn('🎨 모양', 'btn sm ghost', function () { openCatViewForm(c); });
        cv.setAttribute('aria-label', c + ' 카테고리 모양');
        mv.appendChild(cv); mv.appendChild(ce); title.appendChild(mv);
      }
      if (!rowMode) { reveal(title, 'gt:' + c, 0); sec2.appendChild(title); }
      var grid = el('div', 'grid');
      shown.forEach(function (a, idx) {
        var cell = el('div', 'cell' + (!show(a['표시']) ? ' hid' : ''));
        if (!rowMode) reveal(cell, 'app:' + (a.ID || a['이름']), idx % 3);
        var kind = appKind(a), href = appUrl(a), locked = isLocked(a), vis = (a['공개범위'] || '').trim();
        var card = el('a', 'app'); if (href) card.href = href;
        styleCard(card, a);
        if (locked) {   // 교인 전용 앱: 비회원에게는 링크 없이 자물쇠만 보이고, 누르면 로그인 안내
          card.classList.add('locked'); card.setAttribute('role', 'button'); card.tabIndex = 0;
          var ask = function (e) { e.preventDefault(); openMemberLogin('교인 전용 앱입니다. 로그인해 주세요.'); };
          card.addEventListener('click', ask);
          card.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') ask(e); });
        } else if (kind === 'link') {
          if (show(a['새창'] || 'Y')) { card.target = '_blank'; card.rel = 'noopener'; }
        } else if (kind === 'board') {   // 주보 게시판: 화면 안의 게시판 페이지로 들어가기
          card.addEventListener('click', function (e) { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); openBoard(); });
        } else if (kind === 'sermon') {   // 설교 영상 페이지
          card.addEventListener('click', function (e) { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); openSermons(); });
        } else if (kind === 'about') {   // 교회 소개 페이지
          card.addEventListener('click', function (e) { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); openAbout(); });
        } else if (kind === 'news') {   // 교우소식 게시판
          card.addEventListener('click', function (e) { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); openNews(); });
        } else if (kind === 'worship') {   // 예배 안내 페이지
          card.addEventListener('click', function (e) { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); openWorship(); });
        } else if (kind === 'give') {   // 온라인 헌금 페이지
          card.addEventListener('click', function (e) { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); openGive(); });
        } else {   // 이미지/PDF: 화면 안의 보기 창으로 열기 (Ctrl·Shift 클릭이나 길게 누르기는 브라우저 기본 동작)
          card.addEventListener('click', function (e) { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); openViewer(a); });
        }
        var ic = el('span', 'app-ico');
        fillIcon(ic, a['아이콘'] || '', a['이름']);
        if (!tile && v.g === 'photo' && imgUrl(a['배경이미지'])) usePhoto(ic, a);
        if (tile) {   // 사진 타일: 실사 사진을 바탕에 깔고, 사진이 없으면 아이콘 색의 바탕
          card.classList.add((ic.className.match(/\bc-[a-z]+/) || ['c-navy'])[0]);
          var back = v.g === 'photo' ? imgUrl(a['배경이미지']) : '';
          if (back) {
            var bi = el('img', 'app-photo'); bi.alt = ''; bi.loading = 'lazy'; bi.src = back;
            bi.onerror = function () { this.remove(); };
            card.appendChild(bi);
          }
        }
        card.appendChild(ic);
        var tx = el('span', 'app-tx');
        tx.appendChild(el('strong', null, a['이름']));
        if (a['설명']) tx.appendChild(el('small', null, a['설명']));
        card.appendChild(tx);
        card.appendChild(el('span', 'go', '›'));
        if (locked) card.appendChild(el('span', 'app-vis', '🔒 교인 전용'));
        else if ((ADMIN || MEMBER.token) && vis) card.appendChild(el('span', 'app-vis', vis === 'member-hidden' ? '🔒 교인 전용 · 비회원에겐 숨김' : '🔒 교인 전용'));
        cell.appendChild(card);
        if (ADMIN) {
          if (!show(a['표시'])) cell.appendChild(el('span', 'badge', '숨김'));
          var tools = el('div', 'cell-tools');
          if (canMove) {
            var u = btn('▲', 'adm-mini', function () { moveApp(a, -1); }); u.title = '앞으로'; u.disabled = idx === 0;
            var d = btn('▼', 'adm-mini', function () { moveApp(a, 1); }); d.title = '뒤로'; d.disabled = idx === groups[c].length - 1;
            tools.appendChild(u); tools.appendChild(d);
          }
          var ed = btn('✏️', 'adm-edit static', function () { openAppForm(a); }); ed.title = '수정'; ed.setAttribute('aria-label', a['이름'] + ' 수정');
          tools.appendChild(ed);
          cell.appendChild(tools);
        }
        grid.appendChild(cell);
      });
      if (slide) sec2.appendChild(rowSlider(grid)); else sec2.appendChild(grid);
      if (limited) {
        var more = btn(EXPANDED[key] ? '접기 ▲' : '더 보기 (+' + (list.length - v.n) + ') ▼', 'btn sm ghost app-more', function () { EXPANDED[key] = !EXPANDED[key]; renderApps(); });
        more.setAttribute('aria-expanded', String(!!EXPANDED[key])); sec2.appendChild(more);
      }
      if (!rowMode && !groups[c].length) sec2.appendChild(btn('＋ 이 카테고리에 앱 추가', 'btn sm ghost cat-empty', function () { openAppForm(null, c); }));
      box.appendChild(sec2);
    });
    box.querySelectorAll('.row-rail').forEach(function (r) { r.dispatchEvent(new Event('scroll')); });
  }
  var EXPANDED = {};   // '더 보기'를 눌러 펼친 구역
  function catView(name) {
    try { var o = JSON.parse(catInfo(name)['보기'] || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; }
  }
  // 한 구역에 쓸 모양: 카테고리에 따로 정한 값이 있으면 그 값, 없으면 전체 설정
  function appView(name, merged) {
    var s = S(), o = merged ? {} : catView(name);
    function val(k, key) { return o[k] !== undefined && o[k] !== '' ? o[k] : s[key]; }
    var m = pick(APPSHAPES, val('m', '앱모양'));
    var g = o.g || (o.m === 'photo' ? 'photo' : (s['앱그림'] || (m === 'photo' ? 'photo' : 'icon')));
    return { m: m, g: g, a: o.a || 'grid', c: Math.min(8, Math.max(0, num(val('c', '앱열수'), 0))), n: Math.max(0, num(val('n', '앱개수'), 0)), z: o.z ? iconSize(o.z) : 0 };
  }
  // 아이콘 자리에 실사 사진 넣기 (사진을 못 불러오면 아이콘으로 되돌림)
  function usePhoto(ic, a) {
    ic.textContent = ''; ic.className = 'app-ico pic';
    var im = el('img'); im.alt = ''; im.loading = 'lazy'; im.src = imgUrl(a['배경이미지']);
    im.onerror = function () { ic.textContent = ''; ic.className = 'app-ico'; fillIcon(ic, a['아이콘'] || '', a['이름']); };
    ic.appendChild(im);
  }
  // 한 줄 배열: 좌우 단추와 밀어 넘기기
  function rowSlider(rail) {
    rail.classList.add('row-rail');
    var wrap = el('div', 'row-wrap');
    function page(dir) { rail.scrollBy({ left: dir * (rail.clientWidth + 16), behavior: MOTION ? 'smooth' : 'auto' }); }
    var pv = btn('‹', 'row-nav prev', function () { page(-1); }), nx = btn('›', 'row-nav next', function () { page(1); });
    pv.setAttribute('aria-label', '이전'); nx.setAttribute('aria-label', '다음');
    rail.addEventListener('scroll', function () {
      var max = rail.scrollWidth - rail.clientWidth;
      pv.hidden = nx.hidden = max <= 4;
      pv.disabled = rail.scrollLeft <= 4; nx.disabled = rail.scrollLeft >= max - 4;
    }, { passive: true });
    wrap.appendChild(pv); wrap.appendChild(rail); wrap.appendChild(nx);
    return wrap;
  }
  window.addEventListener('resize', function () { document.querySelectorAll('.row-rail').forEach(function (r) { r.dispatchEvent(new Event('scroll')); }); });
  // 카테고리를 바꾸거나 검색할 때 목록이 부드럽게 바뀌는 효과
  function swap() { var a = $('apps'); a.classList.remove('swap'); void a.offsetWidth; a.classList.add('swap'); }
  $('search').addEventListener('input', function () { renderApps(); swap(); });
  // 처음 불러오는 동안 빈 화면 대신 깜빡이는 자리표시
  function showSkeleton() {
    $('bannerSec').hidden = false; $('track').appendChild(el('div', 'slide skel'));
    var box = $('apps'); box.classList.add('skel-grid');
    for (var i = 0; i < 6; i++) box.appendChild(el('div', 'skel skel-card'));
  }

  /* ================= 관리자 기능 ================= */
  function call(payload) {
    payload.password = PW;
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json(); }, function () { throw new Error('인터넷 연결을 확인해 주세요.'); })
      .then(function (j) {
        if (!j.ok) {
          if (/비밀번호/.test(j.error || '') && payload.action !== 'login') logout(true);
          throw new Error(j.error || '저장하지 못했습니다.');
        }
        return j;
      });
  }
  function applyData(j) {
    if (j.data) { DATA = j.data; writeCache(DATA); render(); }
    if (j.warn) setTimeout(function () { toast(j.warn, 'err'); }, 150);
    return j;
  }
  function saveItem(sheet, item) { return call({ action: 'save', sheet: sheet, item: item }).then(applyData); }
  function deleteItem(sheet, id) { return call({ action: 'delete', sheet: sheet, id: id }).then(applyData); }
  function saveSettings(values) { return call({ action: 'setting', values: values }).then(applyData); }

  // 순서 바꾸기: 화면은 먼저 바꾸고, 저장이 실패하면 원래대로 되돌립니다.
  function reorderIds(sheet, ids) {
    var list = DATA[sheet], before = list.map(function (x) { return x['순서']; });
    ids.forEach(function (id, i) { list.forEach(function (x) { if (x.ID === id) x['순서'] = String(i + 1); }); });
    render();
    return call({ action: 'reorder', sheet: sheet, ids: ids }).then(applyData).catch(function (e) {
      list.forEach(function (x, i) { x['순서'] = before[i]; }); render(); toast(e.message, 'err');
    });
  }
  function seqByCats(cats) {
    var out = [];
    cats.forEach(function (c) { APPS.forEach(function (a) { if (a._cat === c) out.push(a); }); });
    return out;
  }
  function moveApp(a, dir) {
    var seq = seqByCats(CATS), block = seq.filter(function (x) { return x._cat === a._cat; });
    var i = block.indexOf(a), j = i + dir;
    if (j < 0 || j >= block.length) return;
    block[i] = block[j]; block[j] = a;
    var out = [];
    CATS.forEach(function (c) { (c === a._cat ? block : seq.filter(function (x) { return x._cat === c; })).forEach(function (x) { out.push(x.ID); }); });
    reorderIds('apps', out);
  }
  function moveCategory(c, dir) {
    var cats = CATS.slice(), i = cats.indexOf(c), j = i + dir;
    if (j < 0 || j >= cats.length) return;
    cats[i] = cats[j]; cats[j] = c;
    reorderIds('apps', seqByCats(cats).map(function (x) { return x.ID; }));
  }

  /* ---- 로그인/로그아웃 ---- */
  function login(pw) {
    PW = pw;
    return call({ action: 'login' }).then(function (j) {
      ADMIN = true; PENDING = j.pending || 0;
      try { sessionStorage.setItem('adminPw', pw); } catch (e) { }
      if (j.data) DATA = j.data;   // 관리자는 교인 전용 내용까지 모두 받음 (수정할 때 값이 비어 지워지는 일이 없도록)
      render();
    }).catch(function (e) { PW = ''; throw e; });
  }
  function logout(expired) {
    ADMIN = false; PW = ''; PENDING = 0;
    try { sessionStorage.removeItem('adminPw'); localStorage.removeItem('portalCache2'); } catch (e) { }
    closeModal(); if (DATA) { DATA = publicView(DATA); render(); } refreshData();
    toast(expired ? '비밀번호가 달라 관리자 모드가 종료되었습니다.' : '관리자 모드를 종료했습니다.');
  }
  function openLogin() {
    var inp = el('input'); inp.type = 'password'; inp.autocomplete = 'current-password'; inp.placeholder = '관리자 비밀번호';
    var form = el('form', 'mform');
    var lab = el('label', 'mf'); lab.appendChild(el('span', 'mf-l', '비밀번호')); lab.appendChild(inp); form.appendChild(lab);
    form.id = 'loginForm';
    var ok = el('button', 'btn', '로그인'); ok.type = 'submit'; ok.setAttribute('form', 'loginForm');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!inp.value) return;
      ok.disabled = true; ok.textContent = '확인 중…';
      login(inp.value).then(function () { closeModal(); toast('관리자 모드로 들어왔습니다.'); })
        .catch(function (err) { toast(err.message, 'err'); ok.disabled = false; ok.textContent = '로그인'; inp.select(); });
    });
    openModal('관리자 로그인', form, [ok]);
    setTimeout(function () { inp.focus(); }, 30);
  }

  var EDITING = false;   // 항목마다 붙는 연필·화살표는 '항목 편집'을 켰을 때만 보임
  function renderAdminChrome() {
    if (BD && BD.root) paintBoard();
    if (GV && GV.root && GV.adm !== ADMIN) paintGive();
    if (WS && WS.root && WS.adm !== ADMIN) paintWorship();
    if (NW && NW.root && NW.adm !== ADMIN) paintNews(true);
    if (AB && AB.root && AB.adm !== ADMIN) paintAbout(true);
    if (SM && SM.root && SM.adm !== ADMIN) paintSermons(true);   // 게시판이 열려 있으면 관리자 단추(올리기·수정)도 맞춰 바꿈
    var bar = $('adminBar'), link = $('adminLink');
    link.hidden = !API || ADMIN;
    bar.hidden = !ADMIN;
    ['bannerTools', 'ddayTools', 'appsTools', 'mapTools', 'mottoTools', 'photoTools', 'logoTools'].forEach(function (id) { var t = $(id); t.textContent = ''; t.hidden = true; });
    document.body.classList.toggle('is-admin', ADMIN);
    document.body.classList.toggle('editing', ADMIN && EDITING);
    if (!ADMIN) { EDITING = false; return; }
    bar.textContent = '';
    var in2 = el('div', 'wrap adminbar-in');
    in2.appendChild(el('span', 'adminbar-t', EDITING ? '✏️ 항목 편집 중 — 연필은 수정, ▲▼ 는 순서' : '🔧 관리자 모드'));
    var r = el('span', 'adminbar-r');
    r.appendChild(btn('⚙️ 관리 메뉴' + (PENDING ? ' (' + PENDING + ')' : ''), 'btn sm light', openAdminMenu));
    var ed = btn(EDITING ? '✔ 편집 끝내기' : '✏️ 항목 편집', 'btn sm ' + (EDITING ? 'light' : 'ghost-w'), function () { EDITING = !EDITING; renderAdminChrome(); renderApps(); });
    ed.setAttribute('aria-pressed', String(EDITING)); r.appendChild(ed);
    r.appendChild(btn('로그아웃', 'btn sm ghost-w', function () { logout(); }));
    in2.appendChild(r); bar.appendChild(in2);
    layoutVars();
  }
  // 모든 설정을 한곳에서
  function openAdminMenu() {
    var groups = [
      ['홈 화면', [['⚙️', '화면 설정', openSettingsForm], ['✏️', '글자 설정', function () { openTextForm(); }], ['🖼', '로고', openLogoForm], ['🖼', '배너 관리', openBannerManager], ['✏️', '교회 표어', openMottoForm]]],
      ['교회 앱', [['＋', '앱 추가', function () { openAppForm(null); }], ['🎨', '앱 모양 · 배열', openDecorForm], ['🗂', '카테고리 관리', openCategoryManager]]],
      ['주보', [['📰', '주보 올리기', function () { openBulletinForm(null); }], ['📋', '주보 게시판 열기', function () { openBoard(); }]]],
      ['설교 영상', [['🎬', '설교 올리기', function () { openSermonForm(null); }], ['📺', '설교 영상 페이지 열기', function () { openSermons(); }]]],
      ['교회 소개', [['✏️', '카테고리·이미지 고치기', function () { openAboutForm(0); }], ['＋', '카테고리 추가', function () { openAboutForm(-1); }], ['📄', '교회 소개 페이지 열기', function () { openAbout(); }]]],
      ['교우소식', [['✏️', '교우소식 글쓰기', function () { openNewsForm(null); }], ['👥', '교우소식 열기', function () { openNews(); }]]],
      ['예배 안내', [['⛪', '예배 안내 고치기', function () { openWorshipForm(); }], ['📄', '예배 안내 페이지 열기', function () { openWorship(); }]]],
      ['온라인 헌금', [['💝', '헌금 안내 고치기', function () { openGiveForm(); }], ['📄', '온라인 헌금 페이지 열기', function () { openGive(); }]]],
      ['교회 일정', [['＋', '일정 추가', function () { openDdayForm(null); }], ['📆', '구글 캘린더', openGcalForm]]],
      ['사진 · 지도', [['📷', '사진첩 연결', openPhotoForm], ['📍', '오시는 길', openMapForm]]],
      ['교인', [['👥', '교인 관리' + (PENDING ? ' (' + PENDING + ')' : ''), openMemberManager]]]
    ];
    var body = el('div', 'amenu');
    groups.forEach(function (g) {
      body.appendChild(el('h4', null, g[0]));
      var grid = el('div', 'amenu-grid');
      g[1].forEach(function (it) {
        grid.appendChild(btn(it[0] + ' ' + it[1], 'amenu-b', function () { closeModal(); it[2](); }));
      });
      body.appendChild(grid);
    });
    openModal('관리 메뉴', body, [btn('닫기', 'btn ghost', closeModal)], true);
  }
  // 머리글(+관리자 띠) 높이를 CSS가 알 수 있게 알려줍니다 (고정 메뉴가 서로 겹치지 않게)
  function layoutVars() {
    var t = document.querySelector('.top'), ab = $('adminBar'), r = document.documentElement.style;
    r.setProperty('--topH', t.offsetHeight + 'px');
    r.setProperty('--abH', (ab.hidden ? 0 : ab.offsetHeight) + 'px');
  }
  window.addEventListener('resize', layoutVars);
  window.addEventListener('load', layoutVars);
  if (window.ResizeObserver) {
    var ro = new ResizeObserver(layoutVars);
    ro.observe(document.querySelector('.top')); ro.observe($('adminBar'));
  }
  layoutVars();
  $('adminLink').addEventListener('click', openLogin);

  /* ---- 팝업(모달) ---- */
  var modalEl = null, modalKey = null, modalClose = null;
  function openModal(title, body, actions, wide) {
    closeModal();
    var bg = el('div', 'modal-bg');
    var m = el('div', 'modal' + (wide ? ' wide' : '')); m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', title);
    var head = el('div', 'modal-head'); head.appendChild(el('h3', null, title));
    var x = btn('✕', 'modal-x', closeModal); x.setAttribute('aria-label', '닫기'); head.appendChild(x);
    m.appendChild(head);
    var bd = el('div', 'modal-body'); bd.appendChild(body); m.appendChild(bd);
    if (actions && actions.length) { var ac = el('div', 'modal-actions'); actions.forEach(function (a) { ac.appendChild(a); }); m.appendChild(ac); }
    bg.appendChild(m);
    bg.addEventListener('mousedown', function (e) { if (e.target === bg && !bg.dataset.busy) closeModal(); });
    document.body.appendChild(bg); document.body.classList.add('modal-open');
    modalEl = bg; ADMINBUSY = true; clearInterval(timer);
    modalKey = function (e) { if (e.key === 'Escape' && !bg.dataset.busy) closeModal(); };
    document.addEventListener('keydown', modalKey);
    return m;
  }
  function closeModal() {
    if (!modalEl) return;
    modalEl.remove(); modalEl = null; document.body.classList.remove('modal-open');
    document.removeEventListener('keydown', modalKey);
    ADMINBUSY = false; restart();
    if (modalClose) { var cb = modalClose; modalClose = null; cb(); }
  }
  function busy(on) { if (modalEl) { if (on) modalEl.dataset.busy = '1'; else delete modalEl.dataset.busy; } }

  /* ---- 사진 올리기 ---- */
  function resizeImage(file, max) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var s = Math.min(1, max / Math.max(im.width, im.height));
        var c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var type = /png|webp|gif/.test(file.type) ? 'image/png' : 'image/jpeg';
        var data = c.toDataURL(type, 0.85);
        if (data.length > 3e6) { type = 'image/jpeg'; data = c.toDataURL(type, 0.8); }
        resolve({ mime: type, b64: data.split(',')[1] });
      };
      im.onerror = function () { URL.revokeObjectURL(url); reject(new Error('사진을 읽을 수 없습니다.')); };
      im.src = url;
    });
  }
  function uploadImage(file, max) {
    return resizeImage(file, max).then(function (r) {
      return call({ action: 'upload', name: file.name, mime: r.mime, data: r.b64 });
    }).then(function (j) { return j.url; });
  }

  /* ---- 입력 항목 만들기 ---- */
  function fText(label, val, o) {
    o = o || {};
    var w = el('label', 'mf'); w.appendChild(el('span', 'mf-l', label + (o.req ? ' *' : '')));
    var i = el('input'); i.type = o.type || 'text'; i.value = val || ''; if (o.ph) i.placeholder = o.ph; if (o.max) i.maxLength = o.max;
    w.appendChild(i);
    if (o.hint) w.appendChild(el('small', 'mf-h', o.hint));
    return { node: w, get: function () { return i.value.trim(); }, label: label, req: o.req, kind: o.kind };
  }
  function fCheck(label, val) {
    var w = el('label', 'mf check'); var i = el('input'); i.type = 'checkbox'; i.checked = !!val;
    w.appendChild(i); w.appendChild(el('span', null, label));
    return { node: w, get: function () { return i.checked ? 'Y' : 'N'; } };
  }
  function fDate(label, val, o) {
    o = o || {}; var d = parseDate(val);
    return fText(label, fmtDate(d), { type: 'date', req: o.req, hint: o.hint });
  }
  function fCategory(val) {
    var cats = ALLCATS.slice(), NEW = '__new__';
    var w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', '카테고리 *'));
    var sel = el('select');
    cats.forEach(function (c) { var o = el('option', null, c); o.value = c; sel.appendChild(o); });
    var on = el('option', null, '＋ 새 카테고리 만들기'); on.value = NEW; sel.appendChild(on);
    var txt = el('input'); txt.type = 'text'; txt.placeholder = '새 카테고리 이름'; txt.hidden = true; txt.maxLength = 30;
    if (val && cats.indexOf(val) >= 0) sel.value = val;
    else if (val) { sel.value = NEW; txt.hidden = false; txt.value = val; }
    else if (cats.length) sel.value = cats[0]; else { sel.value = NEW; txt.hidden = false; }
    sel.addEventListener('change', function () { txt.hidden = sel.value !== NEW; if (!txt.hidden) txt.focus(); });
    w.appendChild(sel); w.appendChild(txt);
    return { node: w, label: '카테고리', req: true, get: function () { return (sel.value === NEW ? txt.value : sel.value).trim(); } };
  }
  // 사진/이모지 칸: o.max(사진 최대 크기), o.emojis(이모지 고르기), o.noUpload
  function fImage(label, val, o) {
    o = o || {};
    var w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', label));
    var url = el('input'); url.type = 'text'; url.value = val || ''; url.placeholder = o.emojis ? '이모지를 고르거나 직접 입력' : '사진을 올리면 주소가 자동으로 들어갑니다';
    var prev = el('img', 'imgf-prev' + (o.bg ? ' bg-' + o.bg : '')); prev.alt = ''; prev.hidden = true;
    function sync() { var u = isEmoji(url.value) ? '' : imgUrl(url.value); prev.hidden = !u; if (u) prev.src = u; }
    url.addEventListener('input', sync); sync();
    if (o.emojis) {
      var row = el('div', 'emoji-row');
      EMOJIS.forEach(function (e) { row.appendChild(btn(e, 'emoji', function () { url.value = e; sync(); })); });
      w.appendChild(url); w.appendChild(row);
    } else w.appendChild(url);
    if (!o.noUpload) {
      var file = el('input'); file.type = 'file'; file.accept = 'image/*'; file.hidden = true;
      var up = btn('📷 사진 올리기', 'btn sm', function () { file.click(); });
      file.addEventListener('change', function () {
        var f = file.files[0]; if (!f) return;
        up.disabled = true; up.textContent = '올리는 중…'; busy(true);
        uploadImage(f, o.max || 1600).then(function (u) { url.value = u; sync(); toast('사진이 올라갔습니다.'); })
          .catch(function (e) { toast(e.message, 'err'); })
          .then(function () { up.disabled = false; up.textContent = '📷 사진 올리기'; busy(false); file.value = ''; });
      });
      var rowU = el('div', 'imgf-row'); rowU.appendChild(up); rowU.appendChild(file);
      rowU.appendChild(btn('지우기', 'btn sm ghost', function () { url.value = ''; sync(); }));
      rowU.appendChild(prev);
      w.appendChild(rowU);
    }
    if (o.hint) w.appendChild(el('small', 'mf-h', o.hint));
    return { node: w, get: function () { return url.value.trim(); }, kind: 'image' };
  }

  // 링크 박스 모양 편집: 색 고르기 + 투명도 + 글자색 + 미리보기
  function fStyle(a, o) {
    o = o || {};   // o.cat: 카테고리 상자 모양 편집 (미리보기와 안내 문구가 달라짐)
    var SW = ['#1f5e3b', '#2f7d52', '#2563eb', '#7c3aed', '#db2777', '#ea580c', '#f59e0b', '#64748b', '#111827', '#dcfce7', '#dbeafe', '#fef3c7'];
    var st = {
      bg: /^#[0-9a-f]{6}$/i.test(a['배경색'] || '') ? a['배경색'].toLowerCase() : '',
      op: Math.min(100, Math.max(10, num(a['투명도'], 100))),
      tc: (a['글자색'] === 'light' || a['글자색'] === 'dark') ? a['글자색'] : ''
    };
    var w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', o.cat ? '카테고리 상자 모양 (색 · 투명도)' : '박스 모양 (색 · 투명도)'));
    var stage = el('div', 'style-stage');
    var pv = el('div', o.cat ? 'pvbox' : 'app pv');
    var pi = el('span', 'app-ico', '🔗'), px = el('span', 'app-tx');
    px.appendChild(el('strong', null, o.cat ? '앱 이름' : '앱 이름 미리보기')); px.appendChild(el('small', null, '이렇게 보입니다'));
    var mini = el('div', 'app'); mini.appendChild(pi); mini.appendChild(px);
    if (o.cat) { pv.appendChild(el('h3', 'group-title', '카테고리 이름 미리보기')); var gm = el('div', 'grid'), cm = el('div', 'cell'); cm.appendChild(mini); gm.appendChild(cm); pv.appendChild(gm); }
    else { pv.appendChild(pi); pv.appendChild(px); }
    stage.appendChild(pv); w.appendChild(stage);

    var sw = el('div', 'sw-row'), colorIn = el('input'); colorIn.type = 'color'; colorIn.value = st.bg || '#2f7d52'; colorIn.setAttribute('aria-label', '직접 색 고르기');
    function update() {
      pv.className = o.cat ? 'pvbox' : 'app pv'; pv.removeAttribute('style');
      (o.cat ? styleBox : styleCard)(pv, { '배경색': st.bg, '투명도': st.op, '글자색': st.tc });
      sw.querySelectorAll('.sw').forEach(function (b) { b.classList.toggle('on', b.dataset.c === st.bg); });
    }
    sw.appendChild(btn('기본색', 'btn sm ghost', function () { st.bg = ''; update(); }));
    SW.forEach(function (c) {
      var b = btn('', 'sw', function () { st.bg = c; colorIn.value = c; update(); });
      b.dataset.c = c; b.style.background = c; b.title = c; b.setAttribute('aria-label', '색 ' + c); sw.appendChild(b);
    });
    colorIn.addEventListener('input', function () { st.bg = colorIn.value.toLowerCase(); update(); });
    sw.appendChild(colorIn); w.appendChild(sw);

    var opRow = el('label', 'op-row'), opL = el('span', null, '투명도 ' + st.op + '%');
    var rg = el('input'); rg.type = 'range'; rg.min = 10; rg.max = 100; rg.step = 5; rg.value = st.op;
    rg.addEventListener('input', function () { st.op = +rg.value; opL.textContent = '투명도 ' + st.op + '%'; update(); });
    opRow.appendChild(opL); opRow.appendChild(rg); w.appendChild(opRow);

    var tcRow = el('label', 'op-row'); tcRow.appendChild(el('span', null, '글자색'));
    var tcs = el('select'); [['', '자동 (색에 맞춰)'], ['dark', '진하게'], ['light', '밝게']].forEach(function (o) {
      var op = el('option', null, o[1]); op.value = o[0]; tcs.appendChild(op);
    });
    tcs.value = st.tc; tcs.addEventListener('change', function () { st.tc = tcs.value; update(); });
    tcRow.appendChild(tcs); w.appendChild(tcRow);

    var all = el('label', 'mf check'), ci = el('input'); ci.type = 'checkbox';
    all.appendChild(ci); all.appendChild(el('span', null, o.cat ? '이 카테고리 안의 모든 앱 박스에도 같은 모양 적용' : '같은 카테고리의 모든 앱에도 이 모양 적용'));
    w.appendChild(all);
    update();
    return { node: w, get: function () { return { bg: st.bg, op: st.op >= 100 ? '' : String(st.op), tc: st.tc, applyCat: ci.checked }; } };
  }

  // 움직임(반응형 효과) 세기 고르기: 컴퓨터/스마트폰 따로, 고르면 바로 화면에 적용되어 미리 볼 수 있음
  function fFx() {
    var s = S(), cur = { pc: fxClamp(s['움직임PC']), mobile: fxClamp(s['움직임모바일']), force: fxForce(s) };
    var LEVELS = [['0', '끔'], ['1', '약하게'], ['2', '보통'], ['3', '강하게']];
    var DESC = ['끔 — 움직임 없이 바로 나타납니다.', '약하게 — 부드럽게 나타나기만 합니다.', '보통 — 스크롤하면 아래에서 올라오며 나타나고, 마우스를 올리면 아이콘이 살짝 움직입니다.', '강하게 — 더 크게 움직이고, 컴퓨터에서는 마우스를 따라 카드가 기울어집니다.'];
    var w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', '움직임(반응형 효과) 세기'));
    w.appendChild(el('small', 'mf-h', '화면을 스크롤하거나 마우스를 올릴 때 요소가 움직이는 정도입니다. 고르면 바로 적용되니 뒤 화면을 스크롤해 보세요. [저장]을 눌러야 모든 사람에게 적용됩니다.'));
    var segs = {}, desc = el('small', 'mf-h fx-desc');
    function row(key, label) {
      var r = el('div', 'fxrow'); r.appendChild(el('span', 'fx-l', label + ((IS_PC === (key === 'pc')) ? '  ← 지금 보고 있는 기기' : '')));
      var seg = el('div', 'seg');
      LEVELS.forEach(function (l) {
        var b = el('button', null, l[1]); b.type = 'button'; b.dataset.v = l[0];
        b.addEventListener('click', function () { cur[key] = l[0]; desc.textContent = DESC[+l[0]]; sync(); preview(); });
        seg.appendChild(b);
      });
      r.appendChild(seg); w.appendChild(r); segs[key] = seg;
    }
    row('pc', '🖥 컴퓨터(PC)'); row('mobile', '📱 스마트폰·태블릿');
    w.appendChild(desc);
    var fl = el('label', 'mf check'), ci = el('input'); ci.type = 'checkbox'; ci.checked = cur.force;
    ci.addEventListener('change', function () { cur.force = ci.checked; preview(); });
    fl.appendChild(ci); fl.appendChild(el('span', null, '기기의 "애니메이션 끄기·움직임 줄이기" 설정이 켜져 있어도 효과를 보이기')); w.appendChild(fl);
    if (REDUCED) w.appendChild(el('p', 'mf-note', '⚠️ 이 기기는 "애니메이션 효과 끄기"가 켜져 있습니다. 위 칸을 체크하지 않으면 이 기기에서는 효과가 보이지 않습니다. (윈도우: 설정 → 접근성 → 시각 효과 → 애니메이션 효과)'));
    function sync() { ['pc', 'mobile'].forEach(function (k) { segs[k].querySelectorAll('button').forEach(function (b) { var on = b.dataset.v === cur[k]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); }); }
    function preview() {
      FXPREVIEW = { '움직임PC': cur.pc, '움직임모바일': cur.mobile, '움직임시스템무시': cur.force ? 'Y' : 'N' };
      SEEN = {}; render();
    }
    desc.textContent = DESC[+(IS_PC ? cur.pc : cur.mobile)]; sync();
    return { node: w, get: function () { return { pc: cur.pc, mobile: cur.mobile, force: cur.force }; } };
  }

  // 입력 팝업 공통: fields = [{k, f}], 저장/삭제 처리
  // PDF 올리기 (10MB 이하)
  function uploadPdf(file) {
    if (file.size > 10 * 1024 * 1024) return Promise.reject(new Error('PDF는 10MB 이하만 올릴 수 있습니다. (이 파일: ' + (file.size / 1048576).toFixed(1) + 'MB)'));
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(String(fr.result).split(',')[1]); };
      fr.onerror = function () { rej(new Error('파일을 읽을 수 없습니다.')); };
      fr.readAsDataURL(file);
    }).then(function (b64) { return call({ action: 'upload', name: file.name, mime: 'application/pdf', data: b64 }); })
      .then(function (j) { return j.url; });
  }

  // 앱을 눌렀을 때 열릴 것 고르기: 링크 주소 / 이미지 파일 / PDF 파일
  function fTarget(a) {
    var cur = appKind(a);
    var st = { type: cur, link: cur === 'link' ? (a['링크'] || '') : '', file: cur !== 'link' ? (a['파일'] || '') : '', fname: a['파일명'] || '' };
    var w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', '누르면 열리는 것 *'));
    var seg = el('div', 'seg');
    var linkP = el('div', 'fpanel'), fileP = el('div', 'fpanel');
    // 링크 칸
    var linkIn = el('input'); linkIn.type = 'text'; linkIn.value = st.link; linkIn.placeholder = 'https://...'; linkIn.setAttribute('aria-label', '연결할 주소');
    linkP.appendChild(linkIn);
    // 파일 칸
    var nameEl = el('div', 'fname'), prev = el('img', 'fprev'); prev.alt = ''; prev.hidden = true;
    var fileIn = el('input'); fileIn.type = 'file'; fileIn.hidden = true;
    var upBtn = btn('📎 파일 올리기', 'btn sm', function () { fileIn.click(); });
    var clr = btn('지우기', 'btn sm ghost', function () { st.file = ''; st.fname = ''; urlIn.value = ''; refresh(); });
    var row = el('div', 'imgf-row'); row.appendChild(upBtn); row.appendChild(clr); row.appendChild(fileIn);
    var urlIn = el('input'); urlIn.type = 'text'; urlIn.value = st.file; urlIn.placeholder = '또는 파일 주소 직접 입력'; urlIn.setAttribute('aria-label', '파일 주소');
    urlIn.addEventListener('input', function () { st.file = urlIn.value.trim(); if (!st.file) st.fname = ''; refresh(); });
    var hint = el('small', 'mf-h');
    fileP.appendChild(nameEl); fileP.appendChild(row); fileP.appendChild(prev); fileP.appendChild(urlIn); fileP.appendChild(hint);
    function refresh() {
      nameEl.textContent = st.file ? '📎 ' + (st.fname || '올려진 파일 (주소 입력)') : '아직 올린 파일이 없습니다.';
      var id = driveId(st.file), u = (st.type === 'image' && st.file) ? (id ? 'https://drive.google.com/thumbnail?id=' + id + '&sz=w400' : safeUrl(st.file)) : '';
      prev.hidden = !u; if (u) prev.src = u;
    }
    var boardP = el('div', 'fpanel');
    var BOARD_NOTE = '📰 이 앱을 누르면 [주보 게시판] 페이지가 열립니다. 주보 사진·PDF와 짧은 글은 게시판 안의 [＋ 주보 올리기] 버튼으로 올립니다. (게시판의 글은 로그인하지 않은 방문자도 볼 수 있습니다.)';
    function apply() {
      linkP.hidden = st.type !== 'link'; fileP.hidden = st.type !== 'image' && st.type !== 'pdf'; boardP.hidden = st.type !== 'board' && st.type !== 'sermon' && st.type !== 'give' && st.type !== 'worship' && st.type !== 'news' && st.type !== 'about'; boardP.textContent = ''; boardP.appendChild(el('p', 'mf-note', st.type === 'about' ? '⛪ 이 앱을 누르면 [교회 소개] 페이지가 열립니다. 위쪽에 카테고리(처음에는 담임목사 · 섬기는 분)가 나오고, 카테고리마다 이미지를 올립니다. 카테고리 추가·삭제·이름 바꾸기는 페이지 안의 [＋ 카테고리], [✏️ 이 카테고리 고치기]에서 합니다. (누구나 볼 수 있습니다.)' : st.type === 'news' ? '👥 이 앱을 누르면 [교우소식] 게시판이 열립니다. 글은 게시판 안의 [＋ 글쓰기] 버튼으로 올리며, 사진과 링크를 붙일 수 있습니다. (누구나 읽을 수 있고, 글쓰기는 관리자만 할 수 있습니다.)' : st.type === 'worship' ? '⛪ 이 앱을 누르면 [예배 안내] 페이지가 열립니다. 예배 이름·시간·장소는 관리자 메뉴의 [예배 안내 → 예배 안내 고치기]에서 언제든 바꿀 수 있습니다. (누구나 볼 수 있습니다.)' : st.type === 'give' ? '💝 이 앱을 누르면 [온라인 헌금] 페이지가 열립니다. 교회 계좌와 안내 문구가 나오고, 문구와 계좌는 관리자 메뉴의 [온라인 헌금 → 헌금 안내 고치기]에서 언제든 바꿀 수 있습니다. (누구나 볼 수 있습니다.)' : st.type === 'sermon' ? '🎬 이 앱을 누르면 [설교 영상] 페이지가 열립니다. 영상은 유튜브 주소만 붙여 넣으면 되고, 페이지 안의 [＋ 설교 올리기] 버튼으로 올립니다. 위에는 늘 최신 주일설교가, 아래에는 새벽예배·수요예배가 작은 그림으로 나옵니다. (누구나 볼 수 있습니다.)' : BOARD_NOTE));
      seg.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.t === st.type); b.setAttribute('aria-pressed', String(b.dataset.t === st.type)); });
      fileIn.accept = st.type === 'pdf' ? 'application/pdf,.pdf' : 'image/*';
      hint.textContent = st.type === 'pdf' ? 'PDF는 10MB 이하만 올릴 수 있습니다. 올린 파일은 구글 드라이브의 "한빛포털_이미지" 폴더에 저장됩니다.' : '📐 권장 크기: 주보·포스터는 1240×1754px(A4 세로), 가로 안내문은 1600×900px. 큰 사진은 자동으로 줄어서 올라갑니다. 올린 파일은 구글 드라이브의 "한빛포털_이미지" 폴더에 저장됩니다.';
      refresh();
    }
    [['link', '🔗 링크 주소'], ['image', '🖼 이미지 파일'], ['pdf', '📄 PDF 파일'], ['board', '📰 주보 게시판'], ['sermon', '🎬 설교 영상'], ['give', '💝 온라인 헌금'], ['worship', '⛪ 예배 안내'], ['news', '👥 교우소식'], ['about', '⛪ 교회 소개']].forEach(function (t) {
      var b = el('button', null, t[1]); b.type = 'button';
      b.addEventListener('click', function () {
        if (st.type !== 'link' && t[0] !== 'link' && st.type !== t[0]) { st.file = ''; st.fname = ''; urlIn.value = ''; }   // 이미지 ↔ PDF 로 바꾸면 올린 파일을 비움
        st.type = t[0]; apply();
      });
      b.dataset.t = t[0]; seg.appendChild(b);
    });
    fileIn.addEventListener('change', function () {
      var f = fileIn.files[0]; if (!f) return;
      var isPdf = st.type === 'pdf';
      if (isPdf ? !(f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) : !/^image\//.test(f.type)) { toast(isPdf ? 'PDF 파일을 골라 주세요.' : '이미지 파일을 골라 주세요.', 'err'); fileIn.value = ''; return; }
      upBtn.disabled = true; upBtn.textContent = '올리는 중…'; busy(true);
      (isPdf ? uploadPdf(f) : uploadImage(f, 2000)).then(function (u) { st.file = u; st.fname = f.name; urlIn.value = u; refresh(); toast('파일이 올라갔습니다.'); })
        .catch(function (e) { toast(e.message, 'err'); })
        .then(function () { upBtn.disabled = false; upBtn.textContent = '📎 파일 올리기'; busy(false); fileIn.value = ''; });
    });
    w.appendChild(seg); w.appendChild(linkP); w.appendChild(fileP); w.appendChild(boardP); apply();
    return { node: w, label: '연결', get: function () { return { type: st.type, link: linkIn.value.trim(), file: st.file.trim(), fname: st.fname }; } };
  }

  // 이미지/PDF 보기 창
  function openViewer(a) {
    var kind = appKind(a), url = appUrl(a), id = driveId(url), title = a['이름'] || '파일';
    var openUrl = id ? 'https://drive.google.com/file/d/' + id + '/view' : url;
    var dlUrl = id ? 'https://drive.google.com/uc?export=download&id=' + id : url;
    var same = false; try { same = new URL(url).origin === location.origin; } catch (e) { }
    var body = el('div', 'viewer-body');
    if (kind === 'image') {
      var box = el('div', 'viewer-imgbox'), img = el('img', 'viewer-img'); img.alt = title;
      img.src = id ? 'https://drive.google.com/thumbnail?id=' + id + '&sz=w2000' : url;
      img.addEventListener('click', function () { img.classList.toggle('zoom'); });
      img.onerror = function () { box.textContent = ''; box.appendChild(el('p', 'viewer-msg', '이미지를 불러올 수 없습니다. 아래 [새 창에서 열기]를 눌러 보세요.')); };
      box.appendChild(img); body.appendChild(box);
    } else if (id || same) {   // 구글 드라이브 또는 이 홈페이지 안의 PDF 는 창 안에서 보여 줌
      var fr = el('iframe', 'viewer-frame'); fr.title = title; fr.src = id ? 'https://drive.google.com/file/d/' + id + '/preview' : url;
      body.appendChild(fr);
    } else { window.open(url, '_blank', 'noopener'); return; }   // 그 밖의 주소는 새 창으로
    var acts = [
      btn('새 창에서 열기', 'btn ghost', function () { window.open(openUrl, '_blank', 'noopener'); }),
      btn('내려받기', 'btn ghost', function () { window.open(dlUrl, '_blank', 'noopener'); }),
      btn('닫기', 'btn', closeModal)
    ];
    var m = openModal(title, body, acts, true); m.classList.add('viewer');
  }

  var FORMSEQ = 0;
  function formModal(title, fields, o) {
    var form = el('form', 'mform');
    // 저장 버튼은 팝업 아래쪽(입력 칸 묶음 밖)에 있으므로 form 속성으로 이 입력 칸들과 연결해야 눌렀을 때 저장됩니다
    form.id = 'mform' + (++FORMSEQ);
    // 입력이 잘못되었을 때 이유를 팝업 안에 계속 보여주는 칸
    var errBox = el('div', 'm-err'); errBox.hidden = true; errBox.setAttribute('role', 'alert');
    form.appendChild(errBox);
    function fail(msg) { errBox.textContent = msg; errBox.hidden = false; toast(msg, 'err'); errBox.scrollIntoView({ block: 'nearest' }); }
    fields.forEach(function (x) { form.appendChild(x.f.node); });
    if (o.note) form.appendChild(el('p', 'mf-note', o.note));
    var save = el('button', 'btn', o.submitLabel || '저장'); save.type = 'submit'; save.setAttribute('form', form.id);
    var actions = [save];
    if (o.extra) o.extra.forEach(function (b) { actions.unshift(b); });
    var del;
    if (o.onDelete) {
      del = btn('삭제', 'btn danger', function () {
        if (!confirm('정말 삭제할까요? 되돌릴 수 없습니다.')) return;
        lock(true); o.onDelete().then(function () { closeModal(); toast('삭제되었습니다.'); if (o.after) o.after(); })
          .catch(function (e) { fail(e.message); lock(false); });
      });
      actions.unshift(del);
    }
    actions.push(btn('취소', 'btn ghost', function () { closeModal(); if (o.after) o.after(); }));
    function lock(on) { busy(on); save.disabled = on; if (del) del.disabled = on; save.textContent = on ? (o.busyLabel || '저장 중…') : (o.submitLabel || '저장'); }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      errBox.hidden = true;
      var vals = {};
      for (var i = 0; i < fields.length; i++) {
        var x = fields[i], v = x.f.get();
        if (x.f.req && !v) { fail('"' + x.f.label + '"을(를) 입력해 주세요.'); return; }
        if (x.f.kind === 'url' && v) {
          // 주소 앞에 https:// 를 빼먹었으면 자동으로 붙여 줍니다 (예: cafe.naver.com/hanbit)
          if (!/^https?:\/\//i.test(v) && /^[^\s\/:]+\.[^\s\/]+/.test(v)) v = 'https://' + v;
          if (!/^https?:\/\/\S+$/i.test(v)) { fail('"' + x.f.label + '"은 https:// 로 시작하는 인터넷 주소여야 합니다.'); return; }
        }
        vals[x.k] = v;
      }
      if (o.validate) { var msg = o.validate(vals); if (msg) { fail(msg); return; } }
      lock(true);
      o.onSave(vals).then(function (res) { closeModal(); if (o.successMsg !== '') toast(o.successMsg || '저장되었습니다.'); if (o.onDone) o.onDone(res); if (o.after) o.after(); })
        .catch(function (err) { fail(err.message || '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); lock(false); });
    });
    openModal(title, form, actions);
    var first = form.querySelector('input:not([type=hidden]):not([type=file]),select'); if (first) setTimeout(function () { first.focus(); }, 30);
  }

  /* ---- 앱 / 일정 / 배너 / 설정 입력창 ---- */
  var APPPHOTO_HINT = '📐 권장 크기 600×370px (가로로 긴 사진). 아이콘 자리에 넣으면 가운데 부분이 보이니 주인공을 가운데에 두세요. 직접 찍었거나 사용 허락을 받은 사진을 올려 주세요.';
  function openAppForm(a, presetCat, back) {
    var isNew = !a; a = a || (presetCat ? { '카테고리': presetCat } : {});
    formModal(isNew ? '앱 추가' : '앱 수정', [
      { k: '카테고리', f: fCategory(a['카테고리']) },
      { k: '이름', f: fText('앱 이름', a['이름'], { req: true, max: 40 }) },
      { k: '설명', f: fText('짧은 설명', a['설명'], { max: 80, ph: '예) 처음 오신 분 등록 양식' }) },
      { k: '__target', f: fTarget(a) },
      { k: '공개범위', f: fSelect('누가 볼 수 있나요?', (a['공개범위'] || '').trim(), [
        ['', '모두 (전체 공개)'],
        ['member', '교인만 (비회원에게는 🔒 로 보이고, 누르면 로그인 안내)'],
        ['member-hidden', '교인만 (비회원에게는 아예 보이지 않음)']
      ], '교인 전용으로 하면 비회원에게는 링크·파일 주소가 서버에서 아예 전송되지 않습니다.') },
      { k: '아이콘', f: fIcon('아이콘', a['아이콘'], { upload: true }) },
      { k: '배경이미지', f: fImage('실사 사진 (선택 · 그림을 [실사이미지]로 할 때)', a['배경이미지'], { max: 900, hint: APPPHOTO_HINT }) },
      { k: '__style', f: fStyle(a) },
      { k: '표시', f: fCheck('화면에 보이기 (끄면 숨겨집니다)', isNew ? true : show(a['표시'])) },
      { k: '새창', f: fCheck('새 창(탭)에서 열기', isNew ? true : show(a['새창'] || 'Y')) }
    ], {
      validate: function (v) {
        var t = v.__target;
        if (t.type === 'link') {
          if (!t.link) return '연결할 주소(링크)를 입력해 주세요.';
          if (!/^https?:\/\//i.test(t.link) && /^[^\s\/:]+\.[^\s\/]+/.test(t.link)) t.link = 'https://' + t.link;
          if (!/^https?:\/\/\S+$/i.test(t.link)) return '연결할 주소는 https:// 로 시작하는 인터넷 주소여야 합니다.';
        } else if (t.type !== 'board' && t.type !== 'sermon' && t.type !== 'give' && t.type !== 'worship' && t.type !== 'news' && t.type !== 'about') {
          if (!t.file) return (t.type === 'pdf' ? 'PDF' : '이미지') + ' 파일을 올리거나 파일 주소를 입력해 주세요.';
          if (!/^(https?:\/\/\S+|assets\/\S+)$/i.test(t.file)) return '파일 주소는 https:// 또는 assets/ 로 시작해야 합니다.';
        }
      },
      onSave: function (v) {
        var t = v.__target; delete v.__target;
        var isLink = t.type === 'link';
        var isBoard = t.type === 'board' || t.type === 'sermon' || t.type === 'give' || t.type === 'worship' || t.type === 'news' || t.type === 'about';
        v['종류'] = isLink ? '' : t.type; v['링크'] = isLink ? t.link : ''; v['파일'] = (isLink || isBoard) ? '' : t.file; v['파일명'] = (isLink || isBoard) ? '' : (t.fname || '');
        var st = v.__style; delete v.__style;
        v['배경색'] = st.bg; v['투명도'] = st.op; v['글자색'] = st.tc;
        if (a.ID) v.ID = a.ID;
        return saveItem('apps', v).then(function () {
          if (v['배경이미지'] && !(DATA.apps || []).some(function (x) { return x['배경이미지'] === v['배경이미지']; }))
            setTimeout(function () { toast('사진은 저장되지 않았습니다. 새 Code.gs를 [배포 관리 → 새 버전]으로 배포해 주세요.', 'err'); }, 200);
          if (!st.applyCat) return;
          var ids = (DATA.apps || []).filter(function (x) { return (x['카테고리'] || '기타') === v['카테고리'] && x.ID; })
            .map(function (x) { return x.ID; });
          if (ids.length < 2) return;
          return call({ action: 'style', ids: ids, values: { '배경색': st.bg, '투명도': st.op, '글자색': st.tc } }).then(applyData);
        });
      },
      onDelete: a.ID ? function () { return deleteItem('apps', a.ID); } : null,
      after: back
    });
  }
  // 카테고리 이름 바꾸기 + 상자 색·투명도 (안의 앱은 새 이름으로 자동 이동)
  function openCategoryForm(name) {
    var info = catInfo(name);
    formModal('카테고리 수정', [
      { k: '이름', f: fText('카테고리 이름', name, { req: true, max: 30, hint: '이미 있는 다른 카테고리 이름으로 바꾸면 두 카테고리가 하나로 합쳐집니다.' }) },
      { k: '__style', f: fStyle(info, { cat: true }) }
    ], {
      onSave: function (v) {
        var st = v.__style, newName = v['이름'];
        return call({ action: 'catSave', name: name, values: { '이름': newName, '배경색': st.bg, '투명도': st.op, '글자색': st.tc } })
          .then(applyData).then(function () {
            if (!st.applyCat) return;
            var ids = (DATA.apps || []).filter(function (x) { return (x['카테고리'] || '기타') === newName && x.ID; })
              .map(function (x) { return x.ID; });
            if (!ids.length) return;
            return call({ action: 'style', ids: ids, values: { '배경색': st.bg, '투명도': st.op, '글자색': st.tc } }).then(applyData);
          });
      }
    });
  }
  function openDdayForm(d) {
    if (d && d.google) { toast('구글 캘린더에서 가져온 일정입니다. 구글 캘린더에서 수정해 주세요.'); return; }
    var isNew = !d; d = d || {};
    formModal(isNew ? '일정 추가' : '일정 수정', [
      { k: '이름', f: fText('일정 이름', d['이름'], { req: true, max: 40, ph: '예) 성탄 감사예배' }) },
      { k: '날짜', f: fDate('날짜', d['날짜'], { req: true }) },
      { k: '시간', f: fText('시작 시간 (선택)', timeVal(d['시간']), { type: 'time', hint: '비워 두면 \'종일\' 일정으로 표시됩니다.' }) },
      { k: '끝시간', f: fText('끝나는 시간 (선택)', timeVal(d['끝시간']), { type: 'time' }) },
      { k: '아이콘', f: fIcon('아이콘', d['아이콘'], { noColor: true }) },
      { k: '링크', f: fText('눌렀을 때 이동할 주소 (선택)', d['링크'], { kind: 'url', ph: 'https://...', hint: '비워 두면 [화면 설정]의 "일정 게시판 주소"로 이동합니다.' }) },
      { k: '표시', f: fCheck('화면에 보이기', isNew ? true : show(d['표시'])) }
    ], {
      successMsg: '',
      validate: function (v) {
        if (v['끝시간'] && !v['시간']) return '끝나는 시간을 넣으려면 시작 시간도 넣어 주세요.';
        if (v['끝시간'] && v['끝시간'] <= v['시간']) return '끝나는 시간은 시작 시간보다 늦어야 합니다.';
      },
      onSave: function (v) {
        if (d.ID) v.ID = d.ID;
        return saveItem('dday', v).then(function (j) {
          // 예전 버전의 Code.gs 는 시간을 모른 채 저장하므로 확인해서 알려 줌
          var ok = !v['시간'] || (DATA.dday || []).some(function (x) { return x['이름'] === v['이름'] && timeVal(x['시간']) === v['시간']; });
          return { ok: ok, warn: j.warn };
        });
      },
      onDone: function (r) {
        if (!r.ok) toast('일정은 저장되었지만 시간은 저장되지 않았습니다. 새 Code.gs를 [배포 관리 → 새 버전]으로 배포해 주세요.', 'err');
        else if (!r.warn) toast('저장되었습니다.');
      },
      onDelete: d.ID ? function () { return deleteItem('dday', d.ID); } : null
    });
  }
  // 구글 캘린더 연결
  function openGcalForm() {
    var s = S();
    formModal('구글 캘린더 연결', [
      { k: '구글캘린더', f: fText('캘린더 ID', s['구글캘린더'], { max: 200, ph: '예) abc123@group.calendar.google.com', hint: '구글 캘린더 → 해당 캘린더의 [설정 및 공유] → [캘린더 통합]에 있는 \'캘린더 ID\'입니다. 비우면 연결이 끊깁니다.' }) },
      { k: '캘린더기간', f: fSelect('홈페이지에 보여 줄 기간', String(num(s['캘린더기간'], 60)), [['30', '앞으로 30일'], ['60', '앞으로 60일'], ['90', '앞으로 90일'], ['180', '앞으로 6개월'], ['365', '앞으로 1년']]) }
    ], {
      note: '⚠️ 이 캘린더의 일정 제목과 시간은 홈페이지에서 누구나 볼 수 있습니다. 개인 캘린더 말고 \'교회 일정\' 전용 캘린더를 만들어 연결해 주세요. (\'비공개\'로 표시한 일정은 가져오지 않습니다)',
      onSave: function (v) { return saveChecked({ '구글캘린더': v['구글캘린더'], '캘린더기간': v['캘린더기간'] }); }
    });
  }
  function openBannerForm(b, back) {
    var isNew = !b; b = b || {};
    formModal(isNew ? '배너 추가' : '배너 수정', [
      { k: '제목', f: fText('큰 글씨(제목)', b['제목'], { max: 60 }) },
      { k: '부제', f: fText('작은 글씨(부제)', b['부제'], { max: 100 }) },
      { k: '이미지', f: fImage('배너 사진 (주간 · 기본)', b['이미지'], { max: 1600, hint: '📐 권장 크기 1600×700px, 배너는 모두 같은 크기로. 컴퓨터 화면에서는 사진 맨 위쪽이 로고·메뉴 줄 뒤로 들어가므로, 위쪽 170px(1600 기준)에는 중요한 글자·얼굴을 두지 말고 배경만 이어 주세요. 좌우는 잘리지 않습니다. 견본: 설정방법.md 맨 아래 [배너 만드는 법]' }) },
      { k: '야간이미지', f: fImage('야간 모드 배너 사진 (선택)', b['야간이미지'], { max: 1600, bg: 'dark', hint: '📐 권장 크기 1600×700px (주간 배너와 같게, 위쪽 170px는 배경만). 비워 두면 위의 사진을 야간에도 그대로 씁니다.' }) },
      { k: '링크', f: fText('눌렀을 때 이동할 주소 (선택)', b['링크'], { kind: 'url', ph: 'https://...' }) },
      { k: '시작일', f: fDate('보이기 시작하는 날 (선택)', b['시작일']) },
      { k: '종료일', f: fDate('끝나는 날 (선택)', b['종료일'], { hint: '비워 두면 계속 보입니다.' }) },
      { k: '표시', f: fCheck('화면에 보이기', isNew ? true : show(b['표시'])) }
    ], {
      note: '사진은 1600×700px이 가장 잘 맞습니다. 위쪽 170px는 컴퓨터 화면에서 로고·메뉴 줄 뒤에 가려질 수 있으니 배경만 두고, 보여 주고 싶은 것은 그 아래에 두세요.',
      validate: function (v) { if (!v['제목'] && !v['이미지']) return '제목이나 사진 중 하나는 있어야 합니다.'; },
      after: function () { if (back) openBannerManager(); },
      onSave: function (v) { if (b.ID) v.ID = b.ID; return saveItem('banners', v); },
      onDelete: b.ID ? function () { return deleteItem('banners', b.ID); } : null
    });
  }
  function openBannerManager() {
    var list = (DATA.banners || []).slice().sort(byOrder), t = today();
    var body = el('div', 'bm');
    if (!list.length) body.appendChild(el('p', 'empty', '아직 배너가 없습니다.'));
    list.forEach(function (b, i) {
      var row = el('div', 'bm-row');
      var th = el('div', 'bm-th'); var u = imgUrl(b['이미지']);
      if (u) { var im = el('img'); im.alt = ''; im.src = u; th.appendChild(im); } else th.textContent = '🖼';
      row.appendChild(th);
      var tx = el('div', 'bm-tx'); tx.appendChild(el('strong', null, b['제목'] || '(제목 없음)'));
      var st = [];
      if (!show(b['표시'])) st.push('숨김');
      var s0 = parseDate(b['시작일']), e0 = parseDate(b['종료일']);
      if (s0 && t < s0) st.push('시작 전'); if (e0 && t > e0) st.push('기간 종료');
      if (b['시작일'] || b['종료일']) st.push((b['시작일'] || '') + ' ~ ' + (b['종료일'] || ''));
      tx.appendChild(el('small', null, st.length ? st.join(' · ') : '표시 중'));
      row.appendChild(tx);
      var tl = el('div', 'bm-tools');
      var up = btn('▲', 'adm-mini', function () { moveBanner(list, i, -1); }); up.disabled = i === 0;
      var dn = btn('▼', 'adm-mini', function () { moveBanner(list, i, 1); }); dn.disabled = i === list.length - 1;
      tl.appendChild(up); tl.appendChild(dn);
      tl.appendChild(btn('✏️ 수정', 'btn sm', function () { openBannerForm(b, true); }));
      row.appendChild(tl); body.appendChild(row);
    });
    openModal('배너 관리', body, [btn('＋ 새 배너 추가', 'btn', function () { openBannerForm(null, true); }), btn('닫기', 'btn ghost', closeModal)], true);
  }
  function moveBanner(list, i, dir) {
    var j = i + dir; if (j < 0 || j >= list.length) return;
    var a = list[i]; list[i] = list[j]; list[j] = a;
    reorderIds('banners', list.map(function (x) { return x.ID; })).then(openBannerManager);
  }
  function openSettingsForm() {
    var s = S();
    formModal('화면 설정', [
      { k: '교회명', f: fText('교회 이름', s['교회명'], { max: 40, hint: '로고가 없을 때와 브라우저 제목에 쓰입니다.' }) },
      { k: '상단메뉴표시', f: fCheck('맨 위 메뉴(소식 · 교회 앱 · 교회 일정) 보이기', show(s['상단메뉴표시'])) },
      { k: '일정게시판링크', f: fText('일정 게시판 주소', s['일정게시판링크'], { kind: 'url', ph: 'https://...', hint: '일정을 누르면 이동하는 게시판 주소입니다.' }) },
      { k: '일정최대개수', f: fText('화면에 보여 줄 일정 개수', s['일정최대개수'] || '0', { type: 'number', hint: '0 = 모두 보이기. 날짜가 가까운 일정부터 보입니다.' }) },
      { k: '하단문구', f: fText('맨 아래 문구', s['하단문구'], { max: 100 }) },
      { k: '배너전환초', f: fText('배너가 넘어가는 시간(초)', s['배너전환초'] || '5', { type: 'number' }) },
      { k: '지난일정표시', f: fCheck('지난 일정도 화면에 보이기 (D+3 처럼)', (s['지난일정표시'] || '').trim() !== '' && show(s['지난일정표시'])) },
      { k: '__fx', f: fFx() },
      { k: '__logo', f: { node: el('p', 'mf-note', '로고는 위쪽의 [🖼 로고] 버튼, 제목 문구와 글꼴은 [✏️ 글자 설정]에서 바꿉니다.'), get: function () { return ''; } } }
    ], {
      onSave: function (v) {
        delete v.__logo;
        var fx = v.__fx; delete v.__fx;
        v['움직임PC'] = fx.pc; v['움직임모바일'] = fx.mobile; v['움직임시스템무시'] = fx.force ? 'Y' : 'N';
        return saveSettings(v).then(function (j) {
          if (v['상단메뉴표시'] === 'N' && S()['상단메뉴표시'] !== 'N') throw new Error('메뉴 숨기기는 새 Code.gs를 [배포 관리 → 새 버전]으로 배포한 뒤에 저장됩니다.');
          return j;
        });
      }
    });
    modalClose = function () { FXPREVIEW = null; if (DATA) { SEEN = {}; render(); } };   // 저장하지 않고 닫으면 미리보기를 원래대로
  }
  /* ================= 글자 설정: 문구 · 글꼴 · 크기 · 굵기 · 색 ================= */
  // 글꼴: 위쪽의 '나눔' 글꼴은 사이트(fonts 폴더)에서 내려받는 무료 글꼴이라 어떤 기기에서도 똑같이 보입니다.
  // 아래쪽 기본 글꼴은 기기에 들어 있는 것을 쓰므로 기종에 따라 비슷한 모양으로 보일 수 있습니다.
  var FONT_LIST = [
    ['n-gothic', '나눔고딕 (무료 글꼴)', '"Nanum Gothic","Malgun Gothic","Apple SD Gothic Neo",sans-serif'],
    ['n-barun', '나눔바른고딕 (무료 글꼴)', '"Nanum Barun Gothic","Malgun Gothic","Apple SD Gothic Neo",sans-serif'],
    ['n-square', '나눔스퀘어 네오 (무료 글꼴)', '"Nanum Square Neo","Malgun Gothic","Apple SD Gothic Neo",sans-serif'],
    ['n-round', '나눔스퀘어 라운드 (무료 글꼴)', '"Nanum Square Round","Malgun Gothic","Apple SD Gothic Neo",sans-serif'],
    ['n-myeongjo', '나눔명조 (무료 글꼴)', '"Nanum Myeongjo",Batang,AppleMyungjo,"Noto Serif KR",serif'],
    ['n-barunpen', '나눔바른펜 (무료 글꼴)', '"Nanum Barun Pen","Malgun Gothic",sans-serif'],
    ['n-pen', '나눔손글씨 펜 (무료 글꼴)', '"Nanum Pen Script","Malgun Gothic",cursive'],
    ['n-brush', '나눔손글씨 붓 (무료 글꼴)', '"Nanum Brush Script",Gungsuh,"궁서",serif'],
    ['gothic', '맑은 고딕 / 애플 고딕', '"Malgun Gothic","맑은 고딕","Apple SD Gothic Neo","Noto Sans KR",sans-serif'],
    ['dotum', '돋움', 'Dotum,"돋움","Apple SD Gothic Neo",sans-serif'],
    ['gulim', '굴림', 'Gulim,"굴림","Apple SD Gothic Neo",sans-serif'],
    ['batang', '바탕 (명조)', 'Batang,"바탕",AppleMyungjo,"Noto Serif KR","Noto Serif CJK KR",serif'],
    ['gungsuh', '궁서 (붓글씨)', 'Gungsuh,"궁서",GungSeo,Batang,serif'],
    ['device', '기기 기본 글꼴', 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif']
  ];
  function fontCss(key) { for (var i = 0; i < FONT_LIST.length; i++) if (FONT_LIST[i][0] === key) return FONT_LIST[i][2]; return ''; }

  // k: 저장 이름, g: 묶음, n: 관리자에게 보이는 이름, sel: 적용할 화면 요소, pc/mo: 원래 글자 크기(컴퓨터/스마트폰)
  // def: 문구를 바꿀 수 있는 항목의 기본 문구, el: 문구를 넣을 요소, hide: 숨기기 가능, note: 안내
  var TEXT_ITEMS = [
    { k: 'chips', g: '교회 앱', n: '카테고리 선택 버튼', def: '전체', defLabel: "'전체' 버튼의 문구", sel: '.chips .chip', pc: '15px', mo: '15px' },
    { k: 'search', g: '교회 앱', n: '검색창', def: '앱 검색', defLabel: '검색창 안내 문구', sel: '#search', pc: '15px', mo: '16px' },
    { k: 'catTitle', g: '교회 앱', n: '카테고리 이름', sel: '#apps .group-title>span:first-child', pc: '17px', mo: '17px', note: '문구는 카테고리 옆 [카테고리 수정]에서 바꿉니다.' },
    { k: 'appName', g: '교회 앱', n: '앱 이름', sel: '#apps .app-tx strong', pc: '15.5px', mo: '14.5px', note: '문구는 각 앱의 연필 버튼에서 바꿉니다.' },
    { k: 'appDesc', g: '교회 앱', n: '앱 설명', sel: '#apps .app-tx small', pc: '12.5px', mo: '11.5px', note: '아주 좁은 휴대폰 화면에서는 설명이 숨겨집니다.' },
    { k: 'appsEmpty', g: '교회 앱', n: '앱이 없을 때 안내', def: '표시할 앱이 없습니다.', sel: '#appsEmpty', pc: '15px', mo: '15px' },

    { k: 'photoTitle', g: '최근 사진', n: '사진 영역 제목(한글)', def: '최근 교회 사진', el: '#photoSec .sec-title', sel: '#photoSec .sec-title', pc: '14px', mo: '13px' },
    { k: 'photoEyebrow', g: '최근 사진', n: '사진 영역 큰 영문 제목', def: 'GALLERY', el: '#photoSec .eyebrow', sel: '#photoSec .eyebrow', pc: '34px', mo: '26px', hide: true },
    { k: 'photoMore', g: '최근 사진', n: "'사진첩 전체 보기' 버튼", def: '사진첩 전체 보기', el: '#photoMore', sel: '#photoMore', pc: '14px', mo: '14px' },

    { k: 'mottoTitle', g: '교회 표어', n: '표어(글자)', sel: '#mottoSec .motto-title', pc: '40px', mo: '26px', note: '문구는 [표어 수정]에서 바꿉니다.' },
    { k: 'mottoEn', g: '교회 표어', n: '영어 표어', sel: '#mottoSec .motto-en', pc: '16px', mo: '13px', note: '문구는 [표어 수정]에서 바꿉니다.' },

    { k: 'mapTitle', g: '오시는 길', n: '지도 영역 제목(한글)', def: '교회 오시는 길', el: '#mapSec .sec-title', sel: '#mapSec .sec-title', pc: '14px', mo: '13px' },
    { k: 'mapEyebrow', g: '오시는 길', n: '지도 영역 큰 영문 제목', def: 'LOCATION', el: '#mapSec .eyebrow', sel: '#mapSec .eyebrow', pc: '34px', mo: '26px', hide: true },

    { k: 'ddTitle', g: '교회 일정', n: '일정 제목(한글)', def: '교회 일정', el: '#ddaySec .sec-title', sel: '#ddaySec .sec-title', pc: '14px', mo: '13px' },
    { k: 'ddEyebrow', g: '교회 일정', n: '일정 큰 영문 제목', def: 'SCHEDULE', el: '#ddaySec .eyebrow', sel: '#ddaySec .eyebrow', pc: '34px', mo: '26px', hide: true },
    { k: 'ddName', g: '교회 일정', n: '일정 이름', sel: '#ddaySec .dd-name', pc: '16.5px', mo: '15px' },
    { k: 'ddDate', g: '교회 일정', n: '일정 날짜', sel: '#ddaySec .dd-date', pc: '13px', mo: '11px' },

    { k: 'bannerTitle', g: '배너', n: '배너 큰 글씨', sel: '.slide .cap strong', pc: 'clamp(26px,3.6vw,48px)', mo: 'clamp(23px,7vw,32px)', note: '문구는 [배너 관리]에서 바꿉니다.' },
    { k: 'bannerSub', g: '배너', n: '배너 작은 글씨', sel: '.slide .cap span', pc: 'clamp(14px,1.4vw,18px)', mo: '14px', note: '문구는 [배너 관리]에서 바꿉니다.' },

    { k: 'navNews', g: '상단 메뉴', n: '메뉴 1 (컴퓨터)', def: '소식', el: '.gnb a[href="#bannerSec"]', sel: '.gnb a[href="#bannerSec"]', pc: '15.5px', mo: '15.5px' },
    { k: 'navDday', g: '상단 메뉴', n: '메뉴 3 (컴퓨터)', def: '교회 일정', el: '.gnb a[href="#ddaySec"]', sel: '.gnb a[href="#ddaySec"]', pc: '15.5px', mo: '15.5px' },
    { k: 'navApps', g: '상단 메뉴', n: '메뉴 2 (컴퓨터)', def: '교회 앱', el: '.gnb a[href="#appsSec"]', sel: '.gnb a[href="#appsSec"]', pc: '15.5px', mo: '15.5px' },

    { k: 'tabHome', g: '휴대폰 하단 메뉴', n: '하단 메뉴 1', def: '홈', el: '.tabbar [data-tab=home]>span:last-child', sel: '.tabbar [data-tab=home]>span:last-child', pc: '11.5px', mo: '11.5px' },
    { k: 'tabDday', g: '휴대폰 하단 메뉴', n: '하단 메뉴 3', def: '일정', el: '.tabbar [data-tab=dday]>span:last-child', sel: '.tabbar [data-tab=dday]>span:last-child', pc: '11.5px', mo: '11.5px' },
    { k: 'tabApps', g: '휴대폰 하단 메뉴', n: '하단 메뉴 2', def: '앱', el: '.tabbar [data-tab=apps]>span:last-child', sel: '.tabbar [data-tab=apps]>span:last-child', pc: '11.5px', mo: '11.5px' },
    { k: 'tabMember', g: '휴대폰 하단 메뉴', n: '하단 메뉴 4 (로그인 전)', def: '교인', sel: '#tabMemberLabel', pc: '11.5px', mo: '11.5px' },

    { k: 'footText', g: '맨 아래', n: '맨 아래 문구', sel: '#footText', pc: '14px', mo: '14px', note: '문구는 [화면 설정]의 "맨 아래 문구"에서 바꿉니다.' }
  ];
  var TEXT_SIZES = [70, 80, 90, 100, 110, 120, 130, 145, 160, 180];
  var TEXTPREVIEW = null;
  // 저장된 값(JSON 글자)을 읽으면서, 정해진 형식에 맞는 것만 받아들입니다.
  function parseTextCfg(raw) {
    var j = {}; try { j = JSON.parse(raw || '{}') || {}; } catch (e) { j = {}; }
    function clean(o) {
      var r = {}; if (!o || typeof o !== 'object') return r;
      if (typeof o.text === 'string' && o.text.trim()) r.text = o.text.trim().slice(0, 60);
      if (fontCss(o.font)) r.font = o.font;
      var z = Math.round(+o.size); if (z >= 60 && z <= 200 && z !== 100) r.size = z;
      if (/^[45678]00$/.test(String(o.weight))) r.weight = String(o.weight);
      if (/^#[0-9a-f]{6}$/i.test(o.color || '')) r.color = o.color;
      if (/^#[0-9a-f]{6}$/i.test(o.colorDark || '')) r.colorDark = o.colorDark;
      if (o.hide) r.hide = 1;
      return r;
    }
    var out = { all: clean(j.all), items: {} };
    TEXT_ITEMS.forEach(function (t) { var c = clean(j.items && j.items[t.k]); if (Object.keys(c).length) out.items[t.k] = c; });
    return out;
  }
  var TEXTCFG = { all: {}, items: {} };
  function txt(key) {
    var o = TEXTCFG.items[key]; if (o && o.text) return o.text;
    for (var i = 0; i < TEXT_ITEMS.length; i++) if (TEXT_ITEMS[i].k === key) return TEXT_ITEMS[i].def || '';
    return '';
  }
  function textCss(cfg) {
    var pc = [], mo = [], allK = (cfg.all.size || 100) / 100;
    if (cfg.all.font) pc.push(':root{--font:' + fontCss(cfg.all.font) + '}');
    if (allK !== 1) pc.push('body{font-size:calc(clamp(15px,.2vw + 14px,16px) * ' + allK + ')}');
    TEXT_ITEMS.forEach(function (t) {
      var o = cfg.items[t.k] || {}, d = [], k = Math.round(allK * (o.size || 100)) / 100;
      var sels = t.sel.split(',');
      function pre(p) { return sels.map(function (x) { return p + ' ' + x; }).join(','); }
      if (o.font) d.push('font-family:' + fontCss(o.font) + '!important');
      if (o.weight) d.push('font-weight:' + o.weight + '!important');
      if (k !== 1) {
        pc.push(pre('html body') + '{font-size:calc(' + t.pc + ' * ' + k + ')!important}');
        mo.push(pre('html body') + '{font-size:calc(' + t.mo + ' * ' + k + ')!important}');
      }
      if (o.hide) d.push('display:none!important');
      if (d.length) pc.push(pre('html body') + '{' + d.join(';') + '}');
      if (o.color) pc.push(pre('html[data-theme=light] body') + '{color:' + o.color + '!important}');
      if (o.colorDark) pc.push(pre('html[data-theme=dark] body') + '{color:' + o.colorDark + '!important}');
    });
    return pc.join('\n') + (mo.length ? '\n@media (max-width:760px){' + mo.join('\n') + '}' : '');
  }
  function applyTexts(s) {
    TEXTCFG = parseTextCfg(TEXTPREVIEW != null ? TEXTPREVIEW : s['글자설정']);
    var st = $('textStyle');
    if (!st) { st = el('style'); st.id = 'textStyle'; document.head.appendChild(st); }
    st.textContent = textCss(TEXTCFG);
    TEXT_ITEMS.forEach(function (t) {
      if (!t.el) return;
      var n = document.querySelector(t.el), v = txt(t.k);
      if (n && n.textContent !== v) n.textContent = v;
    });
    $('search').placeholder = txt('search'); $('search').setAttribute('aria-label', txt('search'));
  }

  // 관리자: 글자 설정 창. focusKey 를 주면 그 항목을 펼친 채로 엽니다.
  function openTextForm(focusKey) {
    var saved = S()['글자설정'] || '';
    var cfg = parseTextCfg(saved);
    var w = el('div', 'tx-form');
    function out() {
      var o = { all: cfg.all, items: {} };
      Object.keys(cfg.items).forEach(function (k) { if (Object.keys(cfg.items[k]).length) o.items[k] = cfg.items[k]; });
      return (Object.keys(o.all).length || Object.keys(o.items).length) ? JSON.stringify(o) : '';
    }
    var timer2 = null;
    function live() {   // 고르는 즉시 뒤의 화면에 적용 (저장하지 않고 닫으면 원래대로)
      clearTimeout(timer2);
      timer2 = setTimeout(function () { if (!document.body.contains(w)) return; TEXTPREVIEW = out(); SEEN = {}; render(); }, 150);
    }
    function select(label, val, opts, on) {
      var l = el('label', 'tx-f'); l.appendChild(el('span', null, label));
      var s = el('select'); opts.forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; s.appendChild(op); });
      s.value = val; s.addEventListener('change', function () { on(s.value); });
      l.appendChild(s); return l;
    }
    var FONT_OPTS = FONT_LIST.map(function (f) { return [f[0], f[1]]; });
    function sizeOpts(cur) {
      var list = TEXT_SIZES.slice(); if (list.indexOf(cur) < 0) { list.push(cur); list.sort(function (a, b) { return a - b; }); }
      return list.map(function (z) { return [String(z), z === 100 ? '기본 크기' : z + '%']; });
    }
    function colorField(label, o, key, fallback) {
      var box = el('div', 'tx-f'); box.appendChild(el('span', null, label));
      var row = el('div', 'tx-color');
      var ck = el('label'); var c = el('input'); c.type = 'checkbox'; c.checked = !!o[key]; ck.appendChild(c); ck.appendChild(el('span', null, '직접 정하기'));
      var pick = el('input'); pick.type = 'color'; pick.value = o[key] || fallback; pick.disabled = !o[key]; pick.setAttribute('aria-label', label);
      function set() { pick.disabled = !c.checked; if (c.checked) o[key] = pick.value; else delete o[key]; }
      c.addEventListener('change', function () { set(); box.dispatchEvent(new Event('txchange', { bubbles: true })); });
      pick.addEventListener('input', function () { set(); box.dispatchEvent(new Event('txchange', { bubbles: true })); });
      row.appendChild(ck); row.appendChild(pick); box.appendChild(row); return box;
    }
    function panel(t) {   // t 가 없으면 '전체 글자'
      var o = t ? (cfg.items[t.k] = cfg.items[t.k] || {}) : cfg.all;
      var d = el('details', 'tx-item'), sum = el('summary');
      var name = el('span', 'tx-n', t ? t.n : '전체 글자 (한꺼번에 바꾸기)'), cur = el('span', 'tx-cur');
      sum.appendChild(name); sum.appendChild(cur); d.appendChild(sum);
      var body = el('div', 'tx-body'); d.appendChild(body);
      function mark() {
        var changed = Object.keys(o).length > 0;
        d.classList.toggle('changed', changed);
        cur.textContent = (t && t.def ? (o.text || t.def) : '') + (changed ? ' · 변경됨' : '');
      }
      function changed() { mark(); live(); }
      function build() {
        body.textContent = '';
        if (t && t.def) {
          var l = el('label', 'tx-f wide'); l.appendChild(el('span', null, t.defLabel || '문구'));
          var i = el('input'); i.type = 'text'; i.maxLength = 60; i.value = o.text || ''; i.placeholder = t.def;
          i.addEventListener('input', function () { if (i.value.trim()) o.text = i.value.trim(); else delete o.text; changed(); });
          l.appendChild(i); l.appendChild(el('small', null, '비워 두면 "' + t.def + '"')); body.appendChild(l);
        }
        body.appendChild(select('글꼴', o.font || '', [['', t ? '전체 설정 따름' : '원래 글꼴']].concat(FONT_OPTS), function (v) { if (v) o.font = v; else delete o.font; changed(); }));
        body.appendChild(select('크기', String(o.size || 100), sizeOpts(o.size || 100), function (v) { if (+v !== 100) o.size = +v; else delete o.size; changed(); }));
        if (t) {
          body.appendChild(select('굵기', o.weight || '', [['', '원래 굵기'], ['400', '보통'], ['500', '약간 굵게'], ['700', '굵게'], ['800', '아주 굵게']], function (v) { if (v) o.weight = v; else delete o.weight; changed(); }));
          body.appendChild(colorField('글자색 (주간)', o, 'color', '#222222'));
          body.appendChild(colorField('글자색 (야간)', o, 'colorDark', '#e8edf3'));
          if (t.hide) {
            var h = el('label', 'tx-hide'), hc = el('input'); hc.type = 'checkbox'; hc.checked = !!o.hide;
            hc.addEventListener('change', function () { if (hc.checked) o.hide = 1; else delete o.hide; changed(); });
            h.appendChild(hc); h.appendChild(el('span', null, '이 글자는 화면에서 숨기기')); body.appendChild(h);
          }
          if (t.note) body.appendChild(el('p', 'tx-note', t.note));
        }
        body.appendChild(btn('이 항목 원래대로', 'btn sm ghost tx-reset', function () { Object.keys(o).forEach(function (k) { delete o[k]; }); build(); changed(); }));
      }
      body.addEventListener('txchange', changed);
      build(); mark();
      // 컴퓨터에서는 항목을 펼치면 뒤 화면도 그 글자가 있는 곳으로 이동합니다.
      if (t) d.addEventListener('toggle', function () {
        if (!d.open || window.innerWidth <= 760) return;
        var n = document.querySelector(t.sel.split(',')[0]);
        if (!n || !n.getClientRects().length || n.closest('.top,.tabbar')) return;
        window.scrollTo({ top: Math.max(0, n.getBoundingClientRect().top + window.pageYOffset - window.innerHeight * 0.35), behavior: MOTION ? 'smooth' : 'auto' });
      });
      return d;
    }
    w.appendChild(el('p', 'mf-note', '항목을 눌러 펼친 뒤 바꾸세요. 고르는 즉시 뒤 화면에 적용되며, [저장]을 눌러야 모든 사람에게 반영됩니다. 글꼴은 [나눔 무료 글꼴]을 고르면 모든 기기에서 똑같이 보입니다. (맑은 고딕·돋움 등 기본 글꼴은 기종에 따라 조금 다르게 보일 수 있습니다.)'));
    w.appendChild(panel(null));
    var group = '', target = null;
    TEXT_ITEMS.forEach(function (t) {
      if (t.g !== group) { group = t.g; w.appendChild(el('h4', 'tx-g', group)); }
      var d = panel(t); w.appendChild(d);
      if (t.k === focusKey) { d.open = true; target = d; }
    });
    var resetAll = btn('전체 원래대로', 'btn danger', function () {
      if (!confirm('모든 글자 설정을 처음 상태로 되돌릴까요? ([저장]을 눌러야 확정됩니다)')) return;
      cfg = { all: {}, items: {} };
      TEXTPREVIEW = ''; SEEN = {}; render();
      closeModal(); saveTexts('').then(function () { toast('글자를 원래대로 되돌렸습니다.'); }).catch(function (e) { toast(e.message, 'err'); });
    });
    formModal('글자 설정 (문구 · 글꼴)', [{ k: '__tx', f: { node: w, get: out } }], {
      extra: [resetAll],
      onSave: function (v) { return saveTexts(v.__tx); }
    });
    modalClose = function () { TEXTPREVIEW = null; if (DATA) { SEEN = {}; render(); } };
    if (target) setTimeout(function () { target.scrollIntoView({ block: 'start' }); var i = target.querySelector('input[type=text],select'); if (i) i.focus({ preventScroll: true }); }, 60);
  }
  function saveTexts(value) {
    return saveSettings({ '글자설정': value }).then(function (j) {
      // 예전 버전의 Code.gs 는 '글자설정'을 모른 채 '성공'으로 답하므로, 실제로 저장되었는지 확인합니다.
      if (value && (S()['글자설정'] || '') !== value) throw new Error('저장되지 않았습니다. Apps Script에 새 Code.gs를 붙여넣고 [배포 관리 → 새 버전]으로 다시 배포해 주세요.');
      return j;
    });
  }

  // 지금 보고 있는 구역을 상단 메뉴와 하단 메뉴에 표시
  (function spy() {
    var ids = ['bannerSec', 'appsSec', 'ddaySec', 'photoSec', 'mapSec'], tick = false;
    function on() {
      tick = false;
      var line = Math.min(window.innerHeight * 0.4, 360), cur = '';
      ids.forEach(function (id) { var n = $(id); if (n && !n.hidden && n.getBoundingClientRect().top <= line) cur = id; });
      document.querySelectorAll('.gnb a').forEach(function (a) { a.classList.toggle('cur', a.getAttribute('href') === '#' + cur); });
      var tab = cur === 'ddaySec' ? 'dday' : cur === 'appsSec' ? 'apps' : 'home';
      document.querySelectorAll('.tabbar [data-tab]').forEach(function (a) { a.classList.toggle('cur', a.getAttribute('data-tab') === tab); });
    }
    window.addEventListener('scroll', function () { if (!tick) { tick = true; setTimeout(on, 80); } }, { passive: true });
    window.addEventListener('load', on); on();
  })();

  // 로고 바꾸기: 주간(밝은 화면)용 / 야간(어두운 화면)용을 따로 올릴 수 있음
  function openLogoForm() {
    var s = S();
    formModal('로고 설정', [
      { k: '로고', f: fImage('주간(밝은 화면) 로고', s['로고'], { max: 800, bg: 'light', hint: '📐 권장 크기 가로 600×160px 안팎, 배경이 투명한 PNG. 비워 두면 기본 한빛은혜교회 로고를 씁니다.' }) },
      { k: '야간로고', f: fImage('야간(어두운 화면) 로고', s['야간로고'], { max: 800, bg: 'dark', hint: '📐 권장 크기 가로 600×160px 안팎, 배경이 투명한 PNG. 비워 두면 주간 로고의 색을 자동으로 반전해서 보여 줍니다. (글씨는 밝게, 별 색은 그대로) 직접 만든 야간용 로고가 있으면 올려 주세요.' }) }
    ], {
      note: '배경이 투명한 PNG, 가로로 긴 로고가 가장 깔끔합니다. 저장한 뒤 위쪽 주간/야간 버튼을 눌러 두 화면을 모두 확인해 보세요.',
      onSave: function (v) { return saveSettings({ '로고': v['로고'], '야간로고': v['야간로고'] }); }
    });
  }

  /* ================= 홈 화면에 설치 (앱처럼 사용) ================= */
  var deferredInstall = null;
  var UA = navigator.userAgent || '';
  var IS_IOS = /iphone|ipad|ipod/i.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var IS_ANDROID = /android/i.test(UA), IS_KAKAO = /KAKAOTALK/i.test(UA);
  // 카카오톡·네이버·페이스북 등 '앱 안의 브라우저'에서는 홈 화면 설치가 안 됨
  var IS_INAPP = IS_KAKAO || /NAVER\(inapp|FBAN|FBAV|Instagram|Line\/|DaumApps/i.test(UA);
  var BROWSER_NAME = IS_IOS ? '사파리' : '크롬';
  var BROWSER_WITH = IS_IOS ? '사파리로' : '크롬으로';   // '~로/으로' 받침 처리
  // 카카오톡 안에서 지금 주소를 기본 브라우저(크롬/사파리)로 한 번에 열어 줌
  function openExternal() { location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href.split('#')[0]); }
  function isStandalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; }
  function canInstallUI() { return !isStandalone() && (!!deferredInstall || IS_IOS || IS_ANDROID || IS_INAPP); }
  function updateInstallUI() { var on = canInstallUI(); $('installBtn').hidden = !on; $('installLink').hidden = !on; }
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredInstall = e; updateInstallUI(); });
  window.addEventListener('appinstalled', function () { deferredInstall = null; updateInstallUI(); toast('홈 화면에 설치되었습니다.'); });
  if (window.matchMedia) { var smq = matchMedia('(display-mode: standalone)'); if (smq.addEventListener) smq.addEventListener('change', updateInstallUI); }
  function installClick() {
    if (deferredInstall) {   // 크롬 등: 설치 창을 바로 띄움
      var p = deferredInstall; deferredInstall = null;
      p.prompt();
      Promise.resolve(p.userChoice).then(function (c) { if (c && c.outcome !== 'accepted') toast('나중에 다시 설치할 수 있습니다.'); })
        .catch(function () { }).then(updateInstallUI);
      return;
    }
    showInstallHelp();   // 설치 창을 띄울 수 없는 곳(아이폰, 카카오톡 안 등): 방법을 안내
  }
  function showInstallHelp() {
    var steps, note = '';
    if (IS_KAKAO) {
      steps = ['아래 [' + BROWSER_WITH + ' 열기] 버튼을 누릅니다.', '열린 화면에서 [📲 앱 설치]를 다시 눌러 설치합니다.', '버튼이 안 먹으면 화면 오른쪽 아래(또는 위)의 ⋮ 또는 … 를 눌러 ' + (IS_IOS ? '"Safari로 열기"' : '"다른 브라우저로 열기"') + '를 누르세요.'];
      note = '카카오톡 안에서 열면 설치할 수 없어요. ' + BROWSER_NAME + (IS_IOS ? '로' : '으로') + ' 열어야 합니다.';
    } else if (IS_INAPP) {
      steps = ['화면 오른쪽 위(또는 아래)의 ⋮ 또는 … 메뉴를 누릅니다.', '"다른 브라우저로 열기" 또는 "' + (IS_IOS ? 'Safari' : '크롬') + '에서 열기"를 누릅니다.', '열린 화면에서 [📲 앱 설치]를 다시 눌러 설치합니다.'];
      note = '이 앱 안에서는 설치할 수 없어요. ' + BROWSER_NAME + (IS_IOS ? '로' : '으로') + ' 열어 주세요.';
    } else if (IS_IOS) {
      steps = ['사파리 아래쪽의 공유 버튼 ⬆️ (네모에서 화살표가 나오는 모양)을 누릅니다.', '목록을 위로 올려 "홈 화면에 추가"를 누릅니다.', '오른쪽 위의 "추가"를 누르면 홈 화면에 아이콘이 생깁니다.'];
      note = '아이폰은 사파리에서만 설치할 수 있습니다. (크롬·네이버 앱 안에서는 안 돼요)';
    } else if (IS_ANDROID) {
      steps = ['크롬 오른쪽 위의 ⋮ 메뉴를 누릅니다.', '"홈 화면에 추가" 또는 "앱 설치"를 누릅니다.', '"설치"를 누르면 홈 화면에 아이콘이 생깁니다.'];
    } else {
      steps = ['주소창 오른쪽의 설치 아이콘(⊕)을 누르거나, 브라우저 메뉴에서 "앱 설치"를 선택합니다.'];
    }
    var body = el('div', 'inst');
    var ic = el('img', 'inst-ico'); ic.alt = '앱 아이콘'; ic.src = 'assets/icons/icon-192.png'; body.appendChild(ic);
    body.appendChild(el('p', null, '홈 화면에 설치하면 앱처럼 바로 열 수 있어요. 이 아이콘이 만들어집니다.'));
    var ol = el('ol'); steps.forEach(function (t) { ol.appendChild(el('li', null, t)); }); body.appendChild(ol);
    if (note) body.appendChild(el('p', 'mf-note', note));
    var acts = IS_KAKAO ? [btn(BROWSER_WITH + ' 열기', 'btn', openExternal), btn('닫기', 'btn ghost', closeModal)] : [btn('확인', 'btn', closeModal)];
    openModal('홈 화면에 설치하기', body, acts);
  }
  // 앱 안의 브라우저(카카오톡 등)로 들어왔을 때, 화면 맨 위에 자동으로 안내를 보여 줌
  function showInAppBar() {
    if (!IS_INAPP || isStandalone()) return;
    try { if (sessionStorage.getItem('inappClosed')) return; } catch (e) { }
    var bar = el('div', 'inapp-bar'); bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', '설치 안내');
    bar.appendChild(el('span', 'inapp-t', IS_KAKAO ? '📲 앱처럼 설치하려면 ' + BROWSER_NAME + (IS_IOS ? '로' : '으로') + ' 열어 주세요.' : '📲 이 앱 안에서는 설치할 수 없어요. 메뉴에서 "다른 브라우저로 열기"를 눌러 주세요.'));
    if (IS_KAKAO) bar.appendChild(btn(BROWSER_WITH + ' 열기', 'btn sm light', openExternal));
    var x = btn('✕', 'inapp-x', function () { bar.remove(); try { sessionStorage.setItem('inappClosed', '1'); } catch (e) { } });
    x.setAttribute('aria-label', '닫기'); bar.appendChild(x);
    document.body.insertBefore(bar, document.body.firstChild);
  }
  $('installBtn').addEventListener('click', installClick);
  $('installLink').addEventListener('click', installClick);
  updateInstallUI();
  showInAppBar();
  // 오프라인에서도 열리도록 서비스 워커 등록 (https 또는 localhost 에서만 동작)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { }); });
  }

  /* ================= 교인 가입 · 로그인 · 관리 ================= */
  function fSelect(label, val, opts, hint) {
    var w = el('label', 'mf'); w.appendChild(el('span', 'mf-l', label));
    var sel = el('select');
    opts.forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; sel.appendChild(op); });
    sel.value = val || ''; w.appendChild(sel);
    if (hint) w.appendChild(el('small', 'mf-h', hint));
    return { node: w, get: function () { return sel.value; } };
  }
  function setAttrs(f, attrs) { var i = f.node.querySelector('input'); Object.keys(attrs).forEach(function (k) { i.setAttribute(k, attrs[k]); }); return f; }
  function phoneOk(v) { return /^01[016789]\d{7,8}$/.test(String(v || '').replace(/\D/g, '')); }

  // 화면 맨 위 메뉴 아래의 작은 줄: 교인 로그인/가입 (로그인하면 이름·비밀번호 변경·로그아웃)
  function renderMemberNav() {
    var top = document.querySelector('.top'), row = $('memberRow');
    if (!row) { row = el('div', 'member-row'); row.id = 'memberRow'; top.appendChild(row); }
    row.textContent = '';
    if (!API) { row.hidden = true; return; }
    row.hidden = false;
    var in2 = el('div', 'wrap member-in');
    if (MEMBER.token) {
      in2.appendChild(el('span', 'mn-name', '👤 ' + (MEMBER.name || '교인') + '님'));
      in2.appendChild(btn('비밀번호 변경', 'mn-link', openMemberPassword));
      in2.appendChild(btn('로그아웃', 'mn-link', memberLogout));
    } else {
      in2.appendChild(el('span', 'mn-hint', '교인이신가요?'));
      in2.appendChild(btn('교인 로그인', 'mn-link', function () { openMemberLogin(); }));
      in2.appendChild(btn('교인 가입', 'mn-link', openMemberRegister));
    }
    row.appendChild(in2);
    layoutVars();
  }
  function memberLogout() {
    memberClear();
    if (DATA && !ADMIN) { DATA = publicView(DATA); render(); }
    refreshData();
    toast('로그아웃되었습니다.');
  }

  function openMemberLogin(note) {
    var ph = setAttrs(fText('휴대폰 번호', '', { req: true, ph: '010-1234-5678', max: 13 }), { inputmode: 'tel', autocomplete: 'tel', autocapitalize: 'off' });
    var pw = setAttrs(fText('비밀번호', '', { req: true, type: 'password', max: 40 }), { autocomplete: 'current-password' });
    var reg = btn('교인 가입 신청', 'btn ghost', function () { closeModal(); openMemberRegister(); });
    formModal('교인 로그인', [{ k: 'phone', f: ph }, { k: 'password', f: pw }], {
      note: note || '교인으로 가입하고 교회의 승인을 받으면 교인 전용 앱을 볼 수 있습니다.',
      submitLabel: '로그인', busyLabel: '확인 중…', successMsg: '', extra: [reg],
      validate: function (v) { if (!phoneOk(v.phone)) return '휴대폰 번호를 정확히 입력해 주세요. (예: 010-1234-5678)'; },
      onSave: function (v) {
        return mcall({ action: 'memberLogin', phone: v.phone, password: v.password }).then(function (j) {
          MEMBER.token = j.token; MEMBER.name = j.name; saveMember();
          if (!ADMIN && j.data) { DATA = j.data; }
          render(); return j;
        });
      },
      onDone: function () { toast((MEMBER.name || '교인') + '님, 환영합니다.'); }
    });
  }

  function openMemberRegister() {
    var nm = fText('이름', '', { req: true, max: 20 });
    var ph = setAttrs(fText('휴대폰 번호', '', { req: true, ph: '010-1234-5678', max: 13 }), { inputmode: 'tel', autocomplete: 'tel' });
    var pw = setAttrs(fText('비밀번호 (8자 이상)', '', { req: true, type: 'password', max: 40 }), { autocomplete: 'new-password' });
    var pw2 = setAttrs(fText('비밀번호 확인', '', { req: true, type: 'password', max: 40 }), { autocomplete: 'new-password' });
    var memo = fText('교인 확인용 메모 (선택)', '', { max: 80, ph: '예) 송파교구, 김철수 집사 소개', hint: '교회에서 교인인지 확인할 때 참고합니다.' });
    var agree = fCheck('개인정보 수집·이용에 동의합니다 (필수)', false);
    var hp = el('input'); hp.type = 'text'; hp.tabIndex = -1; hp.autocomplete = 'off'; hp.setAttribute('aria-hidden', 'true'); hp.className = 'hp';   // 자동 가입 프로그램(봇) 차단용 숨은 칸
    formModal('교인 가입 신청', [
      { k: 'name', f: nm }, { k: 'phone', f: ph }, { k: 'password', f: pw }, { k: 'password2', f: pw2 }, { k: 'memo', f: memo },
      { k: 'agree', f: agree }, { k: 'website', f: { node: hp, get: function () { return hp.value; } } }
    ], {
      note: '수집 항목: 이름, 휴대폰 번호, 비밀번호(암호화되어 저장), 확인용 메모. 교인 확인과 교인 전용 앱 제공에만 사용하며, 구글 드라이브의 비공개 파일에 보관됩니다. 삭제를 원하시면 교회로 요청해 주세요.',
      submitLabel: '가입 신청', busyLabel: '신청 중…', successMsg: '',
      validate: function (v) {
        if (!phoneOk(v.phone)) return '휴대폰 번호를 정확히 입력해 주세요. (예: 010-1234-5678)';
        if (v.password.length < 8) return '비밀번호는 8자 이상으로 정해 주세요.';
        if (v.password !== v.password2) return '비밀번호 확인이 일치하지 않습니다.';
        if (v.agree !== 'Y') return '개인정보 수집·이용에 동의해 주세요.';
      },
      onSave: function (v) { return mcall({ action: 'register', name: v.name, phone: v.phone, password: v.password, memo: v.memo, agree: true, website: v.website }); },
      onDone: function () {
        var b = el('div', 'inst');
        b.appendChild(el('p', null, '✅ 가입 신청이 접수되었습니다.'));
        b.appendChild(el('p', null, '교회에서 교인 여부를 확인한 뒤 승인해 드립니다. 승인되면 같은 휴대폰 번호와 비밀번호로 로그인하실 수 있습니다.'));
        openModal('가입 신청 완료', b, [btn('확인', 'btn', closeModal)]);
      }
    });
  }

  function openMemberPassword() {
    var o1 = setAttrs(fText('현재 비밀번호', '', { req: true, type: 'password', max: 40 }), { autocomplete: 'current-password' });
    var n1 = setAttrs(fText('새 비밀번호 (8자 이상)', '', { req: true, type: 'password', max: 40 }), { autocomplete: 'new-password' });
    var n2 = setAttrs(fText('새 비밀번호 확인', '', { req: true, type: 'password', max: 40 }), { autocomplete: 'new-password' });
    formModal('비밀번호 변경', [{ k: 'old', f: o1 }, { k: 'new', f: n1 }, { k: 'new2', f: n2 }], {
      submitLabel: '변경', busyLabel: '변경 중…', successMsg: '비밀번호가 변경되었습니다.',
      validate: function (v) { if (v.new.length < 8) return '새 비밀번호는 8자 이상으로 정해 주세요.'; if (v.new !== v.new2) return '새 비밀번호 확인이 일치하지 않습니다.'; },
      onSave: function (v) { return mcall({ action: 'memberPassword', token: MEMBER.token, old: v.old, new: v.new }).then(function (j) { MEMBER.token = j.token; saveMember(); return j; }); }
    });
  }

  // ---- 관리자: 교인 승인·관리 ----
  var STATUS_LABEL = { pending: '승인 대기', approved: '승인됨', rejected: '거절', blocked: '차단' };
  function openMemberManager() {
    var state = { list: null, filter: 'pending', err: '', temp: null };
    var body = el('div', 'mm');
    function load() {
      call({ action: 'memberList' }).then(function (j) { state.list = j.list; PENDING = j.pending; state.err = ''; draw(); renderAdminChrome(); })
        .catch(function (e) { state.err = e.message; draw(); });
    }
    function act(payload, okMsg) {
      call(payload).then(function (j) {
        state.list = j.list; PENDING = j.pending; if (j.temp) state.temp = { name: j.tempFor, pw: j.temp };
        draw(); renderAdminChrome(); if (okMsg) toast(okMsg);
      }).catch(function (e) { toast(e.message, 'err'); });
    }
    function count(st) { return (state.list || []).filter(function (m) { return st === 'all' || m.status === st || (st === 'closed' && (m.status === 'rejected' || m.status === 'blocked')); }).length; }
    function draw() {
      body.textContent = '';
      if (state.err) { body.appendChild(el('p', 'm-err', state.err)); return; }
      if (!state.list) { body.appendChild(el('p', 'empty', '불러오는 중…')); return; }
      if (state.temp) {
        var tb = el('div', 'mm-temp');
        tb.appendChild(el('strong', null, state.temp.name + '님의 임시 비밀번호: '));
        tb.appendChild(el('code', null, state.temp.pw));
        tb.appendChild(el('small', null, '이 창을 닫으면 다시 볼 수 없습니다. 본인에게 전달하고, 로그인 후 [비밀번호 변경]에서 바꾸도록 안내해 주세요.'));
        body.appendChild(tb);
      }
      var fl = el('div', 'mm-filter');
      [['pending', '승인 대기'], ['approved', '승인됨'], ['closed', '거절·차단'], ['all', '전체']].forEach(function (f) {
        var b = btn(f[1] + ' ' + count(f[0]), 'chip' + (state.filter === f[0] ? ' on' : ''), function () { state.filter = f[0]; draw(); });
        fl.appendChild(b);
      });
      body.appendChild(fl);
      var rows = state.list.filter(function (m) { return state.filter === 'all' || m.status === state.filter || (state.filter === 'closed' && (m.status === 'rejected' || m.status === 'blocked')); });
      if (!rows.length) body.appendChild(el('p', 'empty', state.filter === 'pending' ? '승인을 기다리는 교인이 없습니다.' : '해당하는 교인이 없습니다.'));
      rows.forEach(function (m) {
        var r = el('div', 'mm-row st-' + m.status);
        var info = el('div', 'mm-info');
        var h = el('div', 'mm-name'); h.appendChild(el('strong', null, m.name)); h.appendChild(el('span', 'mm-st', STATUS_LABEL[m.status] || m.status)); info.appendChild(h);
        info.appendChild(el('div', 'mm-sub', '📞 ' + m.phone + '  ·  신청 ' + (m.applied || '-') + (m.approved ? '  ·  승인 ' + m.approved : '')));
        if (m.memo) info.appendChild(el('div', 'mm-sub', '💬 ' + m.memo));
        if (m.adminMemo) info.appendChild(el('div', 'mm-sub mm-admin', '📝 ' + m.adminMemo));
        r.appendChild(info);
        var ac = el('div', 'mm-acts');
        var setSt = function (st, msg) { return function () { act({ action: 'memberSet', id: m.id, status: st }, msg); }; };
        if (m.status !== 'approved') ac.appendChild(btn('승인', 'btn sm', setSt('approved', m.name + '님을 승인했습니다.')));
        if (m.status === 'pending') ac.appendChild(btn('거절', 'btn sm ghost', setSt('rejected', '거절했습니다.')));
        if (m.status === 'approved') { ac.appendChild(btn('차단', 'btn sm ghost', function () { if (confirm(m.name + '님의 이용을 차단할까요? (로그인이 즉시 해제됩니다)')) act({ action: 'memberSet', id: m.id, status: 'blocked' }, '차단했습니다.'); })); ac.appendChild(btn('비밀번호 초기화', 'btn sm ghost', function () { if (confirm(m.name + '님의 비밀번호를 임시 비밀번호로 바꿀까요?')) act({ action: 'memberReset', id: m.id }); })); }
        ac.appendChild(btn('메모', 'btn sm ghost', function () { var t = prompt('관리자 메모 (교인에게는 보이지 않습니다)', m.adminMemo || ''); if (t !== null) act({ action: 'memberSet', id: m.id, adminMemo: t }); }));
        ac.appendChild(btn('삭제', 'btn sm danger', function () { if (confirm(m.name + '님의 가입 정보를 삭제할까요? 되돌릴 수 없습니다.')) act({ action: 'memberDelete', id: m.id }, '삭제했습니다.'); }));
        r.appendChild(ac); body.appendChild(r);
      });
    }
    openModal('교인 관리', body, [btn('닫기', 'btn', closeModal)], true);
    draw(); load();
  }

  // 모바일 하단 탭바: 홈 · 일정 · 앱 · 교인 (기존 로그인/메뉴 기능을 그대로 불러 씁니다)
  function renderTabbar() {
    var b = $('tabMember'), lab = $('tabMemberLabel');
    if (!b) return;
    b.hidden = !API;
    if (lab) lab.textContent = MEMBER.token ? '내 정보' : txt('tabMember');
  }
  function openMemberMenu() {
    var b = el('div', 'inst');
    b.appendChild(el('p', null, (MEMBER.name || '교인') + '님으로 로그인되어 있습니다.'));
    openModal('내 정보', b, [
      btn('비밀번호 변경', 'btn ghost', function () { closeModal(); openMemberPassword(); }),
      btn('로그아웃', 'btn ghost', function () { closeModal(); memberLogout(); }),
      btn('닫기', 'btn', closeModal)
    ]);
  }
  if ($('tabMember')) $('tabMember').addEventListener('click', function () { if (MEMBER.token) openMemberMenu(); else openMemberLogin(); });
  (function () {
    var home = document.querySelector('.tabbar [data-tab=home]');
    if (home) home.addEventListener('click', function (e) { e.preventDefault(); window.scrollTo({ top: 0, behavior: MOTION ? 'smooth' : 'auto' }); });
  })();

  /* ================= 아이콘 모음 · 앱 모양 ================= */
  var MORE_ICONS = {
    home: '<path d="M3.5 11 12 4l8.500 7"/><path d="M6 10v10h12V10"/><path class="a" d="M10 20v-5h4v5"/>',
    bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4z"/><path class="a" d="M10 21h4"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path class="a" d="M5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21"/>',
    video: '<rect x="3" y="6" width="12.500" height="12" rx="2"/><path class="a" d="m15.500 10.500 5.500-3v9l-5.500-3"/>',
    play: '<rect x="3" y="5" width="18" height="14" rx="3"/><path class="a" d="m10 9 5 3-5 3z"/>',
    tv: '<rect x="3" y="7" width="18" height="12" rx="2"/><path class="a" d="m8 3 4 4 4-4"/>',
    headphone: '<path d="M4 16v-4a8 8 0 0 1 16 0v4"/><rect x="4" y="14" width="4" height="6" rx="1.500"/><rect x="16" y="14" width="4" height="6" rx="1.500"/>',
    bible: '<path d="M5 19V5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0 0 4h12v-4"/><path class="a" d="M12 6.500v7M9.500 9h5"/>',
    dove: '<path d="M3 13c4 0 5-2 6-5 1 3 3 4 6 4 0-3 2-5 4-5l2 1-2 2c0 6-4 9-8 9H6l3-3c-3 0-5-1-6-3z"/>',
    gift: '<rect x="4" y="9" width="16" height="11" rx="1"/><path d="M3 9h18M12 9v11"/><path class="a" d="M12 9C9 9 7 7.500 8 5.500S12 6 12 9c0-3 3-5.500 4-3.500S15 9 12 9z"/>',
    money: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle class="a" cx="12" cy="12" r="3"/>',
    card: '<rect x="3" y="5.500" width="18" height="13" rx="2"/><path class="a" d="M3 10h18M7 15h4"/>',
    map: '<path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z"/><circle class="a" cx="12" cy="10" r="2.500"/>',
    bus: '<rect x="5" y="4" width="14" height="13" rx="3"/><path class="a" d="M5 11h14"/><path d="M8 17v3M16 17v3"/>',
    car: '<path d="M4 16v-4l2-5h12l2 5v4z"/><path d="M4 12h16M7 16v3M17 16v3"/>',
    star: '<path d="m12 3.500 2.600 5.400 5.900.8-4.300 4.100 1.100 5.800L12 16.800l-5.300 2.800 1.100-5.800-4.300-4.100 5.900-.8z"/>',
    flag: '<path d="M6 21V4"/><path class="a" d="M6 5h12l-3 4 3 4H6"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path class="a" d="M3 12h18M12 3c3.500 3.500 3.500 14.500 0 18-3.500-3.500-3.500-14.500 0-18z"/>',
    news: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 9h3v8a2 2 0 0 1-3 2"/><path class="a" d="M7 9h7M7 13h7"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><path class="a" d="M4 6h.5M4 12h.5M4 18h.5"/>',
    edit: '<path d="M5 4h9M5 4v16h14v-8"/><path class="a" d="m10 14 8.500-9 2 2-8.500 9H10z"/>',
    person: '<circle cx="10" cy="8" r="4"/><path d="M3 21a7 7 0 0 1 14 0"/><path class="a" d="M18 7v6M15 10h6"/>',
    baby: '<circle cx="12" cy="12" r="8"/><path class="a" d="M9 14c1.500 2 4.500 2 6 0"/><path d="M9 10h.5M15 10h.5M12 4c2 0 2 2 0 2.500"/>',
    coffee: '<path d="M5 10h12v5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z"/><path d="M17 11h1.500a2.500 2.500 0 0 1 0 5H17"/><path class="a" d="M9 3v3M13 3v3"/>',
    chart: '<path d="M4 4v16h16"/><path class="a" d="M8 16v-4M12 16V8M16 16v-6"/>',
    shield: '<path d="M12 3 5 6v6c0 5 3.500 7.500 7 9 3.500-1.500 7-4 7-9V6z"/><path class="a" d="m9 12 2 2 4-4"/>'
  };
  Object.keys(MORE_ICONS).forEach(function (k) { ICONS[k] = MORE_ICONS[k]; });
  var ICON_PICK = [
    ['church', '교회'], ['cross', '십자가'], ['bible', '성경'], ['book', '책'], ['pray', '기도'], ['dove', '비둘기'], ['candle', '촛불'], ['music', '찬양'], ['mic', '설교'], ['headphone', '듣기'],
    ['play', '영상'], ['video', '카메라'], ['tv', '방송'], ['camera', '사진'], ['image', '앨범'], ['news', '주보'], ['paper', '소식'], ['megaphone', '광고'], ['bell', '알림'], ['calendar', '일정'],
    ['memo', '신청'], ['edit', '작성'], ['list', '목록'], ['check', '확인'], ['mail', '편지'], ['chat', '대화'], ['phone', '전화'], ['link', '링크'], ['globe', '홈페이지'], ['home', '집'],
    ['users', '모임'], ['family', '가족'], ['person', '새가족'], ['user', '개인'], ['baby', '유아'], ['grad', '교육'], ['sprout', '양육'], ['heart', '사랑'], ['hearthand', '섬김'], ['raise', '청년'],
    ['money', '헌금'], ['card', '계좌'], ['gift', '선물'], ['party', '행사'], ['tent', '수련회'], ['tree', '성탄'], ['bowl', '식사'], ['coffee', '카페'], ['map', '오시는 길'], ['bus', '버스'],
    ['car', '주차'], ['star', '추천'], ['flag', '선교'], ['building', '시설'], ['lock', '비공개'], ['shield', '안전'], ['chart', '현황'], ['file', '문서'], ['clip', '첨부'], ['gear', '설정']
  ];
  var ICON_COLORS = [['blue', '파랑'], ['sky', '하늘'], ['teal', '청록'], ['green', '초록'], ['amber', '노랑'], ['orange', '주황'], ['rose', '분홍'], ['purple', '보라'], ['slate', '회색'], ['navy', '남색']];
  var APPLAYOUTS = [['group', '카테고리별', '분류 제목 아래에 차례로'], ['row', '한 줄 넘기기', '한 줄에 5개씩 좌우로 넘기기']];
  var APPSHAPES = [['card', '카드', '흰 상자 안에 아이콘과 이름'], ['round', '아이콘만', '상자 없이 아이콘과 이름'], ['list', '가로 목록', '왼쪽 아이콘, 오른쪽 설명'], ['small', '작게 모아보기', '휴대폰 홈 화면처럼 4칸'], ['photo', '사진 타일', '실사 사진 위에 흰 아이콘과 이름']];
  var ICONSTYLES = [['soft', '파스텔'], ['solid', '컬러'], ['line', '단색 선'], ['none', '배경 없음'], ['emoji', '이모지']];
  function iconSize(v) { return Math.min(140, Math.max(70, Math.round(num(v, 100)))); }
  var ICONSTYLE = 'soft';
  function pick(list, v) { v = (v || '').trim(); return list.some(function (x) { return x[0] === v; }) ? v : list[0][0]; }
  function parseIcon(v) {
    var m = /^i:([a-z]+)(?::([a-z]+))?$/.exec(String(v || '').trim());
    return (m && Object.prototype.hasOwnProperty.call(ICONS, m[1])) ? { name: m[1], color: m[2] || '' } : null;
  }
  function autoColor(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return ICON_COLORS[h % 8][0]; }
  function fillIcon(box, raw, name) {
    if (raw && !parseIcon(raw) && !isEmoji(raw) && imgUrl(raw)) { var im = el('img'); im.alt = ''; im.loading = 'lazy'; im.src = imgUrl(raw); box.appendChild(im); return; }
    var p = parseIcon(raw), emo = (!p && raw && !/^i:/.test(raw)) ? raw : '';
    if (ICONSTYLE === 'emoji' && emo) { box.className += ' noicon emo'; box.textContent = emo; return; }
    var key = p ? p.name : (emo ? EMOJI_ICON[emo.replace(/\uFE0F/g, '')] : 'link');
    box.className += ' c-' + ((p && p.color) || autoColor(String(name || '')));
    if (key) box.appendChild(iconEl(key)); else box.textContent = emo;
  }
  function applyDecor(s) {
    ICONSTYLE = pick(ICONSTYLES, s['아이콘스타일']);
    var box = $('apps');
    box.classList.toggle('arr-row', (s['앱배열'] || '') === 'row');
    ICONSTYLES.forEach(function (x) { box.classList.toggle('ico-' + x[0], x[0] === ICONSTYLE); });
    box.style.setProperty('--ik', iconSize(s['아이콘크기']) / 100);
  }
  // 아이콘 고르기 칸: 그림 + 색, 또는 직접 올린 사진·이모지
  function fIcon(label, val, o) {
    var cur = parseIcon(val), st = { name: cur ? cur.name : '', color: cur ? cur.color : '' };
    var w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', label));
    var grid = el('div', 'icon-grid'), colors = el('div', 'icon-colors');
    var custom = fImage(o.upload ? '또는 직접 올린 사진 · 이모지 (넣으면 위 선택 대신 사용)' : '또는 이모지 직접 입력', cur ? '' : (val || ''), { noUpload: !o.upload, max: 256, hint: o.upload ? '📐 권장 크기 256×256px 정사각형, 배경이 투명한 PNG.' : '' });
    var input = custom.node.querySelector('input[type=text]'); input.placeholder = '비워 두면 위에서 고른 아이콘';
    function mark() {
      grid.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', !input.value && b.dataset.n === st.name); b.setAttribute('aria-pressed', String(b.classList.contains('on'))); });
      colors.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.c === st.color); });
      grid.className = 'icon-grid c-' + (st.color || 'blue');
    }
    ICON_PICK.forEach(function (it) {
      var b = el('button', 'icon-opt'); b.type = 'button'; b.dataset.n = it[0]; b.title = it[1];
      b.appendChild(iconEl(it[0])); b.appendChild(el('small', null, it[1]));
      b.addEventListener('click', function () { st.name = it[0]; input.value = ''; input.dispatchEvent(new Event('input')); mark(); });
      grid.appendChild(b);
    });
    if (!o.noColor) {
      [['', '자동']].concat(ICON_COLORS).forEach(function (c) {
        var b = el('button', 'icon-color' + (c[0] ? ' c-' + c[0] : ' auto'), c[0] ? '' : '자동'); b.type = 'button'; b.dataset.c = c[0]; b.title = c[1]; b.setAttribute('aria-label', c[1] + ' 색');
        b.addEventListener('click', function () { st.color = c[0]; mark(); });
        colors.appendChild(b);
      });
    }
    input.addEventListener('input', mark);
    w.appendChild(grid); if (!o.noColor) w.appendChild(colors); w.appendChild(custom.node);
    mark();
    return { node: w, get: function () { var t = custom.get(); if (t) return t; return st.name ? 'i:' + st.name + (st.color ? ':' + st.color : '') : ''; } };
  }
  // 저장 뒤 실제로 반영됐는지 확인 (예전 Code.gs 는 새 항목을 모른 채 '성공'으로 답함)
  function saveChecked(values) {
    return saveSettings(values).then(function (j) {
      var now = S();
      var lost = Object.keys(values).some(function (k) { return values[k] && (now[k] || '') !== values[k]; });
      if (lost) throw new Error('저장되지 않았습니다. Apps Script에 새 Code.gs를 붙여넣고 [배포 관리 → 새 버전]으로 다시 배포해 주세요.');
      return j;
    });
  }
  function choiceField(label, list, cur, cls) {
    var st = { v: cur };
    var w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', label));
    var row = el('div', 'choice ' + cls);
    list.forEach(function (x) {
      var b = el('button', 'choice-b'); b.type = 'button'; b.dataset.v = x[0];
      var pv = el('span', 'choice-pv pv-' + x[0]); pv.appendChild(el('i')); pv.appendChild(el('i')); pv.appendChild(el('i'));
      b.appendChild(pv); b.appendChild(el('b', null, x[1])); if (x[2]) b.appendChild(el('small', null, x[2]));
      b.addEventListener('click', function () { st.v = x[0]; mark(); });
      row.appendChild(b);
    });
    function mark() { row.querySelectorAll('button').forEach(function (b) { var on = b.dataset.v === st.v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); }
    mark(); w.appendChild(row);
    return { node: w, get: function () { return st.v; } };
  }
  // 아이콘 크기: 움직이면 바로 아래 보기와 뒤 화면에 적용 (저장하지 않고 닫으면 원래대로)
  function sizeField(cur) {
    var w = el('label', 'mf'), lab = el('span', 'mf-l'), r = el('input'), pv = el('span', 'size-pv');
    r.type = 'range'; r.min = 70; r.max = 140; r.step = 5; r.value = cur; r.setAttribute('aria-label', '아이콘 크기');
    pv.appendChild(iconEl('church'));
    function mark() { lab.textContent = '아이콘 크기 ' + r.value + '%'; pv.style.setProperty('--ik', r.value / 100); }
    r.addEventListener('input', function () { mark(); $('apps').style.setProperty('--ik', r.value / 100); });
    mark(); w.appendChild(lab); w.appendChild(r); w.appendChild(pv);
    return { node: w, get: function () { return String(r.value); } };
  }
  var APPPICS = [['icon', '아이콘', '그림 아이콘으로 표시'], ['photo', '실사이미지', '앱마다 올린 사진으로 표시']];
  var COLOPTS = [['0', '자동 (화면에 맞춤)'], ['1', '1개'], ['2', '2개'], ['3', '3개'], ['4', '4개'], ['5', '5개'], ['6', '6개'], ['8', '8개']];
  var CNTOPTS = [['0', '모두 보이기'], ['2', '2개'], ['3', '3개'], ['4', '4개'], ['6', '6개'], ['8', '8개'], ['9', '9개'], ['10', '10개'], ['12', '12개'], ['15', '15개'], ['20', '20개']];
  // 앱별 그림: 사진을 바로 올리거나, 그 앱의 수정 창을 열기
  function appPicList(only, back) {
    var w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', '앱별 그림 바꾸기 (아이콘 · 실사 사진)'));
    var box = el('div', 'al'); w.appendChild(box);
    w.appendChild(el('small', 'mf-h', APPPHOTO_HINT + ' 여기서 올린 사진은 바로 저장됩니다.'));
    function savePhoto(a, url) {
      return saveItem('apps', { ID: a.ID, '배경이미지': url }).then(function () {
        var now = (DATA.apps || []).filter(function (x) { return x.ID === a.ID; })[0] || {};
        if ((now['배경이미지'] || '') !== url) throw new Error('저장되지 않았습니다. 새 Code.gs를 [배포 관리 → 새 버전]으로 배포해 주세요.');
        toast(url ? '사진을 저장했습니다.' : '사진을 지웠습니다.');
      });
    }
    function draw() {
      box.textContent = '';
      var apps = APPS.filter(function (a) { return only === undefined || a._cat === only; });
      if (!apps.length) box.appendChild(el('p', 'empty', '앱이 없습니다.'));
      apps.forEach(function (a) {
        var row = el('div', 'al-row'), th = el('span', 'al-thumb'), url = imgUrl(a['배경이미지']);
        if (url) { var im = el('img'); im.alt = ''; im.src = url; th.appendChild(im); }
        else { var ic = el('span', 'app-ico'); fillIcon(ic, a['아이콘'] || '', a['이름']); th.appendChild(ic); }
        var tx = el('div', 'al-tx'); tx.appendChild(el('strong', null, a['이름'])); tx.appendChild(el('small', null, a._cat + (url ? ' · 사진 있음' : ' · 사진 없음')));
        var tl = el('div', 'al-tools'), file = el('input'); file.type = 'file'; file.accept = 'image/*'; file.hidden = true;
        var up = btn('📷 사진', 'btn sm', function () { file.click(); });
        file.addEventListener('change', function () {
          var f = file.files[0]; if (!f) return;
          up.disabled = true; up.textContent = '올리는 중…'; busy(true);
          uploadImage(f, 900).then(function (u) { return savePhoto(a, u); })
            .catch(function (e) { toast(e.message, 'err'); })
            .then(function () { busy(false); draw(); });
        });
        tl.appendChild(up); tl.appendChild(file);
        if (url) tl.appendChild(btn('지우기', 'btn sm ghost', function () {
          busy(true); savePhoto(a, '').catch(function (e) { toast(e.message, 'err'); }).then(function () { busy(false); draw(); });
        }));
        tl.appendChild(btn('✏️ 아이콘', 'btn sm ghost', function () { var go = back(); openAppForm(a, null, go); }));
        if (!a.ID) up.disabled = true;
        row.appendChild(th); row.appendChild(tx); row.appendChild(tl); box.appendChild(row);
      });
    }
    draw();
    return { node: w, get: function () { return ''; } };
  }
  // 카테고리마다 따로 정하는 칸
  function catViewList(back) {
    var w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', '카테고리별로 따로 정하기'));
    var box = el('div', 'al'); w.appendChild(box);
    ALLCATS.forEach(function (c) {
      var own = Object.keys(catView(c)).length > 0;
      var row = el('div', 'al-row'), tx = el('div', 'al-tx');
      tx.appendChild(el('strong', null, c)); tx.appendChild(el('small', null, own ? '따로 정함' : '전체 설정을 따름'));
      var tl = el('div', 'al-tools');
      tl.appendChild(btn('🎨 모양 설정', 'btn sm ' + (own ? '' : 'ghost'), function () { var go = back(); openCatViewForm(c, go); }));
      row.appendChild(tx); row.appendChild(tl); box.appendChild(row);
    });
    w.appendChild(el('small', 'mf-h', '배열이 [카테고리별]일 때 적용됩니다. [한 줄 넘기기]는 카테고리 구분 없이 전체 설정을 씁니다.'));
    return { node: w, get: function () { return ''; } };
  }
  function openDecorForm(draft) {
    var s = {}, now = S(); Object.keys(now).forEach(function (k) { s[k] = now[k]; });
    if (draft && draft.nodeType === undefined && !draft.type) Object.keys(draft).forEach(function (k) { s[k] = draft[k]; });
    var shape = pick(APPSHAPES, s['앱모양']);
    var fields = [
      { k: '앱모양', f: choiceField('앱 상자 모양', APPSHAPES, shape, 'shapes') },
      { k: '앱그림', f: choiceField('그림', APPPICS, s['앱그림'] || (shape === 'photo' ? 'photo' : 'icon'), 'pics') },
      { k: '앱배열', f: choiceField('배열', APPLAYOUTS, pick(APPLAYOUTS, s['앱배열']), 'layouts') },
      { k: '앱열수', f: fSelect('한 줄에 놓을 개수', String(num(s['앱열수'], 0)), COLOPTS, '좁은 화면(휴대폰)에서는 알아서 줄어듭니다.') },
      { k: '앱개수', f: fSelect('카테고리마다 처음 보여 줄 개수', String(num(s['앱개수'], 0)), CNTOPTS, '넘치는 앱은 [더 보기]를 누르면 나옵니다.') },
      { k: '아이콘크기', f: sizeField(iconSize(s['아이콘크기'])) },
      { k: '아이콘스타일', f: choiceField('아이콘 꾸밈 (아이콘일 때 · 사진 타일에서는 흰색)', ICONSTYLES, pick(ICONSTYLES, s['아이콘스타일']), 'styles') },
      { k: '앱영문제목', f: fText('앱 영역 큰 영문 제목 (선택)', s['앱영문제목'], { max: 30, ph: '예) ONLINE SERVICE' }) },
      { k: '앱한글제목', f: fText('앱 영역 작은 한글 제목 (선택)', s['앱한글제목'], { max: 30, ph: '예) 한빛은혜 온라인서비스' }) }
    ];
    // 다른 창에 다녀와도 아직 저장하지 않은 선택이 남도록
    function keep() {
      var d = {}; fields.forEach(function (x) { if (x.k.charAt(0) !== '_') d[x.k] = x.f.get(); });
      return function () { openDecorForm(d); };
    }
    var pics = appPicList(undefined, keep);
    fields.push({ k: '__cats', f: catViewList(keep) });
    fields.push({ k: '__pics', f: pics });
    // [사진 타일]이나 [실사이미지]를 고르면 앱별 사진 칸을 바로 보여 줌
    fields[0].f.node.addEventListener('click', function (e) {
      var b = e.target.closest('.choice-b'); if (!b || b.dataset.v !== 'photo') return;
      var p = fields[1].f.node.querySelector('[data-v=photo]'); p.click();
    });
    fields[1].f.node.addEventListener('click', function (e) {
      var b = e.target.closest('.choice-b'); if (b && b.dataset.v === 'photo') pics.node.scrollIntoView({ block: 'start', behavior: MOTION ? 'smooth' : 'auto' });
    });
    formModal('앱 모양 · 배열', fields, {
      onSave: function (v) { delete v.__cats; delete v.__pics; EXPANDED = {}; return saveChecked(v); }
    });
    modalClose = function () { if (DATA) applyDecor(S()); };
  }
  function openCatViewForm(name, back, draft) {
    var o = draft || catView(name), info = catInfo(name), FOLLOW = ['', '전체 설정 따름'];
    function opts(list) { return [FOLLOW].concat(list.map(function (x) { return [x[0], x[1]]; })); }
    function sel(label, k, list, hint) { return { k: k, f: fSelect(label, o[k] === undefined ? '' : String(o[k]), opts(list), hint) }; }
    var fields = [
      sel('앱 상자 모양', 'm', APPSHAPES),
      sel('그림', 'g', APPPICS),
      sel('배열', 'a', [['grid', '격자 (여러 줄)'], ['row', '한 줄 넘기기']]),
      sel('한 줄에 놓을 개수', 'c', COLOPTS, '좁은 화면(휴대폰)에서는 알아서 줄어듭니다.'),
      sel('처음 보여 줄 개수', 'n', CNTOPTS),
      sel('크기', 'z', [['70', '70% (아주 작게)'], ['85', '85% (작게)'], ['100', '100% (보통)'], ['115', '115% (크게)'], ['130', '130% (아주 크게)']], '목록형은 글자와 칸 높이도 함께 바뀝니다.')
    ];
    function keep() {
      var d = {}; fields.forEach(function (x) { d[x.k] = x.f.get(); });
      return function () { openCatViewForm(name, back, d); };
    }
    fields.push({ k: '__pics', f: appPicList(name, keep) });
    formModal('“' + name + '” 모양', fields, {
      note: (S()['앱배열'] || '') === 'row' ? '⚠️ 지금 전체 배열이 [한 줄 넘기기]라서 카테고리별 설정이 보이지 않습니다. [관리 메뉴 → 앱 모양 · 배열]에서 [카테고리별]로 바꿔 주세요.' : '',
      onSave: function (v) {
        delete v.__pics;
        var view = {}; Object.keys(v).forEach(function (k) { if (v[k] !== '') view[k] = v[k]; });
        var json = Object.keys(view).length ? JSON.stringify(view) : '';
        EXPANDED = {};
        return call({ action: 'catSave', name: name, values: { '이름': name, '배경색': info['배경색'] || '', '투명도': info['투명도'] || '', '글자색': info['글자색'] || '', '보기': json } })
          .then(applyData).then(function () {
            if (json && !catInfo(name)['보기']) throw new Error('저장되지 않았습니다. 새 Code.gs를 [배포 관리 → 새 버전]으로 배포해 주세요.');
          });
      },
      after: back
    });
  }

  /* ================= 카테고리 관리: 추가 · 이름 · 삭제 ================= */
  function openCategoryManager() {
    var body = el('div', 'bm');
    var add = el('form', 'cat-add');
    var input = el('input'); input.type = 'text'; input.maxLength = 30; input.placeholder = '새 카테고리 이름'; input.setAttribute('aria-label', '새 카테고리 이름');
    var go = el('button', 'btn', '＋ 추가'); go.type = 'submit';
    add.appendChild(input); add.appendChild(go); body.appendChild(add);
    add.addEventListener('submit', function (e) {
      e.preventDefault();
      var n = input.value.trim(); if (!n) return;
      if (ALLCATS.indexOf(n) >= 0) { toast('이미 있는 카테고리입니다.', 'err'); return; }
      go.disabled = true; busy(true);
      call({ action: 'catAdd', name: n }).then(applyData).then(function () { busy(false); toast('카테고리를 추가했습니다.'); openCategoryManager(); })
        .catch(function (err) { busy(false); go.disabled = false; toast(err.message, 'err'); });
    });
    if (!ALLCATS.length) body.appendChild(el('p', 'empty', '아직 카테고리가 없습니다.'));
    ALLCATS.forEach(function (c) {
      var n = (DATA.apps || []).filter(function (x) { return (x['카테고리'] || '기타') === c; }).length;
      var row = el('div', 'bm-row'), tx = el('div', 'bm-tx');
      tx.appendChild(el('strong', null, c)); tx.appendChild(el('small', null, '앱 ' + n + '개' + (n ? '' : ' · 방문자에게는 보이지 않음')));
      var tl = el('div', 'bm-tools');
      tl.appendChild(btn('✏️ 수정', 'btn sm ghost', function () { openCategoryForm(c); }));
      tl.appendChild(btn('삭제', 'btn sm danger', function () { openCategoryDelete(c, n); }));
      row.appendChild(tx); row.appendChild(tl); body.appendChild(row);
    });
    openModal('카테고리 관리', body, [btn('닫기', 'btn ghost', closeModal)]);
  }
  function openCategoryDelete(name, count) {
    var others = ALLCATS.filter(function (c) { return c !== name; });
    var w = el('div', 'mf');
    var mode = null, to = null;
    if (!count) w.appendChild(el('p', null, '"' + name + '" 카테고리를 삭제합니다.'));
    else {
      w.appendChild(el('p', null, '"' + name + '" 안에 앱이 ' + count + '개 있습니다. 앱을 어떻게 할까요?'));
      mode = el('select'); mode.setAttribute('aria-label', '앱 처리 방법');
      (others.length ? [['move', '다른 카테고리로 옮기기']] : []).concat([['delete', '앱도 함께 삭제 (되돌릴 수 없음)']]).forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; mode.appendChild(op); });
      to = el('select'); to.setAttribute('aria-label', '옮길 카테고리');
      others.forEach(function (c) { var op = el('option', null, c); op.value = c; to.appendChild(op); });
      to.hidden = !others.length;
      mode.addEventListener('change', function () { to.hidden = mode.value !== 'move'; });
      w.appendChild(mode); w.appendChild(to);
    }
    formModal('카테고리 삭제', [{ k: '__d', f: { node: w, get: function () { return { mode: mode ? mode.value : 'move', to: to ? to.value : '' }; } } }], {
      submitLabel: '삭제하기', busyLabel: '삭제 중…', successMsg: '삭제되었습니다.',
      validate: function (v) { if (count && v.__d.mode === 'delete' && !confirm('앱 ' + count + '개가 영구히 삭제됩니다. 계속할까요?')) return '삭제를 취소했습니다.'; },
      onSave: function (v) { return call({ action: 'catDelete', name: name, mode: v.__d.mode, to: v.__d.to }).then(applyData); },
      onDone: function () { openCategoryManager(); }
    });
  }

  /* ================= 최근 교회 사진 (NAS 사진첩 연결) ================= */
  var PHOTO = { base: '', n: 0, list: null, error: false, at: 0 };
  function photoBase(v) {
    v = String(v || '').trim().split(/[?#]/)[0].replace(/(index\.html|api\.php)$/i, '');
    if (!/^https?:\/\/[^\s]+$/i.test(v)) return '';
    return v.replace(/\/?$/, '/');
  }
  function renderPhotos(s) {
    var base = photoBase(s['사진첩주소']), n = Math.min(12, Math.max(4, num(s['사진개수'], 12)));
    if (base !== PHOTO.base || n !== PHOTO.n || Date.now() - PHOTO.at > 300000) {
      var same = base === PHOTO.base;
      PHOTO = { base: base, n: n, list: same ? PHOTO.list : null, error: false, at: Date.now() };
      if (base) loadPhotos(PHOTO);
    }
    drawPhotos();
  }
  function loadPhotos(req) {
    fetch(req.base + 'api.php?action=recent&n=' + req.n, { credentials: 'omit' })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (j) {
        if (!Array.isArray(j.photos)) throw new Error();
        req.list = j.photos.filter(function (p) { return /^photos\/[\w.\-]+$/.test(p.thumb || '') && /^\w*$/.test(p.album || ''); }).slice(0, req.n);
      })
      .catch(function () { req.error = true; req.at = 0; })
      .then(function () { if (req === PHOTO) drawPhotos(); });
  }
  function drawPhotos() {
    var sec = $('photoSec'), box = $('photoList'), more = $('photoMore'), msg = $('photoMsg');
    var list = PHOTO.list || [];
    sec.hidden = !list.length && !ADMIN;
    box.textContent = '';
    more.hidden = !PHOTO.base || !list.length; if (PHOTO.base) more.href = PHOTO.base;
    var note = '';
    if (!PHOTO.base) note = '[⚙️ 관리 메뉴] → [사진첩 연결]에서 교회 사진첩 주소를 넣으면 최근 사진이 여기에 보입니다.';
    else if (PHOTO.error && !list.length) note = '사진첩에서 사진을 가져오지 못했습니다. 주소가 https:// 인지, NAS에 새 api.php를 올렸는지 확인해 주세요.';
    else if (PHOTO.list && !list.length) note = '사진첩에 아직 사진이 없습니다.';
    else if (!PHOTO.list) note = '사진을 불러오는 중…';
    msg.textContent = note; msg.hidden = !note || !ADMIN;
    var dock = (S()['사진효과'] || '') === 'dock';
    box.classList.toggle('dock', dock);
    DOCKPAGE = 0;
    list.forEach(function (p, i) {
      var a = el('a', 'photo'); a.style.setProperty('--i', i); a.draggable = false; a.href = PHOTO.base + (p.album ? '?album=' + p.album : ''); a.target = '_blank'; a.rel = 'noopener';
      var label = p.caption || p.title || '교회 사진';
      var im = el('img'); im.draggable = false; im.alt = label; im.loading = 'lazy'; im.src = PHOTO.base + p.thumb;
      im.onerror = function () { a.remove(); if (box.classList.contains('dock')) dockLayout(); else photoNav(); };
      a.appendChild(im);
      if (p.title) a.appendChild(el('span', null, p.title));
      box.appendChild(a);
    });
    box.scrollLeft = 0;
    if (dock) dockLayout(); else { box.style.height = ''; photoNav(); }
  }
  /* ---- macOS Dock 효과: 가리키는 사진이 커지고, 이웃 사진도 조금씩 커지며 옆으로 밀려남 ---- */
  var DOCKPAGE = 0, DOCK = null;
  function dockLayout() {
    var box = $('photoList'), all = Array.prototype.slice.call(box.children), W = box.clientWidth;
    if (!box.classList.contains('dock') || !W) return;
    var narrow = W < 560, gap = narrow ? 5 : 10, max = narrow ? 1.9 : 2;
    var per = Math.min(narrow ? 5 : 12, all.length) || 1, pages = Math.ceil(all.length / per);
    DOCKPAGE = Math.max(0, Math.min(DOCKPAGE, pages - 1));
    var from = DOCKPAGE * per, shown = all.slice(from, from + per);
    all.forEach(function (a, i) { a.hidden = i < from || i >= from + per; });
    // 커진 사진이 들어갈 자리를 남기고 기본 크기를 정함
    var base = Math.max(34, Math.min(112, Math.floor((W - 24 - gap * (per - 1)) / (per + (max - 1) * 2.6))));
    DOCK = { items: shown, base: base, gap: gap, max: max, pages: pages };
    box.style.height = Math.ceil(base * max + 46) + 'px';
    box.style.setProperty('--gap', gap + 'px');
    box.parentNode.style.setProperty('--tray', (base + 20) + 'px');
    dockSize(null);
    $('photoPrev').hidden = $('photoNext').hidden = pages < 2;
    $('photoPrev').disabled = DOCKPAGE === 0;
    $('photoNext').disabled = DOCKPAGE >= pages - 1;
  }
  function dockSize(x) {   // x: 마우스(손가락)의 화면 가로 위치, null 이면 원래 크기
    var box = $('photoList');
    if (!DOCK) return;
    var r = box.getBoundingClientRect(), mid = r.left + r.width / 2, n = DOCK.items.length;
    var step = DOCK.base + DOCK.gap, R = step * 2.6;
    DOCK.items.forEach(function (a, i) {
      var k = 0;
      if (x !== null) {
        var d = Math.abs(x - (mid + (i - (n - 1) / 2) * step));
        if (d < R) k = Math.pow(Math.cos(d / R * Math.PI / 2), 2);
      }
      var size = DOCK.base * (1 + (DOCK.max - 1) * k);
      a.style.width = a.style.height = size.toFixed(1) + 'px';
      a.classList.toggle('near', k > 0.9);
    });
  }
  (function dockEvents() {
    var box = $('photoList'), x0 = 0, moved = 0;
    function on(e) { if (box.classList.contains('dock')) dockSize(e.clientX); }
    function off() { if (box.classList.contains('dock')) dockSize(null); }
    box.addEventListener('pointerdown', function (e) { x0 = e.clientX; moved = 0; on(e); });
    box.addEventListener('pointermove', function (e) { if (e.pointerType !== 'mouse') moved = Math.max(moved, Math.abs(e.clientX - x0)); on(e); });
    box.addEventListener('pointerleave', off);
    box.addEventListener('pointercancel', off);
    box.addEventListener('pointerup', function (e) { if (e.pointerType !== 'mouse') setTimeout(off, 250); });
    // 손가락으로 훑어본 뒤에는 사진첩이 바로 열리지 않게 함
    box.addEventListener('click', function (e) { if (box.classList.contains('dock') && moved > 12) { e.preventDefault(); moved = 0; } }, true);
    window.addEventListener('resize', function () { if (box.classList.contains('dock')) dockLayout(); });
  })();

  function photoNav() {
    var box = $('photoList'), max = box.scrollWidth - box.clientWidth;
    if (box.classList.contains('dock')) return;
    $('photoPrev').hidden = $('photoNext').hidden = max <= 4;
    $('photoPrev').disabled = box.scrollLeft <= 4;
    $('photoNext').disabled = box.scrollLeft >= max - 4;
  }
  (function photoSlide() {
    var box = $('photoList');
    function page(dir) { if (box.classList.contains('dock')) { DOCKPAGE += dir; dockLayout(); return; } box.scrollBy({ left: dir * (box.clientWidth + (parseFloat(getComputedStyle(box).columnGap) || 0)), behavior: MOTION ? 'smooth' : 'auto' }); }
    $('photoPrev').addEventListener('click', function () { page(-1); });
    $('photoNext').addEventListener('click', function () { page(1); });
    box.addEventListener('scroll', photoNav, { passive: true });
    window.addEventListener('resize', photoNav);
    // 컴퓨터에서는 마우스로 끌어서도 넘김 (스마트폰은 손가락으로 밀면 됨)
    var x0 = null, moved = 0;
    box.addEventListener('pointerdown', function (e) { moved = 0; if (e.pointerType === 'mouse' && e.button === 0 && !box.classList.contains('dock')) x0 = e.clientX; });
    window.addEventListener('pointermove', function (e) { if (x0 !== null) moved = e.clientX - x0; });
    window.addEventListener('pointerup', function () { if (x0 === null) return; x0 = null; if (Math.abs(moved) > 40) page(moved < 0 ? 1 : -1); });
    box.addEventListener('click', function (e) { if (Math.abs(moved) > 8) { e.preventDefault(); moved = 0; } }, true);
  })();

  /* ================= 교회 오시는 길 ================= */
  var MAPS = [['google', '구글 지도'], ['kakao', '카카오맵'], ['naver', '네이버 지도']];
  var MAPPICK = '', MAPSIG = '', SDK = {};
  function mapKey(s, p) { return p === 'kakao' ? (s['카카오지도키'] || '').trim() : p === 'naver' ? (s['네이버지도키'] || '').trim() : 'free'; }
  function mapZoom(s) { var z = (s['지도확대'] || '').trim(); return z === 'wide' ? 2 : z === 'close' ? 1 : 0; }
  function loadScript(url) {
    if (!SDK[url]) SDK[url] = new Promise(function (res, rej) {
      var sc = document.createElement('script'); sc.src = url; sc.async = true;
      sc.onload = res; sc.onerror = function () { delete SDK[url]; sc.remove(); rej(new Error('지도를 불러오지 못했습니다.')); };
      document.head.appendChild(sc);
    });
    return SDK[url];
  }
  function googleMap(frame, addr, zoom) {
    var f = el('iframe'); f.title = '교회 위치 지도'; f.loading = 'lazy';
    f.src = 'https://maps.google.com/maps?q=' + encodeURIComponent(addr) + '&z=' + [19, 17, 16][zoom] + '&hl=ko&output=embed';
    frame.appendChild(f);
  }
  function kakaoMap(host, addr, key, zoom) {
    return loadScript('https://dapi.kakao.com/v2/maps/sdk.js?libraries=services&autoload=false&appkey=' + encodeURIComponent(key)).then(function () {
      return new Promise(function (res, rej) {
        window.kakao.maps.load(function () {
          var k = window.kakao.maps, ok = k.services.Status.OK;
          function draw(p) {
            var pos = new k.LatLng(p.y, p.x), map = new k.Map(host, { center: pos, level: [1, 3, 5][zoom] });
            new k.Marker({ map: map, position: pos });
            map.addControl(new k.ZoomControl(), k.ControlPosition.RIGHT);
            res();
          }
          new k.services.Geocoder().addressSearch(addr, function (r, st) {
            if (st === ok && r[0]) return draw(r[0]);
            new k.services.Places().keywordSearch(addr, function (r2, st2) { if (st2 === ok && r2[0]) draw(r2[0]); else rej(new Error('카카오맵에서 이 주소를 찾지 못했습니다.')); });
          });
        });
      });
    });
  }
  function naverMap(host, addr, key, zoom) {
    window.navermap_authFailure = function () { mapFail('네이버 지도 키 인증에 실패했습니다. 키와 등록한 홈페이지 주소를 확인해 주세요.'); };
    return loadScript('https://oapi.map.naver.com/openapi/v3/maps.js?submodules=geocoder&ncpKeyId=' + encodeURIComponent(key)).then(function () {
      return new Promise(function (res, rej) {
        var n = window.naver.maps, tries = 0;
        (function wait() {   // 주소 찾기 기능은 조금 늦게 준비됨
          if (!n.Service) { if (++tries > 40) return rej(new Error('네이버 지도를 불러오지 못했습니다.')); return setTimeout(wait, 150); }
          n.Service.geocode({ query: addr }, function (st, r) {
            var a = st === n.Service.Status.OK && r.v2.addresses[0];
            if (!a) return rej(new Error('네이버 지도에서 이 주소를 찾지 못했습니다. 도로명 주소로 적어 주세요.'));
            var pos = new n.LatLng(+a.y, +a.x), map = new n.Map(host, { center: pos, zoom: [21, 18, 16][zoom], zoomControl: true });
            new n.Marker({ map: map, position: pos });
            res();
          });
        })();
      });
    });
  }
  function mapFail(message) {   // 고른 지도를 못 띄우면 구글 지도로 대신 보여 줌
    var s = S(), frame = $('mapFrame');
    frame.textContent = ''; googleMap(frame, (s['교회주소'] || '').trim(), mapZoom(s));
    $('mapErr').textContent = '⚠️ ' + message; $('mapErr').hidden = !ADMIN;
  }
  function renderMap(s) {
    var addr = (s['교회주소'] || '').trim(), guide = (s['오시는길안내'] || '').trim(), tel = (s['교회전화'] || '').trim();
    $('mapSec').hidden = !addr && !ADMIN;
    $('mapBox').hidden = !addr;
    $('mapMsg').hidden = !!addr || !ADMIN;
    $('mapMsg').textContent = '[⚙️ 관리 메뉴] → [오시는 길]에서 교회 주소를 넣으면 지도가 여기에 보입니다.';
    var frame = $('mapFrame'), info = $('mapInfo'), tabs = $('mapTabs'), q = encodeURIComponent(addr);
    info.textContent = ''; tabs.textContent = '';
    if (!addr) { frame.textContent = ''; MAPSIG = ''; return; }
    var avail = MAPS.filter(function (m) { return mapKey(s, m[0]); });
    var first = (s['지도종류'] || '').trim() || 'google';
    var cur = avail.some(function (m) { return m[0] === MAPPICK; }) ? MAPPICK : avail.some(function (m) { return m[0] === first; }) ? first : 'google';
    tabs.hidden = avail.length < 2;
    avail.forEach(function (m) {
      var b = btn(m[1], 'map-tab' + (m[0] === cur ? ' on' : ''), function () { MAPPICK = m[0]; renderMap(S()); });
      b.setAttribute('aria-pressed', String(m[0] === cur)); tabs.appendChild(b);
    });
    var sig = [cur, addr, mapZoom(s), mapKey(s, cur)].join('|');
    if (sig !== MAPSIG) {   // 바뀐 것이 있을 때만 지도를 새로 부름
      MAPSIG = sig; frame.textContent = ''; $('mapErr').hidden = true;
      if (cur === 'google') googleMap(frame, addr, mapZoom(s));
      else {
        var host = el('div', 'map-canvas'); frame.appendChild(host);
        (cur === 'kakao' ? kakaoMap : naverMap)(host, addr, mapKey(s, cur), mapZoom(s))
          .catch(function (e) { if (MAPSIG === sig) mapFail(e.message + ' 키와 등록한 홈페이지 주소를 확인해 주세요.'); });
      }
    }
    info.appendChild(el('strong', 'map-name', s['교회명'] || '한빛은혜교회'));
    info.appendChild(el('p', 'map-addr', addr));
    if (/^[0-9+\-() ]{7,20}$/.test(tel)) { var a = el('a', 'map-tel', '☎ ' + tel); a.href = 'tel:' + tel.replace(/[^0-9+]/g, ''); info.appendChild(a); }
    if (guide) info.appendChild(el('p', 'map-guide', guide));
    var links = el('div', 'map-links');
    var url = { naver: 'https://map.naver.com/p/search/' + q, kakao: 'https://map.kakao.com/?q=' + q, google: 'https://www.google.com/maps/search/?api=1&query=' + q };
    [cur].concat(MAPS.map(function (m) { return m[0]; }).filter(function (p) { return p !== cur; })).forEach(function (p, i) {
      var name = MAPS.filter(function (m) { return m[0] === p; })[0][1];
      var x = el('a', i ? 'btn sm ghost' : 'btn sm', name + (i ? '' : '에서 길찾기')); x.href = url[p]; x.target = '_blank'; x.rel = 'noopener'; links.appendChild(x);
    });
    links.appendChild(btn('주소 복사', 'btn sm ghost', function () {
      (navigator.clipboard ? navigator.clipboard.writeText(addr) : Promise.reject()).then(function () { toast('주소를 복사했습니다.'); })
        .catch(function () { toast('복사하지 못했습니다. 주소를 길게 눌러 복사해 주세요.', 'err'); });
    }));
    info.appendChild(links);
  }
  function openMapForm() {
    var s = S();
    var w = el('label', 'mf'); w.appendChild(el('span', 'mf-l', '오시는 길 안내 (선택)'));
    var ta = el('textarea'); ta.rows = 4; ta.maxLength = 500; ta.value = s['오시는길안내'] || ''; ta.placeholder = '예) 지하철 ○호선 ○○역 3번 출구에서 걸어서 5분\n교회 지하 주차장을 이용하실 수 있습니다.';
    w.appendChild(ta);
    formModal('교회 오시는 길', [
      { k: '교회주소', f: fText('교회 주소', s['교회주소'], { max: 150, ph: '예) 서울특별시 ○○구 ○○로 12', hint: '도로명 주소를 정확히 적으면 지도에 그 위치가 표시됩니다.' }) },
      { k: '교회전화', f: fText('교회 전화번호 (선택)', s['교회전화'], { max: 20, ph: '예) 02-123-4567' }) },
      { k: '오시는길안내', f: { node: w, get: function () { return ta.value.trim().replace(/\r/g, ''); } } },
      { k: '지도종류', f: fSelect('먼저 보여 줄 지도', s['지도종류'] || 'google', [['google', '구글 지도 (바로 사용)'], ['kakao', '카카오맵 (아래 카카오 키 필요)'], ['naver', '네이버 지도 (아래 네이버 키 필요)']]) },
      { k: '지도확대', f: fSelect('처음 확대 정도', s['지도확대'] || 'max', [['max', '최대로 확대'], ['close', '조금 넓게'], ['wide', '동네가 보이게']]) },
      { k: '카카오지도키', f: fText('카카오 JavaScript 키 (선택)', s['카카오지도키'], { max: 60, hint: 'developers.kakao.com에서 무료로 발급합니다. 플랫폼에 홈페이지 주소를 등록하고 카카오맵 사용을 켜 주세요.' }) },
      { k: '네이버지도키', f: fText('네이버 지도 Client ID (선택)', s['네이버지도키'], { max: 60, hint: '네이버 클라우드 플랫폼의 Maps에서 발급합니다. (Dynamic Map, Geocoding 선택)' }) }
    ], {
      validate: function (v) {
        if (v['지도종류'] === 'kakao' && !v['카카오지도키']) return '카카오맵을 먼저 보이려면 카카오 JavaScript 키를 넣어 주세요.';
        if (v['지도종류'] === 'naver' && !v['네이버지도키']) return '네이버 지도를 먼저 보이려면 네이버 지도 Client ID를 넣어 주세요.';
      },
      onSave: function (v) { MAPPICK = ''; return saveChecked(v); }
    });
  }

  function openPhotoForm() {
    var s = S();
    formModal('사진첩 연결', [
      { k: '사진첩주소', f: fText('교회 사진첩 주소', s['사진첩주소'], { kind: 'url', ph: 'https://우리교회.synology.me/hanbit-photo/', hint: '휴대폰에서 사진첩을 열 때 쓰는 https:// 주소입니다. 비우면 사진 영역이 사라집니다.' }) },
      { k: '사진효과', f: fSelect('사진 효과', s['사진효과'] || 'wave', [['wave', '3장씩 좌우로 넘기기 + 물결'], ['dock', 'macOS Dock (가리키면 커지는 효과)']]) },
      { k: '사진개수', f: fSelect('보여 줄 사진 수', String(num(s['사진개수'], 12)), [['4', '4장'], ['6', '6장'], ['8', '8장'], ['12', '12장']]) }
    ], {
      note: 'NAS의 사진첩 폴더에 새 api.php 파일을 한 번 올려야 사진이 보입니다.',
      onSave: function (v) { PHOTO.at = 0; return saveChecked({ '사진첩주소': v['사진첩주소'], '사진효과': v['사진효과'], '사진개수': v['사진개수'] }); }
    });
  }

  /* ================= 시작 ================= */
  function setStatus(t) { $('status').textContent = t || ''; }
  /* ================= 주보 게시판 ================= */
  // 앱의 [누르면 열리는 것]을 '주보 게시판'으로 하면 이 페이지가 열립니다.
  // 방문자는 목록·상세를 보고, 관리자는 올리기·고치기·지우기를 할 수 있습니다. (글은 구글시트의 '주보' 탭에 저장)
  var BD = { mode: (function () { try { var m = localStorage.getItem('bdMode'); return (m === 'grid' || m === 'list' || m === 'top') ? m : 'top'; } catch (e) { return 'top'; } })(), cur: '', page: 0, root: null, posts: null, view: '', err: '', loading: false, shown: 12, base: false, closing: false, listY: 0, key: null };
  var WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];
  function kDate(s) { var d = parseDate(s); return d ? d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + WEEKDAY[d.getDay()] + ')' : ''; }
  function mdDate(s) { var d = parseDate(s); return d ? (d.getMonth() + 1) + '월 ' + d.getDate() + '일' : ''; }
  function pthumb(u, w) { var id = driveId(u); return id ? 'https://drive.google.com/thumbnail?id=' + id + '&sz=w' + w : safeUrl(u); }
  function bdImages(p) { return (p['이미지'] || '').split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean); }
  function nextSunday() { var d = today(); d.setDate(d.getDate() + (7 - d.getDay()) % 7); return d; }
  function findPost(id) { var l = BD.posts || []; for (var i = 0; i < l.length; i++) if (l[i].ID === id) return l[i]; return null; }
  function hstate() { return (history.state && history.state.bd) || 0; }

  function loadPosts() {
    if (!API) { BD.err = '주보 게시판은 관리 서버(Apps Script)를 연결해야 쓸 수 있습니다.'; return Promise.resolve(); }
    BD.loading = true;
    return pageGet('bulletin', 'board')
      .then(function (j) {
        if (!j.ok) throw new Error(j.error || '오류');
        if (!j.posts) throw new Error(ADMIN ? '서버가 아직 옛 버전입니다. 새 Code.gs를 [배포 관리 → 새 버전]으로 배포해 주세요.' : '주보를 불러오지 못했습니다.');
        BD.posts = j.posts; BD.err = '';
      })
      .catch(function (e) { if (!BD.posts) BD.err = (e && e.message && !/fetch|network|Failed/i.test(e.message)) ? e.message : '주보를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'; })
      .then(function () { BD.loading = false; });
  }

  function openBoard(id, fromHash) {
    if (!BD.root && gatedKind('board')) { memberWall('board'); return; }
    if (!BD.root) {
      var r = el('div', 'bd'); r.setAttribute('role', 'dialog'); r.setAttribute('aria-modal', 'true'); r.setAttribute('aria-label', '주보 게시판');
      var head = el('div', 'bd-head'), hin = el('div', 'bd-hin');
      var back = btn('‹ 홈으로', 'bd-back', onBoardBack); back.id = 'bdBack';
      var ttl = el('h2', 'bd-title', '📰 ' + appNameOf('board', '주보 게시판')), act = el('span', 'bd-btns'); act.id = 'bdAct'; ttl.id = 'bdTitle';
      hin.appendChild(back); hin.appendChild(ttl); hin.appendChild(act); head.appendChild(hin);
      var body = el('div', 'bd-body'); body.id = 'bdBody';
      r.appendChild(head); r.appendChild(body);
      document.body.appendChild(r); document.body.classList.add('bd-open');
      BD.root = r; BD.shown = 12; BD.base = false; BD.closing = false;
      try {
        if (fromHash) history.replaceState({ bd: 1 }, '', '#bulletin');
        else { history.pushState({ bd: 1 }, '', '#bulletin'); BD.base = true; }
      } catch (e) { }
      BD.key = function (e) { if (e.key === 'Escape' && !modalEl) requestCloseBoard(); };
      document.addEventListener('keydown', BD.key);
    }
    BD.view = id || ''; paintBoard();
    loadPosts().then(function () { if (BD.root) paintBoard(true); });
  }
  function closeBoard() {
    if (!BD.root) return;
    document.removeEventListener('keydown', BD.key);
    BD.root.remove(); BD.root = null; BD.view = ''; BD.closing = false; BD.base = false;
    document.body.classList.remove('bd-open');
    if (location.hash === '#bulletin') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } }
  }
  function requestCloseBoard() {   // 홈으로: 게시판에서 쌓은 이동 기록만큼 되돌아가서 닫음
    var steps = (hstate() === 2 ? 1 : 0) + (BD.base ? 1 : 0);
    if (steps > 0) { BD.closing = true; history.go(-steps); setTimeout(function () { if (BD.root && BD.closing) closeBoard(); }, 400); }
    else closeBoard();
  }
  function onBoardBack() {
    if (!BD.view) { requestCloseBoard(); return; }
    if (hstate() === 2) history.back(); else { BD.view = ''; paintBoard(); }
  }
  function showPost(id) {
    var y = BD.root && $('bdBody') ? $('bdBody').scrollTop : 0;
    if (!BD.view) BD.listY = y;
    try { if (hstate() === 2) history.replaceState({ bd: 2, id: id }, '', '#bulletin'); else history.pushState({ bd: 2, id: id }, '', '#bulletin'); } catch (e) { }
    BD.view = id; paintBoard();
  }
  window.addEventListener('popstate', function () {
    if (!BD.root) { if (location.hash === '#bulletin') openBoard(null, true); return; }
    var s = history.state;
    if (BD.closing || !s || !s.bd) { closeBoard(); return; }
    BD.view = s.bd === 2 ? (s.id || '') : ''; paintBoard();
  });

  function boardMsg(text, cls) { var p = el('p', 'bd-msg ' + (cls || ''), text); return p; }
  function paintBoard(keepY) {
    var r = BD.root; if (!r) return;
    var post = BD.view ? findPost(BD.view) : null;
    if (BD.view && !post && BD.posts) {   // 지워졌거나 없는 글: 목록으로
      BD.view = '';
      if (hstate() === 2) setTimeout(function () { history.back(); }, 0);
    }
    $('bdBack').textContent = BD.view ? '‹ 목록' : '‹ 홈으로';
    $('bdTitle').textContent = '📰 ' + appNameOf('board', '주보 게시판');
    var act = $('bdAct'); act.textContent = '';
    if (ADMIN) act.appendChild(btn('＋ 주보 올리기', 'btn sm', function () { openBulletinForm(null); }));
    var body = $('bdBody'), y = keepY ? body.scrollTop : 0;
    body.textContent = '';
    var wrap = el('div', 'bd-wrap');
    if (BD.view && post) wrap.appendChild(postNode(post));
    else if (BD.view && !BD.posts) wrap.appendChild(boardMsg(BD.err || '불러오는 중…'));
    else wrap.appendChild(listNode());
    body.appendChild(wrap);
    body.scrollTop = BD.view ? (keepY ? y : 0) : (keepY ? y : BD.listY);
  }

  function listNode() {
    var box = el('div', 'bd-list');
    if (!BD.posts) {
      if (BD.err) { box.appendChild(boardMsg(BD.err)); box.appendChild(btn('다시 불러오기', 'btn sm', function () { BD.err = ''; paintBoard(); loadPosts().then(function () { paintBoard(); }); })); }
      else box.appendChild(boardMsg('불러오는 중…'));
      return box;
    }
    var posts = BD.posts;
    if (!posts.length) {
      box.appendChild(boardMsg('아직 올라온 주보가 없습니다.', 'bd-empty'));
      if (ADMIN) { box.appendChild(boardMsg('위의 [＋ 주보 올리기]를 눌러 첫 주보를 올려 보세요.')); }
      return box;
    }
    box.appendChild(modeBar());
    if (BD.mode === 'top') return topView(box, posts);
    if (BD.mode === 'list') return rowsView(box, posts);
    box.appendChild(el('p', 'bd-sub', '이번 주 주보와 지난 주보를 볼 수 있습니다. 눌러서 크게 보세요.'));
    var grid = el('div', 'bd-grid');
    posts.slice(0, BD.shown).forEach(function (p, i) {
      var c = el('button', 'bd-card'); c.type = 'button';
      var imgs = bdImages(p), th = el('span', 'bd-thumb');
      if (imgs.length) {
        var im = el('img'); im.alt = ''; im.loading = 'lazy'; im.src = pthumb(imgs[0], 480);
        im.onerror = function () { this.remove(); th.classList.add('none'); th.appendChild(el('span', 'bd-ph', '📰')); };
        th.appendChild(im);
      } else { th.classList.add('none'); th.appendChild(el('span', 'bd-ph', p['파일'] ? '📄' : '📰')); }
      if (i === 0) th.appendChild(el('span', 'bd-tag new', '최신'));
      if (imgs.length > 1) th.appendChild(el('span', 'bd-tag cnt', imgs.length + '쪽'));
      else if (!imgs.length && p['파일']) th.appendChild(el('span', 'bd-tag cnt', 'PDF'));
      c.appendChild(th);
      var tx = el('span', 'bd-ctx');
      tx.appendChild(el('small', 'bd-cdate', kDate(p['날짜'])));
      tx.appendChild(el('strong', null, p['제목'] || '주보'));
      if (p['내용']) tx.appendChild(el('span', 'bd-cex', rtPlain(p['내용'])));
      c.appendChild(tx);
      c.addEventListener('click', function () { showPost(p.ID); });
      grid.appendChild(c);
    });
    box.appendChild(grid);
    if (posts.length > BD.shown) box.appendChild(btn('이전 주보 더 보기 (+' + (posts.length - BD.shown) + ') ▼', 'btn ghost bd-more', function () { BD.shown += 12; paintBoard(true); }));
    return box;
  }

  /* ---- 보기 방식: 위에 크게 / 카드 / 목록 (고른 방식은 이 기기에 기억됩니다) ---- */
  function modeBar() {
    var bar = el('div', 'bd-mode'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '보기 방식');
    bar.appendChild(el('span', 'bd-mode-l', '보기 방식'));
    [['top', '🖼 위에 크게'], ['grid', '▦ 카드'], ['list', '☰ 목록']].forEach(function (m) {
      var b = el('button', 'bd-mode-b' + (BD.mode === m[0] ? ' on' : ''), m[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(BD.mode === m[0]));
      b.addEventListener('click', function () {
        BD.mode = m[0]; BD.cur = ''; BD.page = 0; BD.listY = 0;
        try { localStorage.setItem('bdMode', m[0]); } catch (e) { }
        paintBoard();
      });
      bar.appendChild(b);
    });
    return bar;
  }
  function rowsView(box, posts) {
    var ul = el('div', 'bd-rows');
    posts.slice(0, BD.shown * 2).forEach(function (p, i) {
      var r = el('button', 'bd-row'); r.type = 'button';
      r.appendChild(el('span', 'bd-rdate', mdDate(p['날짜'])));
      var tt = el('span', 'bd-rtitle', p['제목'] || '주보'); if (i === 0) tt.appendChild(el('em', 'bd-rnew', '최신'));
      r.appendChild(tt);
      var n = bdImages(p).length; r.appendChild(el('span', 'bd-rcnt', n > 1 ? n + '쪽' : (!n && p['파일'] ? 'PDF' : '')));
      r.addEventListener('click', function () { showPost(p.ID); });
      ul.appendChild(r);
    });
    box.appendChild(ul);
    if (posts.length > BD.shown * 2) box.appendChild(btn('이전 주보 더 보기 (+' + (posts.length - BD.shown * 2) + ') ▼', 'btn ghost bd-more', function () { BD.shown += 12; paintBoard(true); }));
    return box;
  }
  // 위에 크게: 가장 최근 주보를 위쪽에 크게 보여 주고, 지난 주보는 아래에 작은 카드로
  function topView(box, posts) {
    var main = (BD.cur && findPost(BD.cur)) || posts[0], latest = posts[0];
    var imgs = bdImages(main), title = main['제목'] || '주보';
    if (BD.page >= imgs.length) BD.page = 0;
    var sec = el('section', 'bd-main');
    if (imgs.length) {
      var pg = BD.page, fig = el('figure', 'bd-big'), im = el('img'); im.alt = title + ' ' + (pg + 1) + '쪽'; im.src = pthumb(imgs[pg], 1600);
      im.addEventListener('click', function () { openViewer({ '이름': title + (imgs.length > 1 ? ' (' + (pg + 1) + '/' + imgs.length + '쪽)' : ''), '종류': 'image', '파일': imgs[pg] }); });
      im.onerror = function () { fig.textContent = ''; fig.appendChild(boardMsg('사진을 불러올 수 없습니다.')); };
      fig.appendChild(im); sec.appendChild(fig);
      sec.appendChild(el('p', 'bd-tip', '사진을 누르면 더 크게 보고 내려받을 수 있습니다.'));
      if (imgs.length > 1) {
        var pager = el('div', 'bd-pager');
        var pv = btn('‹ 이전 쪽', 'btn sm ghost', function () { BD.page = pg - 1; paintBoard(true); }); pv.disabled = pg === 0;
        var nx = btn('다음 쪽 ›', 'btn sm ghost', function () { BD.page = pg + 1; paintBoard(true); }); nx.disabled = pg === imgs.length - 1;
        pager.appendChild(pv);
        imgs.forEach(function (u, i) { var c = el('button', 'bd-pg' + (i === pg ? ' on' : ''), String(i + 1)); c.type = 'button'; c.setAttribute('aria-label', (i + 1) + '쪽'); c.addEventListener('click', function () { BD.page = i; paintBoard(true); }); pager.appendChild(c); });
        pager.appendChild(nx); sec.appendChild(pager);
      }
    } else if (main['파일']) {
      var pb0 = btn('📄 PDF 주보 열기', 'btn bd-bigpdf', function () { openViewer({ '이름': title, '종류': 'pdf', '파일': main['파일'] }); });
      sec.appendChild(pb0);
    }
    var info = el('div', 'bd-minfo');
    var tags = el('p', 'bd-mtags');
    if (main.ID === latest.ID) tags.appendChild(el('span', 'bd-mnew', '최신'));
    tags.appendChild(el('span', null, kDate(main['날짜'])));
    info.appendChild(tags);
    info.appendChild(el('h3', 'bd-ptitle', title));
    var tl = el('div', 'bd-ptools');
    if (main.ID !== latest.ID) tl.appendChild(btn('‹ 최신 주보로', 'btn sm', function () { BD.cur = ''; BD.page = 0; paintBoard(); $('bdBody').scrollTop = 0; }));
    if (main['파일'] && imgs.length) tl.appendChild(btn('📄 PDF로 보기', 'btn sm ghost', function () { openViewer({ '이름': title, '종류': 'pdf', '파일': main['파일'] }); }));
    if (ADMIN) {
      tl.appendChild(btn('✏️ 수정', 'btn sm ghost', function () { openBulletinForm(main); }));
      tl.appendChild(btn('삭제', 'btn sm ghost danger-t', function () {
        if (!confirm('이 주보를 정말 삭제할까요? 되돌릴 수 없습니다.')) return;
        call({ action: 'bulletinDelete', id: main.ID }).then(function (j) { BD.posts = j.posts || []; BD.cur = ''; BD.page = 0; toast('삭제했습니다.'); paintBoard(); }).catch(function (e) { toast(e.message, 'err'); });
      }));
    }
    if (tl.childNodes.length) info.appendChild(tl);
    if (main['내용']) info.appendChild(rtBody('bd-text', main['내용']));
    sec.appendChild(info); box.appendChild(sec);
    var rest = posts.filter(function (p) { return p.ID !== main.ID; });
    if (rest.length) {
      var h = el('h3', 'sm-sh', '지난 주보'); h.appendChild(el('small', null, rest.length + '개')); box.appendChild(h);
      var grid = el('div', 'bd-grid bd-grid-s');
      rest.slice(0, BD.shown).forEach(function (p) {
        var c = el('button', 'bd-card'); c.type = 'button';
        var ims = bdImages(p), th = el('span', 'bd-thumb');
        if (ims.length) {
          var i2 = el('img'); i2.alt = ''; i2.loading = 'lazy'; i2.src = pthumb(ims[0], 360);
          i2.onerror = function () { this.remove(); th.classList.add('none'); th.appendChild(el('span', 'bd-ph', '📰')); };
          th.appendChild(i2);
        } else { th.classList.add('none'); th.appendChild(el('span', 'bd-ph', p['파일'] ? '📄' : '📰')); }
        if (ims.length > 1) th.appendChild(el('span', 'bd-tag cnt', ims.length + '쪽'));
        c.appendChild(th);
        var tx = el('span', 'bd-ctx'); tx.appendChild(el('small', 'bd-cdate', mdDate(p['날짜']))); tx.appendChild(el('strong', null, p['제목'] || '주보')); c.appendChild(tx);
        c.addEventListener('click', function () { BD.cur = p.ID; BD.page = 0; paintBoard(); $('bdBody').scrollTop = 0; });
        grid.appendChild(c);
      });
      box.appendChild(grid);
      if (rest.length > BD.shown) box.appendChild(btn('이전 주보 더 보기 (+' + (rest.length - BD.shown) + ') ▼', 'btn ghost bd-more', function () { BD.shown += 12; paintBoard(true); }));
    }
    return box;
  }

  function postNode(p) {
    var art = el('article', 'bd-post');
    art.appendChild(el('p', 'bd-pdate', kDate(p['날짜'])));
    art.appendChild(el('h3', 'bd-ptitle', p['제목'] || '주보'));
    if (ADMIN) {
      var tl = el('div', 'bd-ptools');
      tl.appendChild(btn('✏️ 수정', 'btn sm ghost', function () { openBulletinForm(p); }));
      tl.appendChild(btn('삭제', 'btn sm ghost danger-t', function () {
        if (!confirm('이 주보를 정말 삭제할까요? 되돌릴 수 없습니다.')) return;
        call({ action: 'bulletinDelete', id: p.ID }).then(function (j) { BD.posts = j.posts || []; toast('삭제했습니다.'); paintBoard(); }).catch(function (e) { toast(e.message, 'err'); });
      }));
      art.appendChild(tl);
    }
    if (p['내용']) art.appendChild(rtBody('bd-text', p['내용']));
    var imgs = bdImages(p), title = p['제목'] || '주보';
    if (p['파일']) {
      var pb = btn('📄 PDF로 보기', 'btn ghost bd-pdf', function () { openViewer({ '이름': title, '종류': 'pdf', '파일': p['파일'] }); });
      art.appendChild(pb);
    }
    var pics = el('div', 'bd-pics');
    imgs.forEach(function (u, i) {
      var fig = el('figure', 'bd-pic'), im = el('img'); im.alt = title + ' ' + (i + 1) + '쪽'; im.loading = 'lazy'; im.src = pthumb(u, 1600);
      im.addEventListener('click', function () { openViewer({ '이름': title + (imgs.length > 1 ? ' (' + (i + 1) + '/' + imgs.length + '쪽)' : ''), '종류': 'image', '파일': u }); });
      im.onerror = function () { fig.textContent = ''; fig.appendChild(boardMsg('사진을 불러올 수 없습니다.')); };
      fig.appendChild(im);
      if (imgs.length > 1) fig.appendChild(el('figcaption', null, (i + 1) + ' / ' + imgs.length + '쪽'));
      pics.appendChild(fig);
    });
    if (imgs.length) { art.appendChild(pics); art.appendChild(el('p', 'bd-tip', '사진을 누르면 크게 볼 수 있고 내려받을 수도 있습니다.')); }
    var list = BD.posts || [], at = list.indexOf(p), nav = el('div', 'bd-nav');
    var newer = at > 0 ? list[at - 1] : null, older = at >= 0 && at < list.length - 1 ? list[at + 1] : null;
    var ob = btn('‹ 이전 주보' + (older ? ' · ' + mdDate(older['날짜']) : ''), 'btn ghost', function () { showPost(older.ID); }); ob.disabled = !older;
    var nb = btn('다음 주보' + (newer ? ' · ' + mdDate(newer['날짜']) : '') + ' ›', 'btn ghost', function () { showPost(newer.ID); }); nb.disabled = !newer;
    nav.appendChild(ob); nav.appendChild(nb); art.appendChild(nav);
    return art;
  }

  /* ---- 주보 올리기 · 고치기 (관리자) ---- */
  function fArea(label, val, o) {
    o = o || {};
    var w = el('label', 'mf'); w.appendChild(el('span', 'mf-l', label));
    var t = el('textarea'); t.rows = o.rows || 4; t.maxLength = o.max || 2000; t.value = val || ''; if (o.ph) t.placeholder = o.ph;
    w.appendChild(t);
    if (o.hint) w.appendChild(el('small', 'mf-h', o.hint));
    return { node: w, label: label, get: function () { return t.value.trim(); } };
  }
  // 사진 여러 장 올리기: 이름순으로 올라가고, ◀ ▶ 로 순서를 바꾸고 ✕ 로 뺍니다.
  function fImages(label, list, max, o) {
    o = o || {};
    var UPL = o.upLabel || '📷 주보 사진 올리기 (여러 장 가능)', UN = o.unit == null ? '쪽' : o.unit;
    var items = list.slice(), w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', label));
    var grid = el('div', 'bdimgs'), file = el('input'); file.type = 'file'; file.accept = 'image/*'; file.multiple = true; file.hidden = true;
    function draw() {
      grid.textContent = ''; grid.hidden = !items.length;
      items.forEach(function (u, i) {
        var c = el('div', 'bdimg'), im = el('img'); im.alt = (i + 1) + UN; im.src = pthumb(u, 240); c.appendChild(im);
        c.appendChild(el('span', 'bdimg-n', (i + 1) + UN));
        var bs = el('span', 'bdimg-b');
        var l = btn('◀', 'adm-mini', function () { items.splice(i - 1, 0, items.splice(i, 1)[0]); draw(); }); l.disabled = i === 0; l.setAttribute('aria-label', (i + 1) + '쪽을 앞으로');
        var r = btn('▶', 'adm-mini', function () { items.splice(i + 1, 0, items.splice(i, 1)[0]); draw(); }); r.disabled = i === items.length - 1; r.setAttribute('aria-label', (i + 1) + '쪽을 뒤로');
        var x = btn('✕', 'adm-mini', function () { items.splice(i, 1); draw(); }); x.setAttribute('aria-label', (i + 1) + '쪽 빼기');
        bs.appendChild(l); bs.appendChild(r); bs.appendChild(x); c.appendChild(bs); grid.appendChild(c);
      });
    }
    var up = btn(UPL, 'btn sm', function () { file.click(); });
    file.addEventListener('change', function () {
      var fs = Array.prototype.slice.call(file.files).filter(function (f) { return /^image\//.test(f.type); });
      file.value = '';
      if (!fs.length) return;
      if (items.length + fs.length > max) { toast('사진은 ' + max + '장까지 올릴 수 있습니다.', 'err'); return; }
      fs.sort(function (a, b) { return a.name.localeCompare(b.name, 'ko', { numeric: true }); });
      up.disabled = true; busy(true);
      var i = 0, bad = 0;
      (function next() {
        if (i >= fs.length) { up.disabled = false; up.textContent = UPL; busy(false); if (!bad) toast('사진 ' + fs.length + '장이 올라갔습니다.'); return; }
        up.textContent = '올리는 중… (' + (i + 1) + '/' + fs.length + ')';
        uploadImage(fs[i], 2000).then(function (u) { items.push(u); draw(); })
          .catch(function (e) { bad++; toast(fs[i].name + ': ' + e.message, 'err'); })
          .then(function () { i++; next(); });
      })();
    });
    w.appendChild(grid); w.appendChild(up); w.appendChild(file);
    w.appendChild(el('small', 'mf-h', o.hint || '📐 권장 크기: A4 세로 1240×1754px (JPG·PNG). 여러 장을 한꺼번에 고르면 파일 이름순으로 1쪽, 2쪽… 순서로 올라갑니다. 큰 사진은 자동으로 줄어서 올라가며, 구글 드라이브의 "한빛포털_이미지" 폴더에 저장됩니다.'));
    draw();
    return { node: w, label: label, get: function () { return items.join('\n'); } };
  }
  function fPdf(label, val) {
    var url = val || '', w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', label));
    var info = el('div', 'fname'), file = el('input'); file.type = 'file'; file.accept = 'application/pdf,.pdf'; file.hidden = true;
    function refresh() { info.textContent = url ? '📄 PDF가 올라가 있습니다.' : '올린 PDF가 없습니다. (사진만 올려도 됩니다)'; }
    var up = btn('📄 PDF 올리기', 'btn sm', function () { file.click(); });
    var row = el('div', 'imgf-row'); row.appendChild(up); row.appendChild(btn('지우기', 'btn sm ghost', function () { url = ''; refresh(); })); row.appendChild(file);
    file.addEventListener('change', function () {
      var f = file.files[0]; file.value = ''; if (!f) return;
      if (!(f.type === 'application/pdf' || /\.pdf$/i.test(f.name))) { toast('PDF 파일을 골라 주세요.', 'err'); return; }
      up.disabled = true; up.textContent = '올리는 중…'; busy(true);
      uploadPdf(f).then(function (u) { url = u; refresh(); toast('PDF가 올라갔습니다.'); })
        .catch(function (e) { toast(e.message, 'err'); })
        .then(function () { up.disabled = false; up.textContent = '📄 PDF 올리기'; busy(false); });
    });
    w.appendChild(info); w.appendChild(row); w.appendChild(el('small', 'mf-h', 'PDF는 10MB 이하만 올릴 수 있습니다.'));
    refresh();
    return { node: w, label: label, get: function () { return url; } };
  }
  /* ---- 서식 있는 글 (주보 글: 글꼴·크기·색·굵게 등) ----
   * 글은 '<!--rt-->' 로 시작하는 HTML 로 저장됩니다. 보여 줄 때마다 허용된 태그·꾸밈만 남기고 다시 만들기 때문에
   * 어떤 내용이 들어 있어도 화면에서 코드가 실행되지 않습니다. (표시 이전에 쓴 보통 글은 그대로 보입니다) */
  var RT_MARK = '<!--rt-->';
  var RT_TAGS = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', S: 's', STRIKE: 's', DEL: 's', SUB: 'sub', SUP: 'sup', SPAN: 'span', FONT: 'span', DIV: 'div', P: 'div', H1: 'div', H2: 'div', H3: 'div', BR: 'br', UL: 'ul', OL: 'ol', LI: 'li', A: 'a' };
  var RT_DROP = { SCRIPT: 1, STYLE: 1, IFRAME: 1, OBJECT: 1, EMBED: 1, NOSCRIPT: 1, TEMPLATE: 1, SVG: 1, MATH: 1, TEXTAREA: 1, SELECT: 1, BUTTON: 1, INPUT: 1, HEAD: 1, TITLE: 1, FORM: 1, LINK: 1, META: 1 };
  function rtIsRich(s) { return String(s || '').indexOf(RT_MARK) === 0; }
  function rtFam(name) {   // 글꼴 이름 → 허용된 글꼴 묶음(FONT_LIST). 목록에 없는 글꼴은 버림
    var f = String(name || '').split(',')[0].replace(/["']/g, '').trim().toLowerCase();
    for (var i = 0; i < FONT_LIST.length; i++) if (FONT_LIST[i][2].split(',')[0].replace(/["']/g, '').trim().toLowerCase() === f) return FONT_LIST[i][2];
    return '';
  }
  function rtColor(v) {
    v = String(v || '').trim().toLowerCase();
    return (/^#[0-9a-f]{3,8}$/.test(v) || /^rgba?\(\s*[\d.]+%?(\s*,\s*[\d.]+%?){2,3}\s*\)$/.test(v)) ? v : '';
  }
  function rtStyle(s) {
    var out = [];
    String(s || '').split(';').forEach(function (d) {
      var i = d.indexOf(':'); if (i < 0) return;
      var k = d.slice(0, i).trim().toLowerCase(), v = d.slice(i + 1).trim().toLowerCase(), m;
      if (!v || /url\(|expression|javascript|[<>\\]/.test(v)) return;
      if (k === 'color' || k === 'background-color') { var c = rtColor(v); if (c) out.push(k + ':' + c); }
      else if (k === 'font-size') { m = v.match(/^(\d+(?:\.\d+)?)px$/); if (m && +m[1] >= 8 && +m[1] <= 96) out.push('font-size:' + m[1] + 'px'); }
      else if (k === 'font-family') { var f = rtFam(v); if (f) out.push('font-family:' + f); }
      else if (k === 'font-weight') { if (/^(normal|bold|[1-9]00)$/.test(v)) out.push('font-weight:' + v); }
      else if (k === 'font-style') { if (/^(normal|italic)$/.test(v)) out.push('font-style:' + v); }
      else if (k === 'text-decoration' || k === 'text-decoration-line') {
        var u = /underline/.test(v), l = /line-through/.test(v);
        if (u || l) out.push('text-decoration:' + (u ? 'underline' : '') + (u && l ? ' ' : '') + (l ? 'line-through' : ''));
      } else if (k === 'text-align') { if (/^(left|center|right|justify)$/.test(v)) out.push('text-align:' + v); else if (v === 'start') out.push('text-align:left'); else if (v === 'end') out.push('text-align:right'); }
      else if (k === 'line-height') { if (/^[1-3](\.\d+)?$/.test(v)) out.push('line-height:' + v); }
    });
    return out.join(';');
  }
  function rtWalk(src, dst) {
    Array.prototype.forEach.call(src.childNodes, function (n) {
      if (n.nodeType === 3) { dst.appendChild(document.createTextNode(n.nodeValue)); return; }
      if (n.nodeType !== 1) return;
      var tag = n.tagName; if (RT_DROP[tag]) return;
      var t = RT_TAGS[tag];
      if (!t) { rtWalk(n, dst); return; }
      var e = document.createElement(t);
      if (t === 'br') { dst.appendChild(e); return; }
      var st = rtStyle(n.getAttribute('style'));
      if (tag === 'FONT') {
        var fc = rtColor(n.getAttribute('color')), ff = rtFam(n.getAttribute('face'));
        st = (st ? st + ';' : '') + (fc ? 'color:' + fc + ';' : '') + (ff ? 'font-family:' + ff : '');
        st = st.replace(/;$/, '');
      }
      if (tag === 'H1' || tag === 'H2' || tag === 'H3') st = (st ? st + ';' : '') + 'font-weight:bold';
      if (st) e.setAttribute('style', st);
      if (t === 'a') {
        var h = safeUrl(n.getAttribute('href'));
        if (!h) { rtWalk(n, dst); return; }
        e.href = h; e.target = '_blank'; e.rel = 'noopener noreferrer';
      } else if (t === 'span' && !st) { rtWalk(n, dst); return; }
      rtWalk(n, e); dst.appendChild(e);
    });
  }
  function rtClean(html) {   // 깨끗하게 다시 만든 상자(div)를 돌려줌
    var doc = new DOMParser().parseFromString('<body>' + String(html || '').replace(RT_MARK, '') + '</body>', 'text/html');
    var box = document.createElement('div'); rtWalk(doc.body, box); return box;
  }
  function rtPlain(s) {   // 목록 미리보기용 보통 글
    if (!rtIsRich(s)) return String(s || '').replace(/\s+/g, ' ');
    var b = rtClean(s);
    Array.prototype.forEach.call(b.querySelectorAll('div,li'), function (x) { x.appendChild(document.createTextNode(' ')); });
    Array.prototype.forEach.call(b.querySelectorAll('br'), function (x) { x.parentNode.replaceChild(document.createTextNode(' '), x); });
    return b.textContent.replace(/\s+/g, ' ').trim();
  }
  function rtBody(cls, s) {
    if (!rtIsRich(s)) return el('div', cls, s);
    var d = el('div', cls + ' rt'), c = rtClean(s);
    while (c.firstChild) d.appendChild(c.firstChild);
    return d;
  }
  // 글 쓰는 칸: 위쪽 단추로 글꼴·크기·색·굵게·정렬·목록·링크를 꾸밉니다.
  function fRich(label, val) {
    var w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', label));
    var bar = el('div', 'rt-bar'), ed = el('div', 'rt-ed'), saved = null;
    ed.contentEditable = 'true'; ed.setAttribute('role', 'textbox'); ed.setAttribute('aria-multiline', 'true'); ed.setAttribute('aria-label', label);
    if (rtIsRich(val)) { var c0 = rtClean(val); while (c0.firstChild) ed.appendChild(c0.firstChild); }
    else if (val) String(val).split('\n').forEach(function (ln) { var d = el('div'); if (ln) d.appendChild(document.createTextNode(ln)); else d.appendChild(el('br')); ed.appendChild(d); });
    function onSel() {
      if (!ed.isConnected) { document.removeEventListener('selectionchange', onSel); return; }
      var s = getSelection(); if (s.rangeCount && ed.contains(s.anchorNode)) saved = s.getRangeAt(0).cloneRange();
    }
    document.addEventListener('selectionchange', onSel);
    function run(fn) {
      ed.focus();
      if (saved) { var s = getSelection(); s.removeAllRanges(); s.addRange(saved); }
      try { document.execCommand('styleWithCSS', false, true); } catch (e) { }
      fn(); onSel();
    }
    function ex(cmd, v) { return function () { document.execCommand(cmd, false, v == null ? null : v); }; }
    function tb(text, title, fn, cls) {
      var b = btn(text, 'rt-b' + (cls ? ' ' + cls : ''), function () { run(fn); });
      b.title = title; b.setAttribute('aria-label', title);
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });   // 글자 선택이 풀리지 않게
      return b;
    }
    function sel(title, opts, fn) {
      var s = el('select', 'rt-sel'); s.setAttribute('aria-label', title); s.title = title;
      opts.forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; s.appendChild(op); });
      s.addEventListener('change', function () { var v = s.value; s.selectedIndex = 0; if (v) run(function () { fn(v); }); });
      return s;
    }
    function color(title, text, cmd) {
      var l = el('label', 'rt-col'), i = el('input'); i.type = 'color'; i.value = cmd === 'foreColor' ? '#000000' : '#ffff00'; i.title = title;
      l.appendChild(el('span', null, text)); l.appendChild(i);
      i.addEventListener('change', function () { run(ex(cmd === 'hiliteColor' ? 'hiliteColor' : cmd, i.value)); });
      return l;
    }
    function setSize(px) {
      document.execCommand('fontSize', false, '7');
      Array.prototype.forEach.call(ed.querySelectorAll('font[size="7"], [style*="xxx-large"]'), function (n) {
        if (n.tagName === 'FONT') { var s = el('span'); while (n.firstChild) s.appendChild(n.firstChild); s.style.fontSize = px + 'px'; n.parentNode.replaceChild(s, n); }
        else n.style.fontSize = px + 'px';
      });
    }
    var r1 = el('div', 'rt-row'), r2 = el('div', 'rt-row');
    r1.appendChild(sel('글꼴', [['', '글꼴']].concat(FONT_LIST.map(function (f) { return [f[2].split(',')[0].replace(/["']/g, ''), f[1].replace(' (무료 글꼴)', '')]; })), function (v) { document.execCommand('fontName', false, v); }));
    r1.appendChild(sel('글자 크기', [['', '크기']].concat([12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 48].map(function (n) { return [String(n), n + 'px']; })), function (v) { setSize(+v); }));
    r1.appendChild(tb('B', '굵게', ex('bold'), 'rt-bold')); r1.appendChild(tb('I', '기울임', ex('italic'), 'rt-it')); r1.appendChild(tb('U', '밑줄', ex('underline'), 'rt-ul')); r1.appendChild(tb('S', '취소선', ex('strikeThrough'), 'rt-st'));
    r1.appendChild(tb('x²', '위 첨자', ex('superscript'))); r1.appendChild(tb('x₂', '아래 첨자', ex('subscript')));
    r1.appendChild(color('글자 색', '글자색', 'foreColor')); r1.appendChild(color('형광펜(배경) 색', '형광펜', 'hiliteColor'));
    r1.appendChild(tb('형광펜 지우기', '형광펜 지우기', ex('hiliteColor', 'transparent')));
    r2.appendChild(tb('⬅', '왼쪽 정렬', ex('justifyLeft'))); r2.appendChild(tb('↔', '가운데 정렬', ex('justifyCenter'))); r2.appendChild(tb('➡', '오른쪽 정렬', ex('justifyRight'))); r2.appendChild(tb('☰', '양쪽 정렬', ex('justifyFull')));
    r2.appendChild(tb('• 목록', '글머리 목록', ex('insertUnorderedList'))); r2.appendChild(tb('1. 목록', '번호 목록', ex('insertOrderedList')));
    r2.appendChild(tb('🔗 링크', '링크 넣기', function () {
      var u = prompt('연결할 주소를 넣어 주세요 (https:// 로 시작)', 'https://');
      if (!u) return; u = safeUrl(u.trim()); if (!u) { toast('올바른 주소가 아닙니다.', 'err'); return; }
      document.execCommand('createLink', false, u);
    }));
    r2.appendChild(tb('링크 풀기', '링크 풀기', ex('unlink')));
    r2.appendChild(tb('서식 지우기', '선택한 글의 꾸밈을 모두 지우기', function () { document.execCommand('removeFormat'); document.execCommand('unlink'); }));
    r2.appendChild(tb('↶', '되돌리기', ex('undo'))); r2.appendChild(tb('↷', '다시 하기', ex('redo')));
    bar.appendChild(r1); bar.appendChild(r2);
    ed.addEventListener('paste', function (e) {   // 붙여 넣은 글도 허용된 꾸밈만 남김
      var cd = e.clipboardData; if (!cd) return;
      e.preventDefault();
      var h = cd.getData('text/html');
      if (h) document.execCommand('insertHTML', false, rtClean(h).innerHTML); else document.execCommand('insertText', false, cd.getData('text/plain'));
    });
    w.appendChild(bar); w.appendChild(ed);
    w.appendChild(el('small', 'mf-h', '꾸밀 글자를 드래그해 고른 뒤 위의 단추를 누르세요. 글자색을 진하게(검정 계열) 정하면 야간 모드에서 잘 안 보일 수 있으니, 색을 따로 정하지 않은 글이 가장 무난합니다.'));
    return { node: w, label: label, get: function () {
      var c = rtClean(ed.innerHTML);
      if (!c.textContent.replace(/\u00a0/g, ' ').trim()) return '';
      return RT_MARK + c.innerHTML.replace(/(<div><br><\/div>)+$/, '');
    } };
  }
  function openBulletinForm(p) {
    var isNew = !p; p = p || {};
    formModal(isNew ? '주보 올리기' : '주보 수정', [
      { k: '날짜', f: fDate('주보 날짜 (주일 날짜)', p['날짜'] || fmtDate(nextSunday()), { req: true }) },
      { k: '제목', f: fText('제목', p['제목'], { max: 100, ph: '비워 두면 "12월 14일 주보"처럼 자동으로 들어갑니다' }) },
      { k: '내용', f: fRich('간단한 글 (선택)', p['내용']) },
      { k: '이미지', f: fImages('주보 사진', bdImages(p), 12) },
      { k: '파일', f: fPdf('주보 PDF (선택)', p['파일']) }
    ], {
      submitLabel: isNew ? '올리기' : '저장', successMsg: isNew ? '주보를 올렸습니다.' : '저장했습니다.',
      validate: function (v) { if (!v['이미지'] && !v['파일'] && !v['내용']) return '주보 사진이나 PDF, 또는 글을 하나 이상 넣어 주세요.'; },
      onSave: function (v) {
        if (!v['제목']) v['제목'] = mdDate(v['날짜']) + ' 주보';
        if (p.ID) v.ID = p.ID;
        return call({ action: 'bulletinSave', item: v }).then(function (j) {
          if (!j.posts) throw new Error('서버가 아직 옛 버전입니다. 새 Code.gs를 [배포 관리 → 새 버전]으로 배포해 주세요.');
          BD.posts = j.posts; BD.err = '';
        });
      },
      onDelete: p.ID ? function () { return call({ action: 'bulletinDelete', id: p.ID }).then(function (j) { BD.posts = j.posts || []; }); } : null,
      onDone: function () { if (BD.root) paintBoard(true); else openBoard(); },   // 메뉴에서 올렸다면 게시판을 열어 보여 줌
      after: function () { if (BD.root) paintBoard(true); }
    });
  }
  if (location.hash === '#bulletin') openBoard(null, true);

  /* ================= 설교 영상 ================= */
  // 앱의 [누르면 열리는 것]을 '설교 영상'으로 하면 이 페이지가 열립니다.
  // 맨 위에는 늘 주일설교(기본은 가장 최근 것)가 크게 나오고, 아래에 새벽예배·수요예배·지난 주일설교가 작은 그림으로 나옵니다.
  // 영상은 유튜브에 있고, 구글시트의 '설교' 탭에는 유튜브 주소·날짜·제목만 저장합니다.
  var SM = { root: null, items: null, err: '', cur: '', play: false, shown: {}, base: false, closing: false, key: null, adm: false };
  var SM_KINDS = [['주일', '주일설교', '📖'], ['새벽', '새벽예배', '🌅'], ['수요', '수요예배', '🕊️']];
  function smName(k) { for (var i = 0; i < SM_KINDS.length; i++) if (SM_KINDS[i][0] === k) return SM_KINDS[i][1]; return '설교'; }
  function ytId(u) {
    var s = String(u || '').trim();
    var m = s.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|live\/|shorts\/|v\/))([\w-]{11})(?![\w-])/i);
    return m ? m[1] : (/^[\w-]{11}$/.test(s) ? s : '');
  }
  function ytThumb(id, big) { return 'https://i.ytimg.com/vi/' + id + (big ? '/maxresdefault.jpg' : '/mqdefault.jpg'); }
  // 내가 정한 날짜가 늦은 것이 먼저, 날짜가 같으면 나중에 올린 것이 먼저
  function smSort(l) {
    return (l || []).slice().sort(function (a, b) {
      return String(b['날짜']).localeCompare(String(a['날짜'])) || String(b['작성일'] || '').localeCompare(String(a['작성일'] || ''));
    });
  }
  // 페이지 제목은 홈 화면의 앱 이름을 따라갑니다 (앱 이름을 바꾸면 여기도 바뀜)
  function appNameOf(kind, fallback) {
    var l = (DATA && DATA.apps) || [];
    for (var i = 0; i < l.length; i++) if (appKind(l[i]) === kind && (l[i]['이름'] || '').trim()) return l[i]['이름'].trim();
    return fallback;
  }
  function smFind(id) { var l = SM.items || []; for (var i = 0; i < l.length; i++) if (l[i].ID === id) return l[i]; return null; }
  function smOf(kind) { return (SM.items || []).filter(function (x) { return x['구분'] === kind; }); }
  function smMain() {   // 지금 위에 떠 있는 영상: 고른 것, 없으면 가장 최근 주일설교(그것도 없으면 가장 최근 영상)
    var c = SM.cur ? smFind(SM.cur) : null;
    return c || smOf('주일')[0] || (SM.items || [])[0] || null;
  }

  function loadSermons() {
    if (!API) { SM.err = '설교 영상은 관리 서버(Apps Script)를 연결해야 쓸 수 있습니다.'; return Promise.resolve(); }
    return pageGet('sermons', 'sermon')
      .then(function (j) {
        if (!j.ok) throw new Error(j.error || '오류');
        if (!j.items) throw new Error(ADMIN ? '서버가 아직 옛 버전입니다. 새 Code.gs를 [배포 관리 → 새 버전]으로 배포해 주세요.' : '설교 영상을 불러오지 못했습니다.');
        SM.items = smSort(j.items); SM.err = '';
      })
      .catch(function (e) { if (!SM.items) SM.err = (e && e.message && !/fetch|network|Failed/i.test(e.message)) ? e.message : '설교 영상을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'; });
  }

  function openSermons(fromHash) {
    if (SM.root) return;
    if (gatedKind('sermon')) { memberWall('sermon'); return; }
    var r = el('div', 'bd sm'); r.setAttribute('role', 'dialog'); r.setAttribute('aria-modal', 'true'); r.setAttribute('aria-label', '설교 영상');
    var head = el('div', 'bd-head'), hin = el('div', 'bd-hin');
    var back = btn('‹ 홈으로', 'bd-back', requestCloseSermons);
    var ttl = el('h2', 'bd-title', '🎬 ' + appNameOf('sermon', '설교 영상')), act = el('span', 'bd-btns'); act.id = 'smAct'; ttl.id = 'smTitle';
    hin.appendChild(back); hin.appendChild(ttl); hin.appendChild(act); head.appendChild(hin);
    var body = el('div', 'bd-body'); body.id = 'smBody';
    r.appendChild(head); r.appendChild(body);
    document.body.appendChild(r); document.body.classList.add('bd-open');
    SM.root = r; SM.cur = ''; SM.play = false; SM.shown = {}; SM.base = false; SM.closing = false;
    try {
      if (fromHash) history.replaceState({ sm: 1 }, '', '#sermon');
      else { history.pushState({ sm: 1 }, '', '#sermon'); SM.base = true; }
    } catch (e) { }
    SM.key = function (e) { if (e.key === 'Escape' && !modalEl) requestCloseSermons(); };
    document.addEventListener('keydown', SM.key);
    paintSermons();
    loadSermons().then(function () { if (SM.root) paintSermons(); });
  }
  function closeSermons() {
    if (!SM.root) return;
    document.removeEventListener('keydown', SM.key);
    SM.root.remove(); SM.root = null; SM.closing = false; SM.base = false;   // 영상도 함께 멈춤
    document.body.classList.remove('bd-open');
    if (location.hash === '#sermon') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } }
  }
  function requestCloseSermons() {
    if (SM.base) { SM.closing = true; history.go(-1); setTimeout(function () { if (SM.root && SM.closing) closeSermons(); }, 400); }
    else closeSermons();
  }
  window.addEventListener('popstate', function () {
    if (!SM.root) { if (location.hash === '#sermon') openSermons(true); return; }
    var s = history.state;
    if (SM.closing || !s || !s.sm) closeSermons();
  });

  function smPick(id) { SM.cur = id; SM.play = true; paintSermons(); var b = $('smBody'); if (b) b.scrollTo ? b.scrollTo({ top: 0, behavior: 'smooth' }) : (b.scrollTop = 0); }

  function smPlayer(v) {
    var box = el('div', 'sm-player');
    if (SM.play) {
      var f = el('iframe'); f.title = v['제목'] || '설교 영상';
      f.src = 'https://www.youtube-nocookie.com/embed/' + v['영상'] + '?autoplay=1&rel=0&playsinline=1';
      f.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'; f.allowFullscreen = true;
      f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      box.appendChild(f);
    } else {
      var b = el('button', 'sm-poster'); b.type = 'button'; b.setAttribute('aria-label', (v['제목'] || '설교') + ' 재생');
      var im = el('img'); im.alt = ''; im.src = ytThumb(v['영상'], true);
      im.onload = function () { if (im.naturalWidth && im.naturalWidth <= 120) im.src = ytThumb(v['영상']); };   // 큰 그림이 없으면 작은 그림으로
      im.onerror = function () { if (im.src.indexOf('maxres') > 0) im.src = ytThumb(v['영상']); };
      b.appendChild(im); b.appendChild(el('span', 'sm-play', '▶'));
      b.addEventListener('click', function () { SM.play = true; paintSermons(true); });
      box.appendChild(b);
    }
    return box;
  }

  function smCard(v, cur) {
    var c = el('button', 'sm-card' + (cur ? ' on' : '')); c.type = 'button';
    var th = el('span', 'sm-thumb'), im = el('img'); im.alt = ''; im.loading = 'lazy'; im.src = ytThumb(v['영상']);
    th.appendChild(im); th.appendChild(el('span', 'sm-pl', cur ? '재생 중' : '▶'));
    c.appendChild(th);
    var tx = el('span', 'sm-ctx');
    tx.appendChild(el('small', 'sm-cdate', mdDate(v['날짜']) + (v['설교자'] ? ' · ' + v['설교자'] : '')));
    tx.appendChild(el('strong', null, v['제목']));
    c.appendChild(tx);
    c.addEventListener('click', function () { smPick(v.ID); });
    return c;
  }

  function paintSermons(keepY) {
    var r = SM.root; if (!r) return;
    SM.adm = ADMIN;
    var nm = appNameOf('sermon', '설교 영상'); $('smTitle').textContent = '🎬 ' + nm; r.setAttribute('aria-label', nm);
    var act = $('smAct'); act.textContent = '';
    if (ADMIN) act.appendChild(btn('＋ 설교 올리기', 'btn sm', function () { openSermonForm(null); }));
    var body = $('smBody'), y = keepY ? body.scrollTop : 0;
    body.textContent = '';
    var wrap = el('div', 'bd-wrap sm-wrap');
    if (!SM.items) {
      if (SM.err) { wrap.appendChild(boardMsg(SM.err)); wrap.appendChild(btn('다시 불러오기', 'btn sm sm-retry', function () { SM.err = ''; paintSermons(); loadSermons().then(function () { paintSermons(); }); })); }
      else wrap.appendChild(boardMsg('불러오는 중…'));
      body.appendChild(wrap); return;
    }
    var main = smMain();
    if (!main) {
      wrap.appendChild(boardMsg('아직 올라온 설교 영상이 없습니다.', 'bd-empty'));
      if (ADMIN) wrap.appendChild(boardMsg('위의 [＋ 설교 올리기]를 눌러 유튜브 주소를 붙여 넣어 보세요.'));
      body.appendChild(wrap); return;
    }
    var top = smOf('주일')[0];
    // ── 맨 위: 큰 화면 ──
    var m = el('section', 'sm-main');
    m.appendChild(smPlayer(main));
    var info = el('div', 'sm-info');
    var tags = el('p', 'sm-tags');
    tags.appendChild(el('span', 'sm-kind k-' + main['구분'], smName(main['구분'])));
    if (top && main.ID === top.ID) tags.appendChild(el('span', 'sm-kind new', '최신'));
    tags.appendChild(el('span', 'sm-date', kDate(main['날짜'])));
    info.appendChild(tags);
    info.appendChild(el('h3', 'sm-title', main['제목']));
    var sub = [main['설교자'], main['본문']].filter(Boolean).join(' · ');
    if (sub) info.appendChild(el('p', 'sm-sub', sub));
    var tools = el('div', 'sm-tools');
    if (top && main.ID !== top.ID) tools.appendChild(btn('‹ 최신 주일설교로', 'btn sm', function () { SM.cur = ''; SM.play = false; paintSermons(); }));
    var yt = el('a', 'btn sm ghost', '유튜브에서 보기 ↗'); yt.href = 'https://youtu.be/' + main['영상']; yt.target = '_blank'; yt.rel = 'noopener';
    tools.appendChild(yt);
    if (ADMIN) {
      tools.appendChild(btn('✏️ 수정', 'btn sm ghost', function () { openSermonForm(main); }));
      tools.appendChild(btn('삭제', 'btn sm ghost danger-t', function () {
        if (!confirm('이 설교 영상을 목록에서 지울까요? (유튜브 영상은 그대로 남습니다)')) return;
        call({ action: 'sermonDelete', id: main.ID }).then(function (j) { SM.items = smSort(j.items); SM.cur = ''; SM.play = false; toast('삭제했습니다.'); paintSermons(); }).catch(function (e) { toast(e.message, 'err'); });
      }));
    }
    info.appendChild(tools); m.appendChild(info); wrap.appendChild(m);
    // ── 아래: 예배별 모음 (작은 그림) ──
    var secs = {};
    [['주일', '주일설교', '📖'], ['새벽', '새벽예배', '🌅'], ['수요', '수요예배', '🕊️']].forEach(function (k) {
      var list = smOf(k[0]);
      if (!list.length) return;
      var n = SM.shown[k[0]] || 6;
      var sec = el('section', 'sm-sec'); secs[k[0]] = sec;
      var h = el('h3', 'sm-sh'); h.appendChild(el('span', 'sm-shi', k[2])); h.appendChild(document.createTextNode(k[1])); h.appendChild(el('small', null, list.length + '개'));
      sec.appendChild(h);
      var grid = el('div', 'sm-grid');
      list.slice(0, n).forEach(function (v) { grid.appendChild(smCard(v, v.ID === main.ID)); });
      sec.appendChild(grid);
      if (list.length > n) sec.appendChild(btn('이전 영상 더 보기 (+' + (list.length - n) + ') ▼', 'btn ghost sm-more', function () { SM.shown[k[0]] = n + 6; paintSermons(true); }));
      wrap.appendChild(sec);
    });
    // ── 맨 위: 예배별 목차 (누르면 그 예배 모음으로 이동) ──
    var toc = el('nav', 'sm-toc'); toc.setAttribute('aria-label', '예배별 목차');
    [['주일', '주일설교', '📖'], ['새벽', '새벽예배', '🌅'], ['수요', '수요예배', '🕊️']].forEach(function (k) {
      var cnt = smOf(k[0]).length;
      var b = el('button', 'sm-toc-b' + (main['구분'] === k[0] ? ' on' : '')); b.type = 'button'; b.disabled = !cnt;
      b.appendChild(el('span', 'sm-shi', k[2])); b.appendChild(document.createTextNode(k[1])); b.appendChild(el('small', null, String(cnt)));
      b.addEventListener('click', function () { if (secs[k[0]]) secs[k[0]].scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      toc.appendChild(b);
    });
    wrap.insertBefore(toc, wrap.firstChild);
    body.appendChild(wrap);
    body.scrollTop = y;
  }

  /* ---- 설교 올리기 · 고치기 (관리자) ---- */
  function openSermonForm(v) {
    var isNew = !v; v = v || {};
    var kind = fSelect('예배 구분 *', v['구분'] || '주일', SM_KINDS.map(function (k) { return [k[0], k[1]]; }));
    var url = fText('유튜브 주소', v['영상'] ? 'https://youtu.be/' + v['영상'] : '', { req: true, max: 200, ph: 'https://youtu.be/…  또는  https://www.youtube.com/watch?v=…', hint: '유튜브 영상을 열고 [공유]를 누르면 나오는 주소를 붙여 넣으세요. 휴대폰 유튜브 앱에서 복사한 주소도 됩니다. 영상은 유튜브에서 [일부 공개] 또는 [공개]로 올려 두어야 합니다.' });
    var date = fDate('날짜', v['날짜'] || fmtDate(today()), { req: true });
    var title = fText('제목', v['제목'], { max: 100, ph: '비워 두면 유튜브 제목 또는 "12월 14일 주일설교"가 들어갑니다' });
    var who = fText('설교자 (선택)', v['설교자'], { max: 40, ph: '예) 담임목사 ○○○' });
    var text = fText('성경 본문 (선택)', v['본문'], { max: 80, ph: '예) 요한복음 3:16' });
    // 주소를 붙여 넣으면 미리 보기 그림과 유튜브 제목을 가져옴
    var uIn = url.node.querySelector('input'), tIn = title.node.querySelector('input');
    var pv = el('img', 'sm-pv'); pv.alt = ''; pv.hidden = true; url.node.appendChild(pv);
    var lastId = '';
    function check() {
      var id = ytId(uIn.value);
      if (id === lastId) return; lastId = id;
      if (!id) { pv.hidden = true; return; }
      pv.hidden = false; pv.src = ytThumb(id);
      if (tIn.value.trim()) return;
      try {
        fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id))
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) { if (j && j.title && lastId === id && !tIn.value.trim()) { tIn.value = j.title.slice(0, 100); tIn.dataset.auto = '1'; } })
          .catch(function () { });
      } catch (e) { }
    }
    uIn.addEventListener('input', check); uIn.addEventListener('change', check); setTimeout(check, 0);
    formModal(isNew ? '설교 올리기' : '설교 수정', [
      { k: '구분', f: kind }, { k: '영상', f: url }, { k: '날짜', f: date }, { k: '제목', f: title }, { k: '설교자', f: who }, { k: '본문', f: text }
    ], {
      submitLabel: isNew ? '올리기' : '저장', successMsg: isNew ? '설교 영상을 올렸습니다.' : '저장했습니다.',
      validate: function (x) { if (!ytId(x['영상'])) return '유튜브 주소가 올바르지 않습니다. 유튜브 영상의 [공유] 주소를 붙여 넣어 주세요.'; },
      onSave: function (x) {
        x['영상'] = 'https://youtu.be/' + ytId(x['영상']);
        if (!x['제목']) x['제목'] = mdDate(x['날짜']) + ' ' + (x['구분'] === '주일' ? '주일설교' : smName(x['구분']));
        if (v.ID) x.ID = v.ID;
        return call({ action: 'sermonSave', item: x }).then(function (j) {
          if (!j.items) throw new Error('서버가 아직 옛 버전입니다. 새 Code.gs를 [배포 관리 → 새 버전]으로 배포해 주세요.');
          SM.items = smSort(j.items); SM.err = '';
          return x['영상'];
        });
      },
      onDelete: v.ID ? function () { return call({ action: 'sermonDelete', id: v.ID }).then(function (j) { SM.items = smSort(j.items); SM.cur = ''; SM.play = false; }); } : null,
      onDone: function (yid) {
        if (!SM.root) { openSermons(); return; }
        // 방금 올린(고친) 영상이 주일설교가 아니면 그대로 위에 띄워 줌
        var id = ytId(yid), f = (SM.items || []).filter(function (z) { return ytId(z['영상']) === id; })[0];
        if (f && !isNew) { SM.cur = f.ID; SM.play = false; }
        paintSermons(true);
      },
      after: function () { if (SM.root) paintSermons(true); }
    });
  }
  if (location.hash === '#sermon') openSermons(true);

  /* ================= 온라인 헌금 ================= */
  // 앱의 [누르면 열리는 것]을 '온라인 헌금'으로 하면 이 페이지가 열립니다.
  // 문구와 계좌는 구글시트 '설정' 탭의 '헌금안내' 한 칸에 저장되며, 관리자가 [헌금 안내 고치기]로 바꿉니다.
  var GV = { root: null, base: false, closing: false, key: null, adm: false };
  var GV_DEF = {
    head: '감사함으로 드리는 헌금',
    intro: '하나님께서 주신 모든 것에 감사하며 정성껏 드리는 헌금입니다.\n예배에 함께하지 못하시거나 멀리 계실 때에도 아래 계좌로 마음을 드릴 수 있습니다.',
    bank: '새마을금고', num: '9002-1585-5439-4', holder: '한빛은혜교회',
    verse: '각각 그 마음에 정한 대로 할 것이요 인색함으로나 억지로 하지 말지니 하나님은 즐겨 내는 자를 사랑하시느니라',
    ref: '고린도후서 9:7',
    notes: '송금하실 때 보내는 분 이름과 헌금 종류를 함께 적어 주세요. 예) 홍길동 십일조, 홍길동 감사\n헌금 종류: 십일조 · 감사헌금 · 주정헌금 · 선교헌금 · 건축헌금 등\n계좌번호를 꼭 확인하신 뒤 송금해 주세요.'
  };
  function gvCfg() {
    var o = {}; try { o = JSON.parse(S()['헌금안내'] || '{}') || {}; } catch (e) { o = {}; }
    var c = {};
    Object.keys(GV_DEF).forEach(function (k) { c[k] = (typeof o[k] === 'string' && (o[k].trim() || (k !== 'bank' && k !== 'num' && k !== 'holder' && k !== 'head'))) ? o[k] : GV_DEF[k]; });
    return c;
  }
  function gvLines(s) { return String(s || '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function gvCopy(text, okMsg) {
    function fallback() {
      try {
        var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
        document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
        var ok = document.execCommand('copy'); ta.remove();
        if (ok) toast(okMsg); else toast('복사하지 못했습니다. 계좌번호를 길게 눌러 복사해 주세요.', 'err');
      } catch (e) { toast('복사하지 못했습니다. 계좌번호를 길게 눌러 복사해 주세요.', 'err'); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast(okMsg); }).catch(fallback);
    else fallback();
  }

  function openGive(fromHash) {
    if (GV.root) return;
    if (gatedKind('give')) { memberWall('give'); return; }
    var r = el('div', 'bd gv'); r.setAttribute('role', 'dialog'); r.setAttribute('aria-modal', 'true'); r.setAttribute('aria-label', '온라인 헌금');
    var head = el('div', 'bd-head'), hin = el('div', 'bd-hin');
    var back = btn('‹ 홈으로', 'bd-back', requestCloseGive);
    var ttl = el('h2', 'bd-title', '💝 ' + appNameOf('give', '온라인 헌금')), act = el('span', 'bd-btns'); act.id = 'gvAct'; ttl.id = 'gvTitle';
    hin.appendChild(back); hin.appendChild(ttl); hin.appendChild(act); head.appendChild(hin);
    var body = el('div', 'bd-body'); body.id = 'gvBody';
    r.appendChild(head); r.appendChild(body);
    document.body.appendChild(r); document.body.classList.add('bd-open');
    GV.root = r; GV.base = false; GV.closing = false;
    try {
      if (fromHash) history.replaceState({ gv: 1 }, '', '#give');
      else { history.pushState({ gv: 1 }, '', '#give'); GV.base = true; }
    } catch (e) { }
    GV.key = function (e) { if (e.key === 'Escape' && !modalEl) requestCloseGive(); };
    document.addEventListener('keydown', GV.key);
    paintGive();
  }
  function closeGive() {
    if (!GV.root) return;
    document.removeEventListener('keydown', GV.key);
    GV.root.remove(); GV.root = null; GV.closing = false; GV.base = false;
    document.body.classList.remove('bd-open');
    if (location.hash === '#give') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } }
  }
  function requestCloseGive() {
    if (GV.base) { GV.closing = true; history.go(-1); setTimeout(function () { if (GV.root && GV.closing) closeGive(); }, 400); }
    else closeGive();
  }
  window.addEventListener('popstate', function () {
    if (!GV.root) { if (location.hash === '#give') openGive(true); return; }
    var s = history.state;
    if (GV.closing || !s || !s.gv) closeGive();
  });

  function paintGive() {
    var r = GV.root; if (!r) return;
    GV.adm = ADMIN;
    var nm = appNameOf('give', '온라인 헌금'); $('gvTitle').textContent = '💝 ' + nm; r.setAttribute('aria-label', nm);
    var act = $('gvAct'); act.textContent = '';
    if (ADMIN) act.appendChild(btn('✏️ 내용 고치기', 'btn sm', function () { openGiveForm(); }));
    var body = $('gvBody'), y = body.scrollTop;
    body.textContent = '';
    var c = gvCfg(), wrap = el('div', 'bd-wrap gv-body');
    var hero = el('section', 'gv-hero');
    hero.appendChild(el('h3', 'gv-h', c.head));
    gvLines(c.intro).forEach(function (l) { hero.appendChild(el('p', 'gv-p', l)); });
    wrap.appendChild(hero);

    var card = el('section', 'gv-card'); card.setAttribute('aria-label', '교회 계좌');
    card.appendChild(el('p', 'gv-cl', '교회 계좌'));
    card.appendChild(el('p', 'gv-bank', c.bank));
    card.appendChild(el('p', 'gv-num', c.num));
    card.appendChild(el('p', 'gv-holder', '예금주  ' + c.holder));
    var bs = el('div', 'gv-btns');
    bs.appendChild(btn('계좌번호 복사', 'btn', function () { gvCopy(c.num.replace(/\D/g, ''), '계좌번호를 복사했습니다. (숫자만)'); }));
    bs.appendChild(btn('은행·예금주까지 복사', 'btn ghost', function () { gvCopy(c.bank + ' ' + c.num + ' 예금주: ' + c.holder, '계좌 안내를 복사했습니다.'); }));
    card.appendChild(bs);
    wrap.appendChild(card);

    if (c.verse.trim()) {
      var q = el('blockquote', 'gv-verse'); q.appendChild(el('p', '', c.verse.trim()));
      if (c.ref.trim()) q.appendChild(el('cite', '', '— ' + c.ref.trim()));
      wrap.appendChild(q);
    }
    var ns = gvLines(c.notes);
    if (ns.length) {
      var box = el('section', 'gv-notes'); box.appendChild(el('h4', 'gv-nh', '헌금하실 때 안내'));
      var ul = el('ul'); ns.forEach(function (n) { ul.appendChild(el('li', '', n)); }); box.appendChild(ul);
      var tel = String(S()['교회전화'] || '').replace(/^'/, '').trim();
      if (/^[0-9+\-() ]{7,20}$/.test(tel)) { var a = el('a', 'gv-tel', '☎ 문의 ' + tel); a.href = 'tel:' + tel.replace(/[^0-9+]/g, ''); box.appendChild(a); }
      wrap.appendChild(box);
    }
    body.appendChild(wrap);
    body.scrollTop = y;
  }

  function saveGive(value) {
    return saveSettings({ '헌금안내': value }).then(function (j) {
      // 예전 버전의 Code.gs 는 '헌금안내'를 모른 채 '성공'으로 답하므로, 실제로 저장되었는지 확인합니다.
      if (value && (S()['헌금안내'] || '') !== value) throw new Error('저장되지 않았습니다. Apps Script에 새 Code.gs를 붙여넣고 [배포 관리 → 새 버전]으로 다시 배포해 주세요.');
      return j;
    });
  }
  function openGiveForm() {
    var c = gvCfg();
    var head = fText('제목 문구', c.head, { req: true, max: 60, ph: '예) 감사함으로 드리는 헌금' });
    var intro = fArea('안내 글', c.intro, { rows: 4, max: 500, hint: '줄을 바꾸면 문단이 나뉩니다.' });
    var bank = fText('은행', c.bank, { req: true, max: 30, ph: '예) 새마을금고' });
    var num = fText('계좌번호', c.num, { req: true, max: 40, ph: '예) 9002-1585-5439-4', hint: '하이픈(-)은 넣어도 되고 빼도 됩니다. 신중하게 확인해 주세요.' });
    var holder = fText('예금주', c.holder, { req: true, max: 30 });
    var verse = fArea('말씀 (선택)', c.verse, { rows: 3, max: 300, hint: '비워 두면 말씀 칸이 나오지 않습니다.' });
    var ref = fText('말씀 출처 (선택)', c.ref, { max: 40, ph: '예) 고린도후서 9:7' });
    var notes = fArea('안내 사항 (선택)', c.notes, { rows: 6, max: 800, hint: '한 줄에 하나씩 쓰면 목록으로 나옵니다. 비워 두면 안내 칸이 나오지 않습니다.' });
    var reset = btn('처음 문구로', 'btn ghost', function () {
      if (!confirm('안내 문구와 계좌를 처음 상태로 되돌릴까요?')) return;
      busy(true); saveGive('').then(function () { busy(false); closeModal(); toast('처음 문구로 되돌렸습니다.'); if (GV.root) paintGive(); })
        .catch(function (e) { busy(false); toast(e.message || '저장하지 못했습니다.', 'err'); });
    });
    formModal('온라인 헌금 안내 고치기', [
      { k: 'head', f: head }, { k: 'intro', f: intro }, { k: 'bank', f: bank }, { k: 'num', f: num }, { k: 'holder', f: holder },
      { k: 'verse', f: verse }, { k: 'ref', f: ref }, { k: 'notes', f: notes }
    ], {
      submitLabel: '저장', successMsg: '헌금 안내를 저장했습니다.', extra: [reset],
      note: '👀 저장하면 온라인 헌금 페이지에 바로 반영됩니다. 계좌번호는 한 글자라도 틀리면 헌금이 다른 곳으로 가니, 저장 전에 꼭 다시 확인해 주세요.',
      validate: function (x) { if (!/^[0-9][0-9\- ]{4,38}[0-9]$/.test(x.num)) return '계좌번호는 숫자와 하이픈(-)만 입력해 주세요.'; },
      onSave: function (x) { return saveGive(JSON.stringify(x)); },
      onDone: function () { if (!GV.root) openGive(); else paintGive(); }
    });
  }
  if (location.hash === '#give') openGive(true);

  /* ================= 예배 안내 ================= */
  // 앱의 [누르면 열리는 것]을 '예배 안내'로 하면 열립니다. 내용은 구글시트 '설정' 탭의 '예배안내' 한 칸에 저장됩니다.
  var WS = { root: null, base: false, closing: false, key: null, adm: false };
  var WS_DEF = {
    head: '함께 드리는 예배',
    intro: '한빛은혜교회의 예배에 여러분을 초대합니다.\n처음 오시는 분도 부담 없이 오셔서 함께 예배드리실 수 있습니다.',
    items: [
      { n: '주일 오전예배', t: '주일 오전 11:00', p: '', d: '' },
      { n: '주일 오후예배', t: '주일 오후 1:00', p: '', d: '' },
      { n: '교회학교 예배', t: '주일 오전 11:00', p: '', d: '' },
      { n: '수요예배', t: '매주 수요일 오후 7:30', p: '', d: '' },
      { n: '새벽기도회', t: '월~토 오전 5:00', p: '', d: '' },
      { n: '금요중보기도회', t: '매월 첫째 금요일 오후 8:00', p: '', d: '' }
    ],
    notes: '예배 시간은 사정에 따라 바뀔 수 있습니다. 변경되면 홈 화면의 소식과 일정으로 알려 드립니다.'
  };
  function wsCfg() {
    var o = {}; try { o = JSON.parse(S()['예배안내'] || '{}') || {}; } catch (e) { o = {}; }
    var c = { head: WS_DEF.head, intro: WS_DEF.intro, items: WS_DEF.items, notes: WS_DEF.notes };
    if (typeof o.head === 'string' && o.head.trim()) c.head = o.head;
    if (typeof o.intro === 'string') c.intro = o.intro;
    if (typeof o.notes === 'string') c.notes = o.notes;
    if (Array.isArray(o.items)) {
      var l = o.items.filter(function (x) { return x && typeof x.n === 'string' && x.n.trim(); }).slice(0, 20).map(function (x) {
        return { n: String(x.n).trim(), t: String(x.t || '').trim(), p: String(x.p || '').trim(), d: String(x.d || '').trim() };
      });
      if (l.length) c.items = l;
    }
    return c;
  }
  function openWorship(fromHash) {
    if (WS.root) return;
    if (gatedKind('worship')) { memberWall('worship'); return; }
    var r = el('div', 'bd ws'); r.setAttribute('role', 'dialog'); r.setAttribute('aria-modal', 'true'); r.setAttribute('aria-label', '예배 안내');
    var head = el('div', 'bd-head'), hin = el('div', 'bd-hin');
    var back = btn('‹ 홈으로', 'bd-back', requestCloseWorship);
    var ttl = el('h2', 'bd-title', '⛪ ' + appNameOf('worship', '예배 안내')), act = el('span', 'bd-btns'); act.id = 'wsAct'; ttl.id = 'wsTitle';
    hin.appendChild(back); hin.appendChild(ttl); hin.appendChild(act); head.appendChild(hin);
    var body = el('div', 'bd-body'); body.id = 'wsBody';
    r.appendChild(head); r.appendChild(body);
    document.body.appendChild(r); document.body.classList.add('bd-open');
    WS.root = r; WS.base = false; WS.closing = false;
    try {
      if (fromHash) history.replaceState({ ws: 1 }, '', '#worship');
      else { history.pushState({ ws: 1 }, '', '#worship'); WS.base = true; }
    } catch (e) { }
    WS.key = function (e) { if (e.key === 'Escape' && !modalEl) requestCloseWorship(); };
    document.addEventListener('keydown', WS.key);
    paintWorship();
  }
  function closeWorship() {
    if (!WS.root) return;
    document.removeEventListener('keydown', WS.key);
    WS.root.remove(); WS.root = null; WS.closing = false; WS.base = false;
    document.body.classList.remove('bd-open');
    if (location.hash === '#worship') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } }
  }
  function requestCloseWorship() {
    if (WS.base) { WS.closing = true; history.go(-1); setTimeout(function () { if (WS.root && WS.closing) closeWorship(); }, 400); }
    else closeWorship();
  }
  window.addEventListener('popstate', function () {
    if (!WS.root) { if (location.hash === '#worship') openWorship(true); return; }
    var s = history.state;
    if (WS.closing || !s || !s.ws) closeWorship();
  });
  function paintWorship() {
    var r = WS.root; if (!r) return;
    WS.adm = ADMIN;
    var nm = appNameOf('worship', '예배 안내'); $('wsTitle').textContent = '⛪ ' + nm; r.setAttribute('aria-label', nm);
    var act = $('wsAct'); act.textContent = '';
    if (ADMIN) act.appendChild(btn('✏️ 내용 고치기', 'btn sm', function () { openWorshipForm(); }));
    var body = $('wsBody'), y = body.scrollTop; body.textContent = '';
    var c = wsCfg(), wrap = el('div', 'bd-wrap gv-body ws-body');
    var hero = el('section', 'gv-hero'); hero.appendChild(el('h3', 'gv-h', c.head));
    gvLines(c.intro).forEach(function (l) { hero.appendChild(el('p', 'gv-p', l)); });
    wrap.appendChild(hero);
    var list = el('div', 'ws-list');
    c.items.forEach(function (x) {
      var card = el('section', 'ws-card');
      card.appendChild(el('h4', 'ws-n', x.n));
      if (x.t) card.appendChild(el('p', 'ws-t', x.t));
      if (x.p) card.appendChild(el('p', 'ws-p', '장소  ' + x.p));
      if (x.d) card.appendChild(el('p', 'ws-d', x.d));
      list.appendChild(card);
    });
    wrap.appendChild(list);
    var s = S(), addr = String(s['교회주소'] || '').replace(/^'/, '').trim(), tel = String(s['교회전화'] || '').replace(/^'/, '').trim();
    var telOk = /^[0-9+\-() ]{7,20}$/.test(tel);
    if (addr || telOk) {
      var info = el('section', 'ws-info');
      if (addr) {   // 주소를 누르면 홈 화면의 [오시는 길] 지도로 이동 (지도가 없으면 네이버 지도 검색)
        var al = el('a', 'ws-addr', '📍 ' + addr + '  · 오시는 길 보기 ›'); al.href = '#mapSec';
        al.addEventListener('click', function (e) {
          e.preventDefault();
          var m = mapSec;
          if (m && !m.hidden) { var wait = WS.base ? 450 : 60; requestCloseWorship(); setTimeout(function () { m.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, wait); }
          else window.open('https://map.naver.com/p/search/' + encodeURIComponent(addr), '_blank', 'noopener');
        });
        var ap = el('p', ''); ap.appendChild(al); info.appendChild(ap);
      }
      if (telOk) { var a = el('a', 'gv-tel', '☎ 문의 ' + tel); a.href = 'tel:' + tel.replace(/[^0-9+]/g, ''); info.appendChild(a); }
      wrap.appendChild(info);
    }
    var ns = gvLines(c.notes);
    if (ns.length) {
      var box = el('section', 'gv-notes'); box.appendChild(el('h4', 'gv-nh', '안내'));
      var ul = el('ul'); ns.forEach(function (n) { ul.appendChild(el('li', '', n)); }); box.appendChild(ul); wrap.appendChild(box);
    }
    body.appendChild(wrap); body.scrollTop = y;
  }
  function saveWorship(value) {
    return saveSettings({ '예배안내': value }).then(function (j) {
      if (value && (S()['예배안내'] || '') !== value) throw new Error('저장되지 않았습니다. Apps Script에 새 Code.gs를 붙여넣고 [배포 관리 → 새 버전]으로 다시 배포해 주세요.');
      return j;
    });
  }
  // 예배 목록 편집: 이름·시간·장소·안내를 줄마다 입력하고, ▲▼로 순서를 바꾸고 ✕로 뺍니다.
  function fWorshipItems(items) {
    var rows = items.map(function (x) { return { n: x.n, t: x.t, p: x.p, d: x.d }; });
    var w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', '예배 목록 *'));
    var box = el('div'); w.appendChild(box);
    function draw() {
      box.textContent = '';
      rows.forEach(function (x, i) {
        var row = el('div', 'ws-row');
        [['n', '예배 이름 (예: 수요예배)', 40], ['t', '시간 (예: 매주 수요일 오후 7:30)', 50], ['p', '장소 (선택)', 40], ['d', '한 줄 안내 (선택)', 80]].forEach(function (f) {
          var inp = el('input'); inp.type = 'text'; inp.maxLength = f[2]; inp.value = x[f[0]] || ''; inp.placeholder = f[1]; inp.setAttribute('aria-label', f[1]);
          if (f[0] === 'd') inp.className = 'ws-d2';
          inp.addEventListener('input', function () { x[f[0]] = inp.value; });
          row.appendChild(inp);
        });
        var bs = el('span', 'ws-bs');
        var up = btn('▲', 'adm-mini', function () { rows.splice(i - 1, 0, rows.splice(i, 1)[0]); draw(); }); up.disabled = i === 0; up.setAttribute('aria-label', '위로');
        var dn = btn('▼', 'adm-mini', function () { rows.splice(i + 1, 0, rows.splice(i, 1)[0]); draw(); }); dn.disabled = i === rows.length - 1; dn.setAttribute('aria-label', '아래로');
        var rm = btn('✕ 빼기', 'adm-mini', function () { rows.splice(i, 1); draw(); });
        bs.appendChild(up); bs.appendChild(dn); bs.appendChild(rm); row.appendChild(bs); box.appendChild(row);
      });
      if (rows.length < 20) box.appendChild(btn('＋ 예배 추가', 'btn sm ghost', function () { rows.push({ n: '', t: '', p: '', d: '' }); draw(); var l = box.querySelectorAll('.ws-row'); var f = l[l.length - 1]; if (f) f.querySelector('input').focus(); }));
    }
    draw();
    return { node: w, label: '예배 목록', get: function () { return JSON.stringify(rows.filter(function (x) { return x.n.trim(); }).map(function (x) { return { n: x.n.trim(), t: x.t.trim(), p: x.p.trim(), d: x.d.trim() }; })); } };
  }
  function openWorshipForm() {
    var c = wsCfg();
    var head = fText('제목 문구', c.head, { req: true, max: 60 });
    var intro = fArea('안내 글', c.intro, { rows: 3, max: 400, hint: '줄을 바꾸면 문단이 나뉩니다. 비워 두면 나오지 않습니다.' });
    var items = fWorshipItems(c.items);
    var notes = fArea('안내 사항 (선택)', c.notes, { rows: 4, max: 600, hint: '한 줄에 하나씩 쓰면 목록으로 나옵니다. 비워 두면 안내 칸이 나오지 않습니다.' });
    var reset = btn('처음 문구로', 'btn ghost', function () {
      if (!confirm('예배 안내를 처음 상태로 되돌릴까요?')) return;
      busy(true); saveWorship('').then(function () { busy(false); closeModal(); toast('처음 문구로 되돌렸습니다.'); if (WS.root) paintWorship(); })
        .catch(function (e) { busy(false); toast(e.message || '저장하지 못했습니다.', 'err'); });
    });
    formModal('예배 안내 고치기', [{ k: 'head', f: head }, { k: 'intro', f: intro }, { k: 'items', f: items }, { k: 'notes', f: notes }], {
      submitLabel: '저장', successMsg: '예배 안내를 저장했습니다.', extra: [reset],
      note: '👀 저장하면 예배 안내 페이지에 바로 반영됩니다. 교회 주소와 전화번호는 [화면 설정]에 입력한 것이 자동으로 나옵니다.',
      validate: function (x) { if (JSON.parse(x.items).length < 1) return '예배를 한 개 이상 입력해 주세요. (예배 이름 필수)'; },
      onSave: function (x) { return saveWorship(JSON.stringify({ head: x.head, intro: x.intro, items: JSON.parse(x.items), notes: x.notes })); },
      onDone: function () { if (!WS.root) openWorship(); else paintWorship(); }
    });
  }
  if (location.hash === '#worship') openWorship(true);

  /* ================= 교우소식 (게시판) ================= */
  // 앱의 [누르면 열리는 것]을 '교우소식'으로 하면 열립니다. 글은 구글시트 '교우소식' 탭에 저장됩니다.
  // 누구나 읽을 수 있고, 올리기·고치기·지우기는 관리자만 할 수 있습니다. 글에는 사진과 링크를 붙일 수 있습니다.
  var NW = { root: null, posts: null, err: '', view: '', shown: 10, base: false, closing: false, key: null, adm: false, listY: 0 };
  function nwImgs(p) { return String(p['이미지'] || '').split(/\s*\n\s*/).map(function (s) { return s.trim(); }).filter(Boolean); }
  function nwLinks(p) {   // 한 줄에 "이름 | 주소"
    return String(p['링크'] || '').split(/\s*\n\s*/).map(function (l) {
      var m = l.split('|'), url = safeUrl((m.length > 1 ? m.slice(1).join('|') : m[0]).trim());
      return url ? { n: (m.length > 1 ? m[0].trim() : '') || '링크 열기', u: url } : null;
    }).filter(Boolean);
  }
  function nwFind(id) { var l = NW.posts || []; for (var i = 0; i < l.length; i++) if (l[i].ID === id) return l[i]; return null; }
  function nwSort(l) {
    return (l || []).slice().sort(function (a, b) {
      return String(b['날짜']).localeCompare(String(a['날짜'])) || String(b['작성일'] || '').localeCompare(String(a['작성일'] || ''));
    });
  }
  // 글 안의 인터넷 주소(https://…)를 눌러서 열 수 있게 바꿉니다. (글자는 textContent 로만 넣어 코드가 실행되지 않음)
  function nwText(text) {
    var box = el('div', 'nw-text');
    String(text || '').split(/(https?:\/\/[^\s<>"']+)/g).forEach(function (part, i) {
      if (i % 2 && safeUrl(part)) { var a = el('a', null, part); a.href = safeUrl(part); a.target = '_blank'; a.rel = 'noopener noreferrer'; box.appendChild(a); }
      else box.appendChild(document.createTextNode(part));
    });
    return box;
  }
  function loadNews() {
    if (!API) { NW.err = '교우소식은 관리 서버(Apps Script)를 연결해야 쓸 수 있습니다.'; return Promise.resolve(); }
    return pageGet('news', 'news')
      .then(function (j) {
        if (!j.ok) throw new Error(j.error || '오류');
        if (!j.posts) throw new Error(ADMIN ? '서버가 아직 옛 버전입니다. 새 Code.gs를 [배포 관리 → 새 버전]으로 배포해 주세요.' : '교우소식을 불러오지 못했습니다.');
        NW.posts = nwSort(j.posts); NW.err = '';
      })
      .catch(function (e) { if (!NW.posts) NW.err = (e && e.message && !/fetch|network|Failed/i.test(e.message)) ? e.message : '교우소식을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'; });
  }
  function openNews(id, fromHash) {
    if (!NW.root && gatedKind('news')) { memberWall('news'); return; }
    if (!NW.root) {
      var r = el('div', 'bd nw'); r.setAttribute('role', 'dialog'); r.setAttribute('aria-modal', 'true'); r.setAttribute('aria-label', '교우소식');
      var head = el('div', 'bd-head'), hin = el('div', 'bd-hin');
      var back = btn('‹ 홈으로', 'bd-back', requestCloseNews);
      var ttl = el('h2', 'bd-title', '👥 ' + appNameOf('news', '교우소식')), act = el('span', 'bd-btns'); act.id = 'nwAct'; ttl.id = 'nwTitle';
      hin.appendChild(back); hin.appendChild(ttl); hin.appendChild(act); head.appendChild(hin);
      var body = el('div', 'bd-body'); body.id = 'nwBody';
      r.appendChild(head); r.appendChild(body);
      document.body.appendChild(r); document.body.classList.add('bd-open');
      NW.root = r; NW.shown = 10; NW.base = false; NW.closing = false;
      try {
        if (fromHash) history.replaceState({ nw: 1 }, '', '#news');
        else { history.pushState({ nw: 1 }, '', '#news'); NW.base = true; }
      } catch (e) { }
      NW.key = function (e) { if (e.key === 'Escape' && !modalEl) requestCloseNews(); };
      document.addEventListener('keydown', NW.key);
      NW.view = ''; paintNews();
      loadNews().then(function () { if (NW.root) { if (NW.view && !nwFind(NW.view)) NW.view = ''; paintNews(); } });
    }
  }
  function closeNews() {
    if (!NW.root) return;
    document.removeEventListener('keydown', NW.key);
    NW.root.remove(); NW.root = null; NW.view = ''; NW.closing = false; NW.base = false;
    document.body.classList.remove('bd-open');
    if (location.hash === '#news') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } }
  }
  function requestCloseNews() {
    var steps = (NW.view ? 1 : 0) + (NW.base ? 1 : 0);
    if (steps > 0) { NW.closing = true; history.go(-steps); setTimeout(function () { if (NW.root && NW.closing) closeNews(); }, 400); }
    else closeNews();
  }
  function nwShow(id) {
    var body = $('nwBody'); if (body) NW.listY = body.scrollTop;
    try { history.pushState({ nw: 2, id: id }, '', '#news'); } catch (e) { }
    NW.view = id; paintNews(); if (body) body.scrollTop = 0;
  }
  function nwBack() { if (history.state && history.state.nw === 2) history.back(); else { NW.view = ''; paintNews(); } }
  window.addEventListener('popstate', function () {
    if (!NW.root) { if (location.hash === '#news') openNews(null, true); return; }
    var s = history.state;
    if (NW.closing || !s || !s.nw) { closeNews(); return; }
    NW.view = s.nw === 2 ? (s.id || '') : '';
    paintNews();
    var b = $('nwBody'); if (b && !NW.view) b.scrollTop = NW.listY;
  });

  function paintNews() {
    var r = NW.root; if (!r) return;
    NW.adm = ADMIN;
    var nm = appNameOf('news', '교우소식'); $('nwTitle').textContent = '👥 ' + nm; r.setAttribute('aria-label', nm);
    var act = $('nwAct'); act.textContent = '';
    if (ADMIN) act.appendChild(btn('＋ 글쓰기', 'btn sm', function () { openNewsForm(null); }));
    var body = $('nwBody'), y = body.scrollTop; body.textContent = '';
    var wrap = el('div', 'bd-wrap nw-body');
    if (!NW.posts) {
      if (NW.err) { wrap.appendChild(boardMsg(NW.err)); wrap.appendChild(btn('다시 불러오기', 'btn sm', function () { NW.err = ''; paintNews(); loadNews().then(function () { paintNews(); }); })); }
      else wrap.appendChild(boardMsg('불러오는 중…'));
      body.appendChild(wrap); return;
    }
    var p = NW.view ? nwFind(NW.view) : null;
    if (NW.view && !p) { NW.view = ''; }
    if (p) { wrap.appendChild(nwPost(p)); body.appendChild(wrap); body.scrollTop = y; return; }
    if (!NW.posts.length) {
      wrap.appendChild(boardMsg('아직 올라온 소식이 없습니다.', 'bd-empty'));
      if (ADMIN) wrap.appendChild(boardMsg('위의 [＋ 글쓰기]를 눌러 첫 소식을 올려 보세요.'));
      body.appendChild(wrap); return;
    }
    var list = el('div', 'nw-list');
    NW.posts.slice(0, NW.shown).forEach(function (q) {
      var card = el('button', 'nw-item'); card.type = 'button';
      var im = nwImgs(q)[0];
      var th = el('span', 'nw-th');
      if (im) { var i2 = el('img'); i2.alt = ''; i2.loading = 'lazy'; i2.src = pthumb(im, 400); i2.onerror = function () { th.textContent = '👥'; i2.remove(); }; th.appendChild(i2); }
      else th.textContent = '👥';
      var tx = el('span', 'nw-tx');
      tx.appendChild(el('span', 'nw-date', kDate(q['날짜'])));
      tx.appendChild(el('strong', 'nw-title', q['제목'] || '교우소식'));
      var sn = String(q['내용'] || '').replace(/\s+/g, ' ').trim();
      if (sn) tx.appendChild(el('span', 'nw-sn', sn.length > 90 ? sn.slice(0, 90) + '…' : sn));
      var tags = [];
      if (nwImgs(q).length) tags.push('🖼 사진 ' + nwImgs(q).length);
      if (nwLinks(q).length) tags.push('🔗 링크 ' + nwLinks(q).length);
      if (tags.length) tx.appendChild(el('span', 'nw-tags', tags.join('  ')));
      card.appendChild(th); card.appendChild(tx);
      card.addEventListener('click', function () { nwShow(q.ID); });
      list.appendChild(card);
    });
    wrap.appendChild(list);
    if (NW.posts.length > NW.shown) wrap.appendChild(btn('이전 소식 더 보기 (' + (NW.posts.length - NW.shown) + ')', 'btn ghost nw-more', function () { NW.shown += 10; paintNews(true); }));
    body.appendChild(wrap); body.scrollTop = y;
  }

  function nwPost(p) {
    var art = el('article', 'bd-post nw-post');
    art.appendChild(btn('‹ 목록으로', 'btn sm ghost nw-bk', nwBack));
    art.appendChild(el('p', 'bd-pdate', kDate(p['날짜'])));
    art.appendChild(el('h3', 'bd-ptitle', p['제목'] || '교우소식'));
    if (ADMIN) {
      var tl = el('div', 'bd-ptools');
      tl.appendChild(btn('✏️ 수정', 'btn sm ghost', function () { openNewsForm(p); }));
      tl.appendChild(btn('삭제', 'btn sm ghost danger-t', function () {
        if (!confirm('이 글을 정말 삭제할까요? 되돌릴 수 없습니다.')) return;
        call({ action: 'newsDelete', id: p.ID }).then(function (j) { NW.posts = nwSort(j.posts || []); toast('삭제했습니다.'); nwBack(); }).catch(function (e) { toast(e.message, 'err'); });
      }));
      art.appendChild(tl);
    }
    if (p['내용']) art.appendChild(nwText(p['내용']));
    var imgs = nwImgs(p), title = p['제목'] || '교우소식';
    if (imgs.length) {
      var pics = el('div', 'bd-pics');
      imgs.forEach(function (u, i) {
        var fig = el('figure', 'bd-pic'), im = el('img'); im.alt = title + ' 사진 ' + (i + 1); im.loading = 'lazy'; im.src = pthumb(u, 1600);
        im.addEventListener('click', function () { openViewer({ '이름': title + (imgs.length > 1 ? ' (' + (i + 1) + '/' + imgs.length + ')' : ''), '종류': 'image', '파일': u }); });
        im.onerror = function () { fig.textContent = ''; fig.appendChild(boardMsg('사진을 불러올 수 없습니다.')); };
        fig.appendChild(im); pics.appendChild(fig);
      });
      art.appendChild(pics); art.appendChild(el('p', 'bd-tip', '사진을 누르면 크게 볼 수 있습니다.'));
    }
    var ls = nwLinks(p);
    if (ls.length) {
      var lb = el('div', 'nw-links');
      ls.forEach(function (l) { var a = el('a', 'btn ghost', '🔗 ' + l.n); a.href = l.u; a.target = '_blank'; a.rel = 'noopener noreferrer'; lb.appendChild(a); });
      art.appendChild(lb);
    }
    var list = NW.posts || [], at = list.indexOf(p), nav = el('div', 'bd-nav');
    var newer = at > 0 ? list[at - 1] : null, older = at >= 0 && at < list.length - 1 ? list[at + 1] : null;
    var ob = btn('‹ 이전 글', 'btn ghost', function () { nwShowSwap(older.ID); }); ob.disabled = !older;
    var nb = btn('다음 글 ›', 'btn ghost', function () { nwShowSwap(newer.ID); }); nb.disabled = !newer;
    nav.appendChild(ob); nav.appendChild(nb); art.appendChild(nav);
    return art;
  }
  function nwShowSwap(id) {   // 이전/다음 글: 이동 기록을 쌓지 않고 바꿔 끼움
    try { history.replaceState({ nw: 2, id: id }, '', '#news'); } catch (e) { }
    NW.view = id; paintNews(); $('nwBody').scrollTop = 0;
  }

  /* ---- 교우소식 글쓰기 · 고치기 (관리자) ---- */
  // 링크 목록: 이름과 주소를 적고, ✕로 뺍니다. (최대 5개)
  function fLinks(label, text) {
    var rows = String(text || '').split(/\s*\n\s*/).filter(Boolean).map(function (l) {
      var m = l.split('|'); return m.length > 1 ? { n: m[0].trim(), u: m.slice(1).join('|').trim() } : { n: '', u: l.trim() };
    });
    var w = el('div', 'mf'); w.appendChild(el('span', 'mf-l', label));
    var box = el('div'); w.appendChild(box);
    function draw() {
      box.textContent = '';
      rows.forEach(function (x, i) {
        var row = el('div', 'ws-row');
        [['n', '버튼에 쓸 이름 (예: 신청하기)', 40], ['u', '주소 (https://…)', 300]].forEach(function (f) {
          var inp = el('input'); inp.type = 'text'; inp.maxLength = f[2]; inp.value = x[f[0]] || ''; inp.placeholder = f[1]; inp.setAttribute('aria-label', f[1]);
          inp.addEventListener('input', function () { x[f[0]] = inp.value; });
          row.appendChild(inp);
        });
        var bs = el('span', 'ws-bs'); bs.appendChild(btn('✕ 빼기', 'adm-mini', function () { rows.splice(i, 1); draw(); })); row.appendChild(bs); box.appendChild(row);
      });
      if (rows.length < 5) box.appendChild(btn('＋ 링크 추가', 'btn sm ghost', function () { rows.push({ n: '', u: '' }); draw(); var l = box.querySelectorAll('.ws-row'); var f = l[l.length - 1]; if (f) f.querySelector('input').focus(); }));
    }
    draw();
    w.appendChild(el('small', 'mf-h', '글 아래에 버튼으로 나옵니다. 이름을 비우면 "링크 열기"로 나옵니다. 글 안에 https:// 주소를 그대로 써도 눌러서 열 수 있습니다.'));
    return {
      node: w, label: label,
      get: function () {
        return rows.filter(function (x) { return x.u.trim(); }).map(function (x) {
          var u = x.u.trim(); if (!/^https?:\/\//i.test(u) && /^[^\s\/:]+\.[^\s\/]+/.test(u)) u = 'https://' + u;
          return (x.n.trim().replace(/[|\n]/g, ' ') + ' | ' + u);
        }).join('\n');
      }
    };
  }
  function openNewsForm(p) {
    var isNew = !p; p = p || {};
    formModal(isNew ? '교우소식 글쓰기' : '교우소식 수정', [
      { k: '날짜', f: fDate('날짜', p['날짜'] || fmtDate(today()), { req: true }) },
      { k: '제목', f: fText('제목', p['제목'], { req: true, max: 100, ph: '예) 새가족 환영회 안내' }) },
      { k: '내용', f: fArea('글', p['내용'], { rows: 8, max: 5000, ph: '소식을 적어 주세요. 줄을 바꾸면 그대로 나뉘어 보입니다.' }) },
      { k: '이미지', f: fImages('사진 (선택)', nwImgs(p), 10, { upLabel: '📷 사진 올리기 (여러 장 가능)', unit: '', hint: '📐 가로로 넓은 사진도, 포스터도 괜찮습니다. 큰 사진은 자동으로 줄어서 올라가며, 구글 드라이브의 "한빛포털_이미지" 폴더에 저장됩니다. ◀ ▶ 로 순서를 바꿀 수 있습니다.' }) },
      { k: '링크', f: fLinks('링크 (선택)', p['링크']) }
    ], {
      submitLabel: isNew ? '올리기' : '저장', successMsg: isNew ? '소식을 올렸습니다.' : '저장했습니다.',
      onSave: function (v) {
        if (p.ID) v.ID = p.ID;
        return call({ action: 'newsSave', item: v }).then(function (j) {
          if (!j.posts) throw new Error('서버가 아직 옛 버전입니다. 새 Code.gs를 [배포 관리 → 새 버전]으로 배포해 주세요.');
          NW.posts = nwSort(j.posts); NW.err = '';
        });
      },
      onDelete: p.ID ? function () { return call({ action: 'newsDelete', id: p.ID }).then(function (j) { NW.posts = nwSort(j.posts || []); NW.view = ''; }); } : null,
      onDone: function () { if (!NW.root) openNews(); else paintNews(true); },
      after: function () { if (NW.root) paintNews(true); }
    });
  }
  if (location.hash === '#news') openNews(null, true);

  /* ================= 교회 소개 ================= */
  // 앱의 [누르면 열리는 것]을 '교회 소개'로 하면 열립니다. 위쪽에 카테고리(담임목사 · 섬기는 분 …)가 나오고,
  // 고른 카테고리는 밑줄로 표시되며 안에는 이미지(와 짧은 글)가 나옵니다. 내용은 시트 '설정' 탭의 '교회소개' 한 칸에 저장됩니다.
  var AB = { root: null, cur: 0, base: false, closing: false, key: null, adm: false };
  var AB_DEF = [{ n: '담임목사', t: '', imgs: [], imgsN: [] }, { n: '섬기는 분', t: '', imgs: [], imgsN: [] }];
  function abTabs() {
    var o = null; try { o = JSON.parse(S()['교회소개'] || 'null'); } catch (e) { o = null; }
    if (!o || !Array.isArray(o.tabs)) return AB_DEF.map(function (x) { return { n: x.n, t: '', imgs: [], imgsN: [] }; });
    function urls(a) { return (Array.isArray(a) ? a : []).filter(function (u) { return typeof u === 'string' && u.trim(); }).slice(0, 20); }
    var l = o.tabs.filter(function (x) { return x && typeof x.n === 'string' && x.n.trim(); }).slice(0, 12).map(function (x) {
      return { n: x.n.trim().slice(0, 30), t: typeof x.t === 'string' ? x.t.slice(0, 1000) : '', imgs: urls(x.imgs), imgsN: urls(x.imgsN) };
    });
    return l.length ? l : AB_DEF.map(function (x) { return { n: x.n, t: '', imgs: [], imgsN: [] }; });
  }
  function saveAbout(tabs) {
    var value = JSON.stringify({ tabs: tabs });
    return saveSettings({ '교회소개': value }).then(function (j) {
      if ((S()['교회소개'] || '') !== value) throw new Error('저장되지 않았습니다. Apps Script에 새 Code.gs를 붙여넣고 [배포 관리 → 새 버전]으로 다시 배포해 주세요.');
      return j;
    });
  }
  function openAbout(fromHash) {
    if (AB.root) return;
    if (gatedKind('about')) { memberWall('about'); return; }
    var r = el('div', 'bd ab'); r.setAttribute('role', 'dialog'); r.setAttribute('aria-modal', 'true'); r.setAttribute('aria-label', '교회 소개');
    var head = el('div', 'bd-head'), hin = el('div', 'bd-hin');
    var back = btn('‹ 홈으로', 'bd-back', requestCloseAbout);
    var ttl = el('h2', 'bd-title', '⛪ ' + appNameOf('about', '교회 소개')), act = el('span', 'bd-btns'); act.id = 'abAct'; ttl.id = 'abTitle';
    hin.appendChild(back); hin.appendChild(ttl); hin.appendChild(act); head.appendChild(hin);
    var body = el('div', 'bd-body'); body.id = 'abBody';
    r.appendChild(head); r.appendChild(body);
    document.body.appendChild(r); document.body.classList.add('bd-open');
    AB.root = r; AB.cur = 0; AB.base = false; AB.closing = false;
    try {
      if (fromHash) history.replaceState({ ab: 1 }, '', '#about');
      else { history.pushState({ ab: 1 }, '', '#about'); AB.base = true; }
    } catch (e) { }
    AB.key = function (e) { if (e.key === 'Escape' && !modalEl) requestCloseAbout(); };
    document.addEventListener('keydown', AB.key);
    paintAbout();
  }
  function closeAbout() {
    if (!AB.root) return;
    document.removeEventListener('keydown', AB.key);
    AB.root.remove(); AB.root = null; AB.closing = false; AB.base = false;
    document.body.classList.remove('bd-open');
    if (location.hash === '#about') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } }
  }
  function requestCloseAbout() {
    if (AB.base) { AB.closing = true; history.go(-1); setTimeout(function () { if (AB.root && AB.closing) closeAbout(); }, 400); }
    else closeAbout();
  }
  window.addEventListener('popstate', function () {
    if (!AB.root) { if (location.hash === '#about') openAbout(true); return; }
    var s = history.state;
    if (AB.closing || !s || !s.ab) closeAbout();
  });

  function paintAbout(keepY) {
    var r = AB.root; if (!r) return;
    AB.adm = ADMIN;
    var tabs = abTabs(); if (AB.cur >= tabs.length) AB.cur = Math.max(0, tabs.length - 1);
    var nm = appNameOf('about', '교회 소개'); $('abTitle').textContent = '⛪ ' + nm; r.setAttribute('aria-label', nm);
    var act = $('abAct'); act.textContent = '';
    if (ADMIN) {
      act.appendChild(btn('＋ 카테고리', 'btn sm ghost', function () { openAboutForm(-1); }));
      act.appendChild(btn('✏️ 이 카테고리 고치기', 'btn sm', function () { openAboutForm(AB.cur); }));
    }
    var body = $('abBody'), y = keepY ? body.scrollTop : 0; body.textContent = '';
    var bar = el('nav', 'ab-tabs'); bar.setAttribute('aria-label', '교회 소개 카테고리'); bar.setAttribute('role', 'tablist');
    tabs.forEach(function (t, i) {
      var b = el('button', 'ab-tab' + (i === AB.cur ? ' on' : ''), t.n); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(i === AB.cur));
      b.addEventListener('click', function () { AB.cur = i; paintAbout(); var bd = $('abBody'); if (bd) bd.scrollTop = 0; });
      bar.appendChild(b);
    });
    body.appendChild(bar);
    var cur = tabs[AB.cur], wrap = el('div', 'bd-wrap ab-body'); wrap.setAttribute('role', 'tabpanel');
    var dk = document.documentElement.getAttribute('data-theme') === 'dark';   // 야간 모드에서는 야간 이미지가 있으면 그것을 보여 줌
    var srcList = (dk && cur.imgsN.length) ? cur.imgsN : cur.imgs;
    var imgs = srcList.map(function (u) { return pthumb(u, 1600); }).filter(Boolean);
    if (cur.t) cur.t.split(/\r?\n/).forEach(function (l) { if (l.trim()) wrap.appendChild(el('p', 'ab-t', l.trim())); });
    imgs.forEach(function (src, i) {
      var fig = el('figure', 'ab-pic'), im = el('img'); im.alt = cur.n + ' ' + (i + 1); im.loading = i ? 'lazy' : 'eager'; im.src = src;
      im.addEventListener('click', function () { openViewer({ '이름': cur.n, '종류': 'image', '파일': srcList[i] }); });
      im.onerror = function () { fig.textContent = ''; fig.appendChild(boardMsg('이미지를 불러올 수 없습니다.')); };
      fig.appendChild(im); wrap.appendChild(fig);
    });
    if (!imgs.length && !cur.t) {
      wrap.appendChild(boardMsg(ADMIN ? '아직 내용이 없습니다. 위의 [✏️ 이 카테고리 고치기]에서 이미지를 올려 주세요.' : '준비 중입니다.', 'bd-empty'));
    }
    body.appendChild(wrap); body.scrollTop = y;
  }

  // 카테고리 추가(idx -1) · 고치기 · 순서 바꾸기 · 삭제
  function openAboutForm(idx) {
    var tabs = abTabs(), isNew = idx < 0, t = isNew ? { n: '', t: '', imgs: [], imgsN: [] } : tabs[idx];
    var name = fText('카테고리 이름', t.n, { req: true, max: 30, ph: '예) 담임목사, 섬기는 분, 교회 연혁' });
    var text = fArea('짧은 글 (선택)', t.t, { rows: 3, max: 1000, hint: '이미지 위에 나오는 설명입니다. 줄을 바꾸면 문단이 나뉩니다.' });
    var imgs = fImages('주간 모드 이미지', t.imgs, 20, { upLabel: '📷 주간 이미지 올리기 (여러 장 가능)', unit: '', hint: '📐 가로 1200px 안팎의 세로로 긴 이미지(프로필·소개 포스터)가 좋습니다. 여러 장을 올리면 위에서 아래로 차례대로 나옵니다. ◀ ▶ 로 순서를 바꿀 수 있습니다.' });
    var imgsN = fImages('야간 모드 이미지 (선택)', t.imgsN, 20, { upLabel: '🌙 야간 이미지 올리기 (여러 장 가능)', unit: '', hint: '어두운 화면에 맞게 따로 만든 이미지입니다. 비워 두면 야간에도 위의 주간 이미지를 그대로 보여 줍니다.' });
    var count = isNew ? tabs.length + 1 : tabs.length;
    var posOpts = []; for (var i = 1; i <= count; i++) posOpts.push([String(i), i + '번째' + (i === 1 ? ' (맨 앞)' : i === count ? ' (맨 뒤)' : '')]);
    var pos = fSelect('카테고리 순서', String(isNew ? count : idx + 1), posOpts);
    formModal(isNew ? '카테고리 추가' : '카테고리 고치기 · ' + t.n, [
      { k: 'n', f: name }, { k: 't', f: text }, { k: 'imgs', f: imgs }, { k: 'imgsN', f: imgsN }, { k: 'pos', f: pos }
    ], {
      submitLabel: isNew ? '추가' : '저장', successMsg: isNew ? '카테고리를 추가했습니다.' : '저장했습니다.',
      note: isNew ? '' : '카테고리를 지우려면 아래 [삭제]를 누르세요. 그 안의 이미지도 함께 목록에서 빠집니다.',
      onSave: function (v) {
        var item = { n: v.n, t: v.t, imgs: v.imgs ? v.imgs.split('\n').filter(Boolean) : [], imgsN: v.imgsN ? v.imgsN.split('\n').filter(Boolean) : [] };
        if (isNew) tabs.push(item); else tabs[idx] = item;
        var to = Math.min(tabs.length, Math.max(1, +v.pos || 1)) - 1, from = isNew ? tabs.length - 1 : idx;
        tabs.splice(to, 0, tabs.splice(from, 1)[0]);
        AB.cur = to;
        return saveAbout(tabs);
      },
      onDelete: !isNew ? function () {
        if (tabs.length < 2) return Promise.reject(new Error('카테고리는 한 개 이상 있어야 합니다. 이름과 내용을 바꿔서 쓰세요.'));
        tabs.splice(idx, 1); AB.cur = 0;
        return saveAbout(tabs);
      } : null,
      onDone: function () { if (!AB.root) openAbout(); else paintAbout(true); },
      after: function () { if (AB.root) paintAbout(true); }
    });
  }
  if (location.hash === '#about') openAbout(true);
  // 고정 영역도 스크롤하면 부드럽게 나타나게
  reveal($('bannerSec'), 'sec:banner', 0);
  reveal($('mottoSec'), 'sec:motto', 0);
  document.querySelectorAll('.sec-head').forEach(function (h, i) { reveal(h, 'sec:head' + i, 0); });
  reveal(document.querySelector('.foot'), 'sec:foot', 0);
  var cached = readCache();
  if (cached && (API || CFG.SHEET_ID)) { DATA = cached; render(); }

  if (!API && !CFG.SHEET_ID) {
    DATA = window.SAMPLE_DATA; render();
    setStatus('예시 화면입니다. config.js에 구글시트 연결 정보를 넣으면 실제 내용이 나옵니다.');
  } else {
    if (!DATA) showSkeleton();
    fetchLive().then(function (d) { DATA = d; writeCache(d); setStatus(''); render(); })
      .catch(function () {
        if (DATA) { setStatus('인터넷 연결이 불안정하여 이전에 저장된 내용을 보여드립니다.'); return; }
        DATA = window.SAMPLE_DATA; render();
        setStatus('구글시트를 불러오지 못했습니다. (config.js의 주소와 공유 설정을 확인해 주세요)');
      })
      .then(function () {
        if (!API) return;
        var saved = ''; try { saved = sessionStorage.getItem('adminPw') || ''; } catch (e) { }
        if (saved) login(saved).catch(function () { try { sessionStorage.removeItem('adminPw'); } catch (e) { } });
        else if (/[?&]admin\b/.test(location.search)) openLogin();
      });
  }
})();
