/* Bài kiểm tra mở lại trang trên điện thoại khi đang bật 37 lớp (tools/trang_thu.py, mở với ?dt=<tình huống>). Dấu vết của lần mở trước được ghi sẵn vào máy.
   thuong: rời trang bình thường · vuot: vuốt tắt ứng dụng rồi mở lại sau 40 giây · cu: dấu của bản trang cũ (đóng trang trong Zalo… rồi mở lại)
   sap1: bị tắt vì thiếu bộ nhớ lần đầu · sap2: bị tắt lần 2 trong 10 phút · mo3: 3 lần mở liền không xong · tat: như sap1, tắt một cực khi lớp còn đang chờ */
(async () => {
  const R = [], W = ms => new Promise(r => setTimeout(r, ms)), k = new URLSearchParams(location.search).get('dt'), ok = (n, c, more) => R.push((c ? 'ĐẠT   ' : 'HỎNG  ') + n + (c || more === undefined ? '' : ' — ' + JSON.stringify(more)));
  const til = async (f, ms = 40000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await W(40); } return true; };
  const on = () => __QH.layers.filter(l => l.visible).length, tb = () => document.getElementById('toast').classList.contains('on') ? document.getElementById('toast').textContent : '', g = (s, x) => s.getItem('tcqh:' + x);
  let thay = ''; const iv = setInterval(() => { const t = tb(); if (/chưa bật|tắt giữa chừng/.test(t)) thay = t; }, 30);
  try {
    if (!await til(() => window.__QH && __QH.ready, 60000)) throw new Error('trang không mở xong');
    const n0 = on(), bao = k === 'sap2' || k === 'mo3', nhe = JSON.parse(g(localStorage, 'crash') || '[]').length;
    if (k === 'tat') {
      const b = document.querySelector('#lpick .cuc[data-l="qhc.xa"][data-c="tb"] .cbx'), truoc = b.getAttribute('aria-checked'); b.click();
      await til(() => on() >= 25); await W(1500);
      ok('cực đang chờ bật lại vẫn hiện là đang bật', truoc === 'true', truoc); ok('tắt khi đang chờ: 12 xã Tây Bắc không tự bật lên', on() === 25 && !__QH.layers.some(l => l.visible && l.cuc === 'tb' && l.set === 'qhc.xa'), on());
      ok('tắt khi đang chờ: ghi nhớ là tắt', JSON.parse(g(localStorage, 'lay:xa_ba_vi')).visible === false);
    } else if (bao) {
      await W(1500); ok('bị tắt thật nhiều lần: chỉ bật 6 lớp, có dòng báo', on() === 6 && /còn 31 lớp chưa bật/.test(tb()), [on(), tb()]);
      document.querySelector('#toast .tact').click(); ok('bấm Bật lại: đủ 37 lớp', await til(() => on() === 37), on());
    } else {
      ok('mở lại: đủ 37 lớp', await til(() => on() === 37), on()); await W(400); ok('không hiện thông báo', !thay, thay);
      ok(k === 'sap1' ? 'bật lại lần lượt' : k === 'vuot' ? 'bật lại lần lượt, không tính là bị tắt' : 'bật cùng lúc như thường', (k === 'sap1' || k === 'vuot') ? n0 < 37 && nhe === (k === 'sap1' ? 1 : 0) : n0 === 37, [n0, nhe]);
      ok('đang mở: có dấu đang mở, có nhịp', g(sessionStorage, 'open') === '1' && Date.now() - g(sessionStorage, 'beat') < 3000);
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'));
      ok('chuyển ứng dụng, khóa máy: xóa dấu', g(sessionStorage, 'open') === '0' && g(localStorage, 'boot') == null, [g(sessionStorage, 'open'), g(localStorage, 'boot')]);
    }
    ok('trang không báo lỗi', !window.__LOI.length, window.__LOI);
  } catch (e) { R.push('HỎNG  ' + (e.stack || e) + JSON.stringify(window.__LOI)); }
  clearInterval(iv);
  const bad = R.filter(r => r.startsWith('HỎNG')).length, pre = document.createElement('pre'); pre.id = 'ktkq'; pre.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#fff;color:#000;padding:8px;margin:0;font-size:12px;white-space:pre-wrap;max-width:60%';
  pre.textContent = `[${k}] ` + R.join('\n') + `\nKẾT QUẢ: ${bad ? 'HỎNG ' + bad : 'ỔN'} (${R.length} mục)`; document.body.appendChild(pre); document.title = bad ? 'HỎNG' : 'ỔN';
})();
