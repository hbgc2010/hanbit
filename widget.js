/* 교회 홈페이지에 "이번 주 기도제목"을 보여 주는 위젯.
 * 홈페이지 HTML에서 보여 주고 싶은 자리에 아래 두 줄을 넣으세요.
 *
 *   <div id="hanbit-prayer" data-count="4" data-api="https://script.google.com/macros/s/.../exec"></div>
 *   <script src="https://내아이디.github.io/저장소이름/widget.js" defer></script>
 *
 * data-api: 설정방법 2단계에서 복사한 Apps Script 웹 앱 주소
 * data-count: 보여 줄 기도제목 수(1~12, 기본 4)
 * data-thanks="off": 응답·감사 소식 숨기기
 * 위젯은 공개된 기도제목만 읽어 오며, 로그인 정보는 쓰지 않습니다. */
(function () {
  'use strict';
  var script = document.currentScript || (function () {
    var s = document.querySelectorAll('script[src*="widget.js"]');
    return s[s.length - 1];
  })();
  var host = document.getElementById('hanbit-prayer');
  if (!host) return;

  var n = Math.max(1, Math.min(12, parseInt(host.getAttribute('data-count'), 10) || 4));
  var showThanks = host.getAttribute('data-thanks') !== 'off';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  var css = '\
    :host{display:block;font-family:"Malgun Gothic","맑은 고딕","Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif;color:#222;line-height:1.6;word-break:keep-all}\
    *{box-sizing:border-box}\
    .box{background:#fff;border:1px solid #e8eaee;border-radius:14px;padding:22px}\
    h3{margin:0 0 4px;font-size:1.25rem;font-weight:700;letter-spacing:-.04em;color:#222}\
    .sub{margin:0 0 14px;color:#666;font-size:.9rem}\
    ul{list-style:none;margin:0;padding:0;display:grid;gap:10px}\
    li{padding:12px 14px;border-left:3px solid #0f4c82;background:#f6f7f9;border-radius:0 8px 8px 0}\
    li.off{border-left-color:#8cc2f0;background:#eef4fa}\
    .tag{display:inline-block;margin-right:6px;padding:0 9px;border-radius:6px;background:#0f4c82;color:#fff;font-size:.75rem;font-weight:700}\
    .tag.o{background:#0a3a64}\
    p{margin:4px 0 0}\
    small{color:#666}\
    .go{display:inline-block;margin-top:14px;padding:0 22px;line-height:42px;border-radius:8px;background:#0f4c82;color:#fff;font-weight:600;text-decoration:none}\
    .empty{color:#666}\
    h4{margin:18px 0 8px;font-size:1rem;color:#0f4c82}';

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  var api = (host.getAttribute('data-api') || '').trim();
  if (!api) { root.appendChild(el('p', '', '중보기도 서버 주소(data-api)를 넣어 주세요.')); return; }
  fetch(api + (api.indexOf('?') < 0 ? '?' : '&') + 'action=recent&n=' + n)
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var box = el('div', 'box');
      box.appendChild(el('h3', '', (d.church || '') + ' ' + (d.title || '세겹줄')));
      box.appendChild(el('p', 'sub', '지금 ' + d.total + '개의 기도제목이 함께 기도받고 있습니다.'));
      var ul = el('ul');
      d.items.forEach(function (it) {
        var li = el('li');
        li.appendChild(el('span', it.official ? 'tag o' : 'tag', it.official ? '교회 공동기도' + (it.week ? ' · ' + it.week : '') : it.cat));
        li.appendChild(el('p', '', it.text));
        li.appendChild(el('small', '', '— ' + it.name + (it.prayers ? ' · ' + it.prayers + '번 함께 기도' : '')));
        ul.appendChild(li);
      });
      if (!d.items.length) ul.appendChild(el('li', 'empty', '첫 기도제목을 나눠 주세요.'));
      box.appendChild(ul);
      if (showThanks && d.thanks && d.thanks.length) {
        box.appendChild(el('h4', '', '응답·감사 소식'));
        var t = el('ul');
        d.thanks.forEach(function (it) {
          var li = el('li', 'off');
          li.appendChild(el('p', '', it.answer || it.text));
          t.appendChild(li);
        });
        box.appendChild(t);
      }
      var a = el('a', 'go', '함께 기도하기 →');
      a.href = base;
      a.target = '_blank';
      a.rel = 'noopener';
      box.appendChild(a);
      var style = el('style', '', css);
      root.appendChild(style);
      root.appendChild(box);
    })
    .catch(function () { host.style.display = 'none'; });
})();
