const q = new URLSearchParams(location.search);
document.querySelectorAll('[data-q]').forEach((el) => { const v = q.get(el.dataset.q); if (v !== null) el.textContent = v; });
document.querySelectorAll('[data-img]').forEach((el) => { const v = q.get(el.dataset.img); if (v) el.src = '/cache/' + v; });
const chips = document.getElementById('chips');
if (chips) (q.get('chips') || '').split('|').filter(Boolean).forEach((c) => { const d = document.createElement('span'); d.className = 'chip'; d.textContent = c; chips.appendChild(d); });
document.documentElement.dataset.ready = '1';
