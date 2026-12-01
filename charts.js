// ============================================================
// TONTI ADMIN — PETITS GRAPHIQUES SVG (sans bibliothèque)
// Barres verticales (évolution par mois) et barres horizontales
// (répartition). Une seule série par graphique, couleur de la marque,
// survol avec infobulle, tableau des chiffres pour l'accessibilité.
// ============================================================

const ChartsTonti = (() => {
    const SVG_NS = 'http://www.w3.org/2000/svg';

    function el(name, attrs = {}, parent) {
        const node = document.createElementNS(SVG_NS, name);
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
        if (parent) parent.appendChild(node);
        return node;
    }

    function escHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    // Graduations « rondes » (1, 2, 2,5 ou 5 × 10^n), au plus `count` lignes.
    // Pour des nombres entiers (comptages), le pas ne descend pas sous 1.
    function niceTicks(max, count = 3, integer = false) {
        if (max <= 0) return { max: 1, step: 1 };
        const raw = max / count;
        const exp = Math.pow(10, Math.floor(Math.log10(raw)));
        let step = 10 * exp;
        for (const m of (integer ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10])) {
            if (m * exp >= raw) { step = m * exp; break; }
        }
        if (integer) step = Math.max(1, Math.round(step));
        return { max: Math.ceil(max / step) * step, step };
    }

    function niceMax(max) {
        return niceTicks(max).max;
    }

    // Barre arrondie (4px) côté données, posée à plat sur la ligne de base.
    function barPathVertical(x, y, w, h, r) {
        r = Math.min(r, w / 2, h);
        return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
    }

    function barPathHorizontal(x, y, w, h, r) {
        r = Math.min(r, h / 2, w);
        return `M${x},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x} Z`;
    }

    function tooltip(container) {
        let tip = container.querySelector('.chart-tooltip');
        if (!tip) {
            tip = document.createElement('div');
            tip.className = 'chart-tooltip';
            tip.setAttribute('role', 'status');
            container.appendChild(tip);
        }
        return {
            show(html, x, y) {
                tip.innerHTML = html;
                tip.style.opacity = '1';
                const cw = container.clientWidth;
                const tw = tip.offsetWidth;
                const left = Math.max(4, Math.min(cw - tw - 4, x - tw / 2));
                tip.style.left = `${left}px`;
                tip.style.top = `${Math.max(0, y - tip.offsetHeight - 10)}px`;
            },
            hide() { tip.style.opacity = '0'; }
        };
    }

    function emptyState(container, message) {
        container.innerHTML = `<div class="chart-empty"><i class="fa-regular fa-chart-bar"></i><span>${escHtml(message)}</span></div>`;
    }

    function dataTable(tableHost, data, format, headers) {
        if (!tableHost) return;
        tableHost.innerHTML = `
            <table class="chart-table">
                <thead><tr><th>${escHtml(headers[0])}</th><th>${escHtml(headers[1])}</th></tr></thead>
                <tbody>${data.map(d => `<tr><td>${escHtml(d.label)}</td><td>${escHtml(format(d.value))}</td></tr>`).join('')}</tbody>
            </table>`;
    }

    // Re-dessine le graphique quand sa largeur change.
    function responsive(container, draw) {
        if (container._chartObserver) container._chartObserver.disconnect();
        let lastWidth = 0;
        const run = () => {
            const w = container.clientWidth;
            if (w > 0 && w !== lastWidth) { lastWidth = w; draw(w); }
        };
        if (window.ResizeObserver) {
            container._chartObserver = new ResizeObserver(run);
            container._chartObserver.observe(container);
        }
        run();
    }

    /**
     * Barres verticales : évolution d'une seule mesure (ex. par mois).
     * opts = { data: [{label, value}], format, unit, emptyMessage, tableHost, headers }
     */
    function bars(container, opts) {
        const { data, format = v => String(v), emptyMessage = 'Aucune donnée pour le moment' } = opts;
        dataTable(opts.tableHost, data, format, opts.headers || ['Mois', 'Valeur']);
        if (!data.length || data.every(d => !d.value)) {
            emptyState(container, emptyMessage);
            return;
        }

        responsive(container, width => {
            container.querySelectorAll('svg').forEach(s => s.remove());
            container.querySelector('.chart-empty')?.remove();
            const height = 220;
            const m = { top: 24, right: 8, bottom: 28, left: 8 };
            const valeurs = data.map(d => d.value);
            const entiers = valeurs.every(v => Number.isInteger(v)) && Math.max(...valeurs) < 20;
            const { max, step } = niceTicks(Math.max(...valeurs), 3, entiers);
            const plotW = width - m.left - m.right;
            const plotH = height - m.top - m.bottom;
            const band = plotW / data.length;
            const barW = Math.min(44, band * 0.56);
            const y = v => m.top + plotH - (v / max) * plotH;

            const svg = el('svg', {
                viewBox: `0 0 ${width} ${height}`, width, height,
                role: 'img',
                'aria-label': opts.ariaLabel || data.map(d => `${d.label} : ${format(d.value)}`).join(', ')
            });

            // Grille discrète, valeurs en petit au-dessus à gauche.
            for (let v = step; v <= max + step / 1000; v += step) {
                const gy = y(v);
                el('line', { x1: m.left, x2: width - m.right, y1: gy, y2: gy, class: 'chart-grid' }, svg);
                const t = el('text', { x: m.left, y: gy - 4, class: 'chart-axis-label' }, svg);
                t.textContent = format(v, true);
            }
            el('line', { x1: m.left, x2: width - m.right, y1: m.top + plotH, y2: m.top + plotH, class: 'chart-baseline' }, svg);

            const tip = tooltip(container);
            const barsG = el('g', {}, svg);
            const lastWithValue = data.map(d => d.value > 0).lastIndexOf(true);

            data.forEach((d, i) => {
                const cx = m.left + band * i + band / 2;
                const by = y(d.value);
                const h = m.top + plotH - by;
                const bar = d.value > 0
                    ? el('path', { d: barPathVertical(cx - barW / 2, by, barW, h, 4), class: 'chart-bar' }, barsG)
                    : null;

                const lbl = el('text', { x: cx, y: height - 8, 'text-anchor': 'middle', class: 'chart-axis-label' }, svg);
                lbl.textContent = d.label;

                // Étiquette directe seulement sur la dernière valeur non nulle.
                if (i === lastWithValue) {
                    const v = el('text', { x: cx, y: by - 6, 'text-anchor': 'middle', class: 'chart-value-label' }, svg);
                    v.textContent = format(d.value);
                }

                // Zone de survol plus large que la barre.
                const hit = el('rect', {
                    x: m.left + band * i, y: m.top, width: band, height: plotH,
                    fill: 'transparent', tabindex: 0,
                    'aria-label': `${d.label} : ${format(d.value)}`
                }, svg);
                const enter = () => {
                    barsG.classList.add('is-hovering');
                    bar?.classList.add('is-active');
                    tip.show(`<span class="tt-label">${escHtml(d.label)}</span><strong>${escHtml(format(d.value))}</strong>`, cx, by);
                };
                const leave = () => {
                    barsG.classList.remove('is-hovering');
                    bar?.classList.remove('is-active');
                    tip.hide();
                };
                hit.addEventListener('mouseenter', enter);
                hit.addEventListener('focus', enter);
                hit.addEventListener('mouseleave', leave);
                hit.addEventListener('blur', leave);
            });

            container.prepend(svg);
        });
    }

    /**
     * Barres horizontales : répartition entre quelques catégories nommées.
     * opts = { data: [{label, value, note}], format, emptyMessage, tableHost, headers }
     */
    function hbars(container, opts) {
        const { data, format = v => String(v), emptyMessage = 'Aucune donnée pour le moment' } = opts;
        dataTable(opts.tableHost, data, format, opts.headers || ['Catégorie', 'Valeur']);
        if (!data.length || data.every(d => !d.value)) {
            emptyState(container, emptyMessage);
            return;
        }

        responsive(container, width => {
            container.querySelectorAll('svg').forEach(s => s.remove());
            container.querySelector('.chart-empty')?.remove();
            const rowH = 44;
            const labelW = 92;
            const valueW = 56;
            const height = data.length * rowH + 8;
            const max = Math.max(...data.map(d => d.value));
            const plotW = Math.max(40, width - labelW - valueW);
            const barH = 16;

            const svg = el('svg', {
                viewBox: `0 0 ${width} ${height}`, width, height, role: 'img',
                'aria-label': data.map(d => `${d.label} : ${format(d.value)}`).join(', ')
            });
            const tip = tooltip(container);
            // Pistes de fond d'abord, barres par-dessus.
            const tracksG = el('g', {}, svg);
            const barsG = el('g', {}, svg);

            data.forEach((d, i) => {
                const cy = i * rowH + rowH / 2 + 4;
                const name = el('text', { x: 0, y: cy + 4, class: 'chart-cat-label' }, svg);
                name.textContent = d.label;
                el('rect', { x: labelW, y: cy - barH / 2, width: plotW, height: barH, rx: 4, class: 'chart-track' }, tracksG);
                const w = max > 0 ? (d.value / max) * plotW : 0;
                const bar = w > 0
                    ? el('path', { d: barPathHorizontal(labelW, cy - barH / 2, w, barH, 4), class: 'chart-bar' }, barsG)
                    : null;
                const val = el('text', { x: width, y: cy + 4, 'text-anchor': 'end', class: 'chart-value-label' }, svg);
                val.textContent = format(d.value);

                const hit = el('rect', {
                    x: 0, y: i * rowH + 4, width, height: rowH, fill: 'transparent', tabindex: 0,
                    'aria-label': `${d.label} : ${format(d.value)}`
                }, svg);
                const enter = () => {
                    barsG.classList.add('is-hovering');
                    bar?.classList.add('is-active');
                    const note = d.note ? `<span class="tt-label">${escHtml(d.note)}</span>` : '';
                    tip.show(`<span class="tt-label">${escHtml(d.label)}</span><strong>${escHtml(format(d.value))}</strong>${note}`, labelW + Math.max(w, 24) / 2, cy - barH / 2);
                };
                const leave = () => {
                    barsG.classList.remove('is-hovering');
                    bar?.classList.remove('is-active');
                    tip.hide();
                };
                hit.addEventListener('mouseenter', enter);
                hit.addEventListener('focus', enter);
                hit.addEventListener('mouseleave', leave);
                hit.addEventListener('blur', leave);
            });

            container.prepend(svg);
        });
    }

    return { bars, hbars, niceMax };
})();
