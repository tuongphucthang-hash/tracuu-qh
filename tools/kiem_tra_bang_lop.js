/* Bài kiểm tra bảng lớp, chạy ngay trong trang thử (tools/trang_thu.py, mở với ?kt). Kết quả ở khối #ktkq cuối trang và ở tên trang. */
(async () => {
  const R = [], W = ms => new Promise(r => setTimeout(r, ms)), $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const ok = (n, c, more) => R.push((c ? 'ĐẠT   ' : 'HỎNG  ') + n + (c || more === undefined ? '' : ' — ' + JSON.stringify(more)));
  const til = async (f, ms = 15000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await W(40); } return true; };
  const cu = /[?&]cu(&|$)/.test(location.search);
  try {
    if (!await til(() => window.__QH && __QH.ready, 60000)) throw new Error('trang không mở xong');
    const Q = __QH, L = id => Q.layers.find(l => l.id === id), on = () => Q.layers.filter(l => l.visible).map(l => l.id), idle = () => til(() => !Q.pending() && !Q.layers.some(l => l.kind === 'stub' && l._p && l.want));
    const P = '#lpick ', row = (l, c) => $(P + `.cuc[data-l="${l}"]` + (c ? `[data-c="${c}"]` : '')), cell = id => $(P + `[data-k="${id}"]`), st = b => b.getAttribute('aria-checked') || b.getAttribute('aria-pressed');
    const click = async b => { b.click(); await W(30); await idle(); await W(60); }, n0 = Q.layers.length, cards = () => $$('#lon .lay').map(c => c.dataset.set ? 'S:' + c.dataset.set : c.dataset.id);
    await idle(); await W(200);
    const ks = $$(P + '[data-k]').map(b => b.dataset.k);
    ok('mỗi lớp có đúng một chỗ bật tắt', ks.length === n0 && new Set(ks).size === n0, [ks.length, n0]);
    ok('nhóm xếp từ cấp lớn xuống nhỏ', $$(P + '.gt').map(x => x.textContent).join('|') === 'Quy hoạch tổng thể|Quy hoạch phân khu|Quy hoạch chung xã|Hiện trạng sử dụng đất|Ranh giới, phân vùng|Dân số 9 cực', $$(P + '.gt').map(x => x.textContent));
    if (cu) {
      ok('trạng thái cũ: đúng các lớp đã bật, không lỗi', on().sort().join() === 'cuc9,moi,pk_c1,xa_ba_vi', on());
      ok('trạng thái cũ: giữ thứ tự đã kéo, bỏ qua lớp không còn', cards().join() === 'moi,S:qhc.xa,S:qhpk_xyk,cuc9', cards());
      ok('trạng thái cũ: giữ độ đậm', L('pk_c1').opacity === 0.6, L('pk_c1').opacity);
      await click($('#layOff'));
    } else {
      ok('mở lần đầu: chỉ QHTT mới nhất bật, thẻ Đang bật ghi 1', on().join() === 'moi' && $('#layn').textContent === '1' && st(cell('moi')) === 'true', [on(), $('#layn').textContent]);
      await click(cell('moi')); ok('tắt một lớp', !on().length && $('#layOff').hidden && !!$('#lon .none'), on());
    }
    const B = row('qhpk_xyk', 'b'), all = $(P + '.rw[data-l="qhpk_xyk"]');
    await click($('.cbx', B)); ok('bật cả cực Phía Bắc của QHPK: 13 phân khu, không kèm xã', on().length === 13 && on().every(i => i.startsWith('pk_') && L(i).cuc === 'b') && st($('.cbx', B)) === 'true' && st(all) === 'mixed', on());
    ok('đếm ở cực và ở nhóm', $('.cn small', B).textContent === '13/13' && $('.gf small', B.closest('.grp')).textContent === '13/39', [$('.cn small', B).textContent, $('.gf small', B.closest('.grp')).textContent]);
    ok('thẻ Đang bật: cả bộ một dòng, ghi tên cực', cards().join() === 'S:qhpk_xyk' && /13\/39: Cả Phía Bắc/.test($('#lon .nm small').textContent), $('#lon .nm small') && $('#lon .nm small').textContent);
    await click(cell('pk_e3')); ok('tắt riêng một phân khu: ô cực còn một phần', on().length === 12 && st($('.cbx', B)) === 'mixed', on().length);
    await click($('.cbx', B)); ok('bấm ô còn một phần: bật đủ cả cực', on().length === 13);
    await click($('.cbx', B)); ok('bấm lần nữa: tắt cả cực', !on().length, on());
    await click($('#toast .tact')); ok('Hoàn tác: bật lại đủ', on().length === 13, on().length);
    await click($(P + '.rw[data-l="qhc.xa"]')); ok('bật cả 36 xã', on().filter(i => i.startsWith('xa_')).length === 36 && st($(P + '.rw[data-l="qhc.xa"]')) === 'true', on().length);
    await click(cell('htxa_ba_vi')); ok('hiện trạng từng xã', on().includes('htxa_ba_vi') && $('.cn small', row('ht_tb')).textContent === '1/12');
    await click(cell('qhtt_gt')); ok('lớp kèm theo bật được khi QHTT đang tắt, tắt được ở thẻ Đang bật', on().includes('qhtt_gt') && cards().includes('qhtt_gt'), cards());
    await click($('#lon .lay[data-id="qhtt_gt"] [data-a=off]')); ok('tắt từng lớp ở thẻ Đang bật', !on().includes('qhtt_gt'));
    await click($('#layOff')); ok('Tắt hết', !on().length && $('#layn').textContent === '');
    /* tìm */
    const q = $('#layq'), find = async t => { q.value = t; q.dispatchEvent(new Event('input', { bubbles: true })); await W(20); return $$(P + '[data-k]').filter(b => { for (let x = b; x && x.id !== 'lpick'; x = x.parentElement) if (x.classList.contains('nomatch')) return false; return true; }).map(b => b.dataset.k).sort().join(); };
    let r = await find('phuc tho'); ok('tìm "phuc tho": QHC xã và hiện trạng, mở sẵn cực', r === 'htxa_phuc_tho,xa_phuc_tho' && row('qhc.xa', 'tb').classList.contains('qopen'), r);
    r = await find('xuân mai'); ok('tìm "xuân mai": cả xã và phân khu', r === 'pk_xmmr,xa_xuan_mai', r);
    r = await find('giao thong'); ok('tìm "giao thong": lớp kèm theo', r === 'qhtt_gt', r);
    r = await find('phía bắc'); ok('tìm "phía bắc": 13 phân khu và 3 xã', r.split(',').length === 16, r);
    r = await find('qhpk'); ok('tìm bằng chữ tắt "qhpk"', r.split(',').length === 39, r);
    r = await find('zzz'); ok('không có lớp khớp: có dòng báo', r === '' && !$('#layqn').hidden, r);
    r = await find(''); ok('xóa ô tìm: hiện lại đủ', r.split(',').length === n0 && !$(P + '.nomatch'), r.length);
    /* gập mở */
    const G = $(P + '.grp[data-g="Quy hoạch chung xã"]'); const f0 = G.classList.contains('fold'); await click($('.gf', G)); ok('mở nhóm, nhớ trên máy', G.classList.contains('fold') !== f0 && JSON.parse(localStorage.getItem('tcqh:gopen')).includes('Quy hoạch chung xã') === f0);
    await click($('.cn', row('qhc.xa', 't'))); ok('mở cực không bật lớp nào', row('qhc.xa', 't').classList.contains('open') && !on().length);
    /* thẻ Đang bật */
    for (const i of ['moi', 'pk_c1', 'xa_ha_bang', 'cuc9']) await click(cell(i));
    $('#ltabs [data-tab=on]').click(); ok('đổi thẻ', $('#panel').dataset.tab === 'on' && $('#ltabs [data-tab=on]').getAttribute('aria-selected') === 'true');
    const z = id => L(id).gl.options.zIndex, up = async (k, key) => { const g = $(`#lon .lay[${k}] .grip`); g.focus(); g.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); await W(80); };
    if (!cu) ok('thứ tự mặc định: ranh giới, QHPK, QHC xã, QHTT', cards().join() === 'cuc9,S:qhpk_xyk,S:qhc.xa,moi', cards());
    const c0 = cards(); await up('data-id="moi"', cu ? 'ArrowDown' : 'ArrowUp'); const c1 = cards(), at = c1.map(k => z({ 'S:qhpk_xyk': 'pk_c1', 'S:qhc.xa': 'xa_ha_bang' }[k] || k));
    ok('đổi thứ tự: dòng đổi chỗ và lớp trên vẽ đè lớp dưới', c0.join() !== c1.join() && at.every((v, i) => !i || v < at[i - 1]), [c0, c1, at]);
    await click($('#lon .lay[data-id=moi] .ib[data-a=tune]')); const C = $('#lon .lay[data-id=moi]'), s = $('input[data-a=op]', C);
    s.value = 0.4; s.dispatchEvent(new Event('input', { bubbles: true })); await W(80); ok('độ đậm: kéo thanh ở thẻ Đang bật', C.classList.contains('tune') && L('moi').opacity === 0.4 && s.isConnected && $('#opKnob').textContent === '40', [L('moi').opacity, s.isConnected, $('#opKnob').textContent]);
    await click($('[data-a=txt]', C)); ok('tắt chữ', L('moi').showText === false);
    await click($('[data-a=cad]', C)); ok('danh sách lớp CAD mở được', $$('.cadl .row', C).length === 5, $$('.cadl .row', C).length);
    await click(cell('pk_c3')); ok('bật thêm lớp khác: danh sách lớp CAD đang mở còn nguyên', $$('#lon .lay[data-id=moi] .cadl.on .row').length === 5);
    await click($('#lon .lay[data-set="qhpk_xyk"] .ib[data-a=tune]')); const S = $('#lon .lay[data-set="qhpk_xyk"]'), o = $('input[data-a=sop]', S);
    o.value = 0.5; o.dispatchEvent(new Event('input', { bubbles: true })); await W(50); await click($('[data-a=shm][data-m=fill]', S)); ok('độ đậm, hatch chung cho cả bộ', ['pk_c1', 'pk_c3'].every(i => L(i).opacity === 0.5 && L(i).hatchMode === 'fill'), ['pk_c1', 'pk_c3'].map(i => [L(i).opacity, L(i).hatchMode]));
    await click(cell('pk_c4')); ok('phân khu bật sau theo độ đậm, hatch của bộ', L('pk_c4').opacity === 0.5 && L('pk_c4').hatchMode === 'fill'); await click($('[data-a=strien]', $('#lon .lay[data-set="qhpk_xyk"]')));
    $('#ltabs [data-tab=pick]').click();
    /* so sánh */
    const b4 = on().sort().join(); await click($('#tCmp')); await click($('#cmpL')); const ci = $$('#cmpdd .ci').map(x => x.dataset.k); ok('so sánh: danh sách chọn theo cách chia mới', ci.includes('G:Quy hoạch tổng thể') && ci.includes('S:qhpk_xyk') && ci.includes('S:qhc.xa') && ci.indexOf('L:moi') < ci.indexOf('S:qhpk_xyk'), ci);
    const ql = $('#cmpq'); ql.value = 'phia bac'; ql.dispatchEvent(new Event('input', { bubbles: true })); await W(30); await click($('#cmpdd [data-k="C:qhc.xa/b"]')); ok('so sánh: chọn cả cực', on().filter(i => i.startsWith('xa_') && L(i).cuc === 'b').length === 3 && /Phía Bắc/.test($('#cmpL b').textContent), [on(), $('#cmpL b').textContent]);
    await click($('#cmpX')); ok('thôi so sánh: các lớp trước đó bật lại', b4.split(',').every(i => on().includes(i)), [b4, on()]);
    /* lọc loại đất, dân số, thêm lớp */
    await click($('#tFlt')); await W(300); ok('lọc loại đất: có danh sách', $$('#ftp .fr').length > 0, ($('#ftp') || {}).innerText); await click($('#tFlt'));
    await click($(P + '[data-a=dsall]')); await til(() => $('#dlg.on .ds-u')); ok('Dân số 9 cực', $$('#dlg .ds-u').length === 9); $('#dlg .ds-u[data-c=b]').click(); await W(200); ok('Dân số một cực', /cực Phía Bắc/.test($('#dlg h3').textContent)); $('#dlg .x').click(); await W(100);
    await click($('#btnPaste')); await til(() => $('#ptT')); $('#ptT').value = '1 2326000 588000\n2 2326000 589000\n3 2327000 589000\n4 2327000 588000'; $('#ptT').dispatchEvent(new Event('input', { bubbles: true })); $('#ptN').value = 'Ranh thử'; await W(250); $('#ptOk').click(); await til(() => Q.layers.length > n0); await W(200);
    const nu = Q.layers[n0]; ok('lớp tự thêm: nhóm riêng ở cuối, vẽ trên cùng', nu && $$(P + '.grp[data-g]').pop().dataset.g === 'Lớp đã thêm' && (cu || cards()[0] === nu.id), cards()); if (nu) { $(`#lon .lay[data-id="${nu.id}"] [data-a=tune]`).click(); $(`#lon .lay[data-id="${nu.id}"] [data-a=del]`).click(); await til(() => $('#dlg.on')); $('#dlg .pri').click(); await til(() => Q.layers.length === n0); await W(100); ok('xóa lớp tự thêm', !$(P + '.grp[data-g="Lớp đã thêm"]')); }
    /* đường dẫn mở sẵn lớp */
    location.hash = '#quay&l=qhc_tb,pk_c1&ui=1'; await W(400); await idle(); await W(200); ok('#quay với mã bộ và mã lớp', on().length === 13 && on().filter(i => i.startsWith('xa_')).length === 12 && on().includes('pk_c1'), on());
    location.hash = '#quay&l=htxa_*&ui=1'; await W(400); await idle(); await W(200); ok('#quay với tiền tố*', on().length === 12 && $('.cn small', row('ht_tb')).textContent === '12/12', on()); location.hash = ''; await W(200);
    { const t = document.createElement('div'); t.className = 'modal on'; t.innerHTML = '<div class="box"><label class="ck"><input type="checkbox"> Ghi nhớ trên máy này</label></div>'; document.body.appendChild(t); const h = t.querySelector('.ck').getBoundingClientRect(); ok('hộp nhập mật khẩu: dòng Ghi nhớ không bị bóp hẹp', !h.width || h.height < 40, [h.width, h.height]); t.remove(); }
    await click($('#layOff'));
    ok('trang không báo lỗi', !__LOI.length, __LOI.slice(0, 4));
  } catch (e) { R.push('HỎNG  bài kiểm tra dừng giữa chừng: ' + (e.stack || e) + ' ' + JSON.stringify(window.__LOI)); }
  const bad = R.filter(x => x.startsWith('HỎNG')).length, p = document.createElement('pre'); p.id = 'ktkq';
  p.textContent = R.join('\n') + `\nKẾT QUẢ: ${bad ? bad + ' MỤC HỎNG' : 'ỔN'} (${R.length} mục)`; p.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;max-width:70vw;max-height:80vh;overflow:auto;margin:0;padding:8px;background:#fff;font:11px/1.35 monospace;white-space:pre-wrap';
  document.body.appendChild(p); document.title = bad ? 'HỎNG ' + bad : 'ỔN';
})();
