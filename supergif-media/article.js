'use strict';

const byId = id => document.getElementById(id);
const { patch, rates, clips } = measurements;
const prefersStill = matchMedia('(prefers-reduced-motion: reduce)');
const mb = bytes => (bytes / 1e6).toFixed(2) + ' MB';
const width = 512;
const height = 288;
const frameCount = 100;

// These seven sunset files all use 50 ms delays and keep the previous canvas.
// Decode into a single buffer per player so a phone needn't hold 100 bitmaps.
const files = new Map();
async function readGif(name) {
    if (!files.has(name)) {
        const loading = fetch('supergif-media/' + name).then(async response => {
            if (!response.ok) throw new Error('Could not load ' + name);
            const data = new Uint8Array(await response.arrayBuffer());
            const reader = new GifReader(data);
            return { reader, size: data.length };
        });
        files.set(name, loading);
        loading.catch(() => files.delete(name));
    }
    return files.get(name);
}

function decoder({reader, size}) {
    const image = new ImageData(width, height);
    let current = -1;
    return function drawFrame(index, layer) {
        if (index < current) {
            image.data.fill(0);
            current = -1;
        }
        while (current < index) {
            reader.decodeAndBlitFrameRGBA(++current, image.data);
        }
        if (layer) {
            layer.data.fill(0);
            reader.decodeAndBlitFrameRGBA(index, layer.data);
        }
        const info = reader.frameInfo(index);
        const bytes = index === frameCount - 1 ? size : info.data_offset + info.data_length;
        return {image, bytes, payload: info.data_length};
    };
}

function player(container, paint, initial = 0) {
    const play = container.querySelector('.play');
    const timeline = container.querySelector('.timeline');
    const counter = container.querySelector('.counter');
    let index = initial;
    let playing = false;
    let visible = false;
    let lastTime = 0;
    let animation;

    function seek(next) {
        index = (next + frameCount) % frameCount;
        if (timeline) {
            timeline.value = index + 1;
            counter.textContent = (index + 1) + ' / 100';
        }
        paint(index);
    }

    function tick(time) {
        if (!lastTime) lastTime = time;
        const elapsed = Math.floor((time - lastTime) / 50);
        if (elapsed) {
            lastTime += elapsed * 50;
            seek(index + elapsed);
        }
        animation = requestAnimationFrame(tick);
    }

    function update() {
        cancelAnimationFrame(animation);
        lastTime = 0;
        play.textContent = playing ? 'Pause' : 'Play';
        if (visible && playing && !document.hidden) animation = requestAnimationFrame(tick);
    }

    function setPlaying(value) {
        playing = value;
        update();
    }

    const observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        update();
    });
    observer.observe(container);
    document.addEventListener('visibilitychange', update);
    prefersStill.addEventListener('change', () => {
        if (prefersStill.matches) setPlaying(false);
    });
    play.onclick = () => setPlaying(!playing);
    if (timeline) {
        timeline.oninput = () => {
            setPlaying(false);
            seek(timeline.valueAsNumber - 1);
        };
        for (const [selector, step] of [['.back', -1], ['.next', 1]]) {
            container.querySelector(selector).onclick = () => {
                setPlaying(false);
                seek(index + step);
            };
        }
    }
    seek(index);
    return {setPlaying, refresh: () => seek(index)};
}

function initSunset(leftFile, rightFile) {
    const left = decoder(leftFile);
    const right = decoder(rightFile);
    const split = byId('split');
    const context = split.getContext('2d');
    const wipe = byId('wipe');
    const divider = document.querySelector('.divider');
    const meters = document.querySelectorAll('#byte-bars i');
    const lens = byId('lens');
    const zoom = byId('zoom');
    const loupe = lens.getContext('2d');
    loupe.imageSmoothingEnabled = false;
    let x = .25;
    let y = .28;
    function magnify() {
        if (lens.hidden) return;
        const size = lens.offsetWidth;
        const scale = split.offsetWidth / width;
        const crop = size / scale / 4;
        const cx = Math.max(crop / 2, Math.min(width - crop / 2, x * width));
        const cy = Math.max(crop / 2, Math.min(height - crop / 2, y * height));
        lens.style.left = Math.max(0, Math.min(split.offsetWidth - size, x * split.offsetWidth - size / 2)) + 'px';
        lens.style.top = Math.max(0, Math.min(split.offsetHeight - size, y * split.offsetHeight - size / 2)) + 'px';
        loupe.drawImage(split, cx - crop / 2, cy - crop / 2, crop, crop, 0, 0, 160, 160);
    }
    byId('fallback').remove();
    for (const element of [split, byId('curtain'), byId('hero-tools'), byId('byte-bars')]) element.hidden = false;
    const playback = player(byId('sunset'), index => {
        const a = left(index);
        const b = right(index);
        const cut = Math.round(wipe.valueAsNumber * width / 100);
        context.putImageData(b.image, 0, 0);
        if (cut) context.putImageData(a.image, 0, 0, 0, 0, cut, height);
        meters[0].style.width = (100 * a.bytes / leftFile.size) + '%';
        meters[1].style.width = (100 * b.bytes / leftFile.size) + '%';
        byId('progress').textContent = 'Through this frame  ·  ' + mb(a.bytes) + ' vs. ' + mb(b.bytes);
        magnify();
    });
    function moveDivider() {
        divider.style.left = wipe.value + '%';
        wipe.setAttribute('aria-valuetext', wipe.value + '% gifski, ' + (100 - wipe.valueAsNumber) + '% Supergif');
        playback.refresh();
    }
    wipe.oninput = moveDivider;
    zoom.onclick = () => {
        lens.hidden = !lens.hidden;
        zoom.setAttribute('aria-pressed', !lens.hidden);
        magnify();
    };
    function inspect(event) {
        if (lens.hidden) return;
        const bounds = split.getBoundingClientRect();
        x = (event.clientX - bounds.left) / bounds.width;
        y = (event.clientY - bounds.top) / bounds.height;
        magnify();
    }
    wipe.addEventListener('pointermove', inspect);
    wipe.addEventListener('pointerdown', inspect);
    window.addEventListener('resize', magnify);
    moveDivider();
    playback.setPlaying(!prefersStill.matches);
}

function switchGroup(group, onChange) {
    const options = [...group.querySelectorAll('button')];
    for (const button of options) {
        button.onclick = () => {
            for (const option of options) option.setAttribute('aria-pressed', option === button);
            onChange(button.dataset);
        };
    }
    group.hidden = false;
}

function initLayers(file) {
    const container = byId('layers');
    const read = decoder(file);
    const fresh = new ImageData(width, height);
    const old = new ImageData(width, height);
    const remaining = new Uint32Array(old.data.buffer);
    const drawn = new Uint32Array(fresh.data.buffer);
    const previous = byId('old-plane').querySelector('canvas').getContext('2d');
    const current = byId('new-plane').querySelector('canvas').getContext('2d');
    let mode = 'fresh';
    container.hidden = false;
    const playback = player(container, index => {
        const {image, payload} = read(index, fresh);
        const pixels = new Uint32Array(image.data.buffer);
        let kept = 0;
        for (let i = 0; i < pixels.length; i++) {
            if (!drawn[i]) kept++;
            if (mode === 'apart') remaining[i] = drawn[i] ? 0 : pixels[i];
        }
        if (mode === 'apart') previous.putImageData(old, 0, 0);
        current.putImageData(mode === 'all' ? image : fresh, 0, 0);
        byId('reuse').textContent = (100 * kept / pixels.length).toFixed(1) + '% carried over';
        byId('payload').textContent = payload.toLocaleString('en-US') + ' bytes';
    }, 1);
    switchGroup(container.querySelector('.switch'), ({layer}) => {
        mode = layer;
        container.querySelector('.layers').classList.toggle('split', layer === 'apart');
        byId('old-plane').hidden = layer !== 'apart';
        byId('new-plane').querySelector('span').hidden = layer !== 'apart';
        current.canvas.setAttribute('aria-label', layer === 'all' ? 'Completed frame' : 'Newly drawn pixels');
        playback.refresh();
    });
}

function initRate(file) {
    const container = byId('rates');
    const setting = byId('rate');
    const result = byId('rate-result');
    const main = container.querySelector('canvas');
    const context = main.getContext('2d');
    const pin = byId('pin');
    const detail = byId('detail');
    const zoom = detail.getContext('2d');
    zoom.imageSmoothingEnabled = false;
    let read = decoder(file);
    let active = 2;
    let timer;
    container.hidden = false;
    const playback = player(container, index => {
        context.putImageData(read(index).image, 0, 0);
        if (!detail.hidden) zoom.drawImage(main, 344, 98, 48, 28, 0, 0, 192, 112);
    }, 1);
    function display() {
        const {rate, bytes, error} = rates[active];
        byId('setting').textContent = '--rate ' + rate;
        byId('rate-size').textContent = mb(bytes);
        setting.setAttribute('aria-valuetext', 'Rate ' + rate);
        const savings = (100 * (1 - bytes / rates[0].bytes)).toFixed(1);
        result.textContent = (active ? savings + '% smaller than rate 0.5' : 'Reference size') + ' · Frame error ' + error.toFixed(3);
        pin.hidden = rate < 4;
        if (pin.hidden) detail.hidden = true;
        pin.setAttribute('aria-pressed', !detail.hidden);
        playback.refresh();
    }
    pin.onclick = () => {
        detail.hidden = !detail.hidden;
        display();
    };
    setting.oninput = () => {
        clearTimeout(timer);
        const index = setting.valueAsNumber;
        const choice = rates[index];
        setting.setAttribute('aria-valuetext', 'Rate ' + choice.rate);
        result.textContent = 'Loading rate ' + choice.rate + '…';
        timer = setTimeout(async () => {
            try {
                const file = await readGif(choice.filename);
                if (setting.valueAsNumber !== index) return;
                active = index;
                read = decoder(file);
                display();
            } catch {
                if (setting.valueAsNumber !== index) return;
                setting.value = active;
                display();
                result.textContent = 'Couldn’t load that GIF. Move the slider to try again.';
            }
        }, 100);
    };
    display();
}

function initPatch() {
    const grid = byId('patch');
    const tokens = byId('tokens');
    const cells = [];
    let mode = 'base';
    let selected = patch.base.pixels.findIndex(([index], i) => index !== patch.smart.pixels[i][0]);

    function draw() {
        const {pixels, groups} = patch[mode];
        for (const [i, cell] of cells.entries()) {
            const index = pixels[i][0];
            cell.style.background = '#' + patch.palette[index];
            cell.setAttribute('aria-pressed', i === selected);
            cell.setAttribute('aria-label', 'Pixel ' + (i + 1) + ', palette ' + index);
            cell.tabIndex = i === selected ? 0 : -1;
        }
        tokens.replaceChildren();
        let offset = 0;
        for (const size of groups) {
            const active = selected >= offset && selected < offset + size;
            // Keep the strip aligned to 32 source pixels per line.
            let left = size;
            while (left) {
                const part = Math.min(left, 32 - offset % 32);
                const block = document.createElement('span');
                block.style.gridColumn = 'span ' + part;
                if (active) block.className = 'selected';
                if (part < left) block.style.borderRight = 'none';
                if (left < size) block.style.borderLeft = 'none';
                tokens.append(block);
                left -= part;
                offset += part;
            }
        }
        const bits = (groups.length + 2) * 9;
        byId('bit-count').textContent = groups.length + ' codes · ' + bits + ' bits incl. clear/end';
        byId('pixel-info').textContent = 'Pixel ' + (selected + 1) + ' · Source #' + patch.source[selected].toUpperCase();
        const body = byId('dictionary').tBodies[0];
        body.replaceChildren();
        for (const key of ['base', 'smart']) {
            const example = patch[key];
            const [index, error] = example.pixels[selected];
            let start = 0;
            const count = example.groups.find(size => {
                if (start + size > selected) return true;
                start += size;
                return false;
            });
            const phrase = example.pixels.slice(start, start + count).map(([color]) => color);
            const row = body.insertRow();
            row.classList.toggle('active', key === mode);
            row.insertCell().textContent = key === 'base' ? 'Closest' : 'Repeats';
            row.insertCell().textContent = '#' + index;
            row.insertCell().textContent = error.toFixed(2);
            row.insertCell().textContent = phrase.join(' ');
        }
    }
    for (let i = 0; i < patch.source.length; i++) {
        const cell = document.createElement('button');
        cell.onclick = () => {
            selected = i;
            draw();
        };
        cell.onkeydown = event => {
            const delta = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -16, ArrowDown: 16}[event.key];
            if (!delta) return;
            event.preventDefault();
            const next = cells[i + delta];
            if (next) {
                next.click();
                next.focus();
            }
        };
        grid.append(cell);
        cells.push(cell);
    }
    switchGroup(byId('lab').querySelector('.switch'), data => {
        mode = data.mode;
        draw();
    });
    byId('lab').hidden = false;
    draw();
}

function initBenchmarks() {
    const names = ['Supergif', 'gifski', 'FFmpeg', 'FFmpeg + gifsicle'];
    const colors = ['#14593a', '#b34718', '#3a5baf', '#894a91'];
    const stats = {pooled: [25.8, 30.7, 32.2], mean: [31.85, 19.12, 17.05]};
    const select = byId('clip');
    const plot = byId('plot');
    const bars = [...byId('bars').querySelectorAll('button')];
    let baseline = 0;
    let points = [];
    let focus = 0;
    for (const [key, clip] of Object.entries(clips)) select.add(new Option(clip.label, key));
    for (const [index, name] of names.entries()) {
        const item = document.createElement('span');
        item.style.setProperty('--ink', colors[index]);
        item.textContent = name;
        byId('legend').append(item);
    }

    function showPoint() {
        const {bytes, error, index} = points[focus];
        byId('reading').textContent = names[index] + ' · ' + mb(bytes) + ' · Error ' + error.toFixed(4);
    }

    function render() {
        const {series, overlap, label, deltas} = clips[select.value];
        const range = overlap[baseline];
        const w = plot.clientWidth;
        const h = plot.clientHeight;
        const scale = window.devicePixelRatio || 1;
        plot.width = Math.round(w * scale);
        plot.height = Math.round(h * scale);
        const ctx = plot.getContext('2d');
        ctx.scale(scale, scale);
        const left = 50, right = w - 20, top = 30, bottom = h - 46;
        const all = series.flat();
        const maximum = Math.max(...all.map(point => point[0])) * 1.03;
        const errors = all.map(point => point[1]);
        const low = Math.log(Math.min(...errors)) - .06;
        const high = Math.log(Math.max(...errors)) + .06;
        const xx = bytes => left + (right - left) * bytes / maximum;
        const yy = error => bottom - (bottom - top) * (Math.log(error) - low) / (high - low);
        if (range) {
            ctx.fillStyle = '#d6e8db';
            ctx.fillRect(left, yy(range[1]), right - left, yy(range[0]) - yy(range[1]));
        }
        ctx.font = '12px system-ui';
        ctx.fillStyle = '#475b50';
        ctx.fillText('Frame error · log scale', 0, 15);
        ctx.textAlign = 'center';
        ctx.fillText('File size (MB)', (left + right) / 2, h - 4);
        const count = w < 420 ? 3 : 5;
        for (let i = 0; i <= count; i++) {
            const bytes = maximum * i / count;
            ctx.fillText(i ? (bytes / 1e6).toFixed(maximum < 1e6 ? 2 : 1) : '0', xx(bytes), bottom + 18);
        }
        ctx.textAlign = 'right';
        for (let i = 0; i <= 5; i++) {
            const value = Math.exp(low + (high - low) * i / 5);
            const y = yy(value);
            ctx.fillText(Number(value.toPrecision(3)).toString(), left - 6, y + 4);
            ctx.fillStyle = '#c8d6cd';
            ctx.fillRect(left, y, right - left, 1);
            ctx.fillStyle = '#475b50';
        }
        points = [];
        for (const index of [1, 2, 3, 0]) {
            const active = index === 0 || index === baseline + 1;
            ctx.strokeStyle = ctx.fillStyle = colors[index];
            ctx.globalAlpha = active ? 1 : .52;
            ctx.lineWidth = active ? 2.25 : 1.25;
            ctx.setLineDash(active ? [] : [4, 3]);
            ctx.beginPath();
            for (const [bytes, error] of series[index]) {
                ctx.lineTo(xx(bytes), yy(error));
                points.push({x: xx(bytes), y: yy(error), bytes, error, index});
            }
            ctx.stroke();
            for (const [bytes, error] of series[index]) {
                ctx.beginPath();
                ctx.arc(xx(bytes), yy(error), active ? 3.4 : 2.4, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.globalAlpha = 1;
        focus = points.findIndex(p => p.index === 0);
        showPoint();
        const delta = deltas[baseline];
        const opponent = names[baseline + 1];
        const text = range
            ? 'Green band = shared error range with ' + opponent + '. Supergif used ' + Math.abs(delta).toFixed(2)
                + '% ' + (delta < 0 ? 'more' : 'fewer') + ' bytes over this range.'
            : 'No overlapping error range with ' + opponent + ' on this clip. It drops out of the per-clip average.';
        byId('band-note').textContent = text;
        plot.setAttribute('aria-label', label + '. ' + text + ' Use arrow keys to inspect measured points.');
    }

    plot.onpointermove = event => {
        const rect = plot.getBoundingClientRect();
        const distance = point => Math.hypot(event.clientX - rect.left - point.x, event.clientY - rect.top - point.y);
        focus = points.reduce((best, point, i) => distance(point) < distance(points[best]) ? i : best, 0);
        showPoint();
    };
    plot.tabIndex = 0;
    plot.onkeydown = event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        focus = (focus + (event.key === 'ArrowRight' ? 1 : -1) + points.length) % points.length;
        showPoint();
    };
    function compare(index) {
        baseline = index;
        bars.forEach((bar, i) => bar.setAttribute('aria-pressed', i === baseline));
        byId('breakdown').querySelector('summary').textContent = 'Savings by clip vs. ' + names[baseline + 1];
        byId('deltas').replaceChildren();
        for (const [key, clip] of Object.entries(clips)) {
            const delta = clip.deltas[baseline];
            const button = document.createElement('button');
            const amount = document.createElement('strong');
            amount.textContent = delta === null ? 'No overlap' : Math.abs(delta) + '% ' + (delta < 0 ? 'bigger' : 'smaller');
            if (delta < 0) amount.className = 'loss';
            button.append(clip.label, amount);
            button.onclick = () => {
                select.value = key;
                render();
            };
            byId('deltas').append(button);
        }
        render();
    }
    switchGroup(byId('bench').querySelector('.switch'), ({scope}) => {
        bars.forEach((bar, i) => {
            const size = stats[scope][i];
            bar.querySelector('i').style.width = size / 40 * 100 + '%';
            bar.querySelector('b').textContent = size + '%';
        });
        byId('scope-note').textContent = scope === 'pooled'
            ? 'Total bytes at each setting, compared over the quality range shared with each encoder. Bigger files count for more.'
            : 'Each qualifying clip gets equal weight. Overlap with Supergif was available for 11 clips with gifski, 9 with FFmpeg and 7 with gifsicle.';
    });
    bars.forEach((button, i) => {
        button.onclick = () => {
            compare(i);
            byId('breakdown').open = true;
        };
    });
    byId('curves').hidden = byId('breakdown').hidden = false;
    select.onchange = render;
    compare(0);
    new ResizeObserver(render).observe(plot);
}

initPatch();
initBenchmarks();
switchGroup(byId('experiment').querySelector('.switch'), ({image}) => {
    byId('frame').src = 'supergif-media/' + image + '.png';
    byId('frame').alt = {
        before: 'Second frame with compression-aware color choices off',
        after: 'Second frame with compression-aware color choices on',
        changes: '3,710 changed pixels in orange against unchanged green areas'
    }[image];
});

async function startPlayers() {
    const [left, right] = await Promise.all([readGif('gifski.gif'), readGif('supergif.gif')]);
    initSunset(left, right);
    initLayers(right);
    initRate(right);
}

startPlayers().catch(() => {
    byId('split-caption').prepend('The interactive viewer needs both GIFs. Open the individual files above or reload to retry. ');
});
