/* Xzb - fazk · Liquid Glass web edition
 * Local media info + export. Photos via Canvas; video via WebCodecs + mp4box + mp4-muxer,
 * with a MediaRecorder fallback when WebCodecs is unavailable.
 */
(() => {
  'use strict';

  const QUALITIES = [144, 240, 360, 480, 720, 1080, 2048, 3840, 7680];
  const QUALITY_LABELS = ['144', '240', '360', '480', '720', '1080', '2k', '4k', '8k'];
  const FPS_LIST = [30, 60, 120];
  const FORMATS = ['jpg', 'png', 'webp'];
  const CONFIG_NAME = '@zanixd0xzbfazk';
  const LS_CONFIG = 'xzb-fazk-config';
  const MAX_WEBCODECS_BYTES = 260 * 1024 * 1024;

  const state = {
    file: null,
    kind: null,
    meta: null,
    quality: 1080,
    fps: 30,
    codec: 'avc',
    imageFormat: 'jpg',
    outputName: 'zanixd0xzbfazk',
    showAllQuality: false,
    exportedBlob: null,
    exportedName: null,
    busy: false
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    dropZone: $('dropZone'), fileInput: $('fileInput'), configInput: $('configInput'),
    btnChoose: $('btnChoose'), btnConfig: $('btnConfig'), btnClear: $('btnClear'),
    filePill: $('filePill'), fileKind: $('fileKind'), fileName: $('fileName'),
    infoQuality: $('infoQuality'), infoFps: $('infoFps'), infoPath: $('infoPath'),
    infoDate: $('infoDate'), infoCodec: $('infoCodec'),
    qualityChips: $('qualityChips'), fpsChips: $('fpsChips'),
    codecChips: $('codecChips'), formatChips: $('formatChips'),
    fpsGroup: $('fpsGroup'), formatGroup: $('formatGroup'),
    outputName: $('outputName'), outputExt: $('outputExt'),
    btnSaveConfig: $('btnSaveConfig'), btnExport: $('btnExport'), btnDownload: $('btnDownload'),
    progressWrap: $('progressWrap'), progressFill: $('progressFill'),
    progressLabel: $('progressLabel'), status: $('status'), toast: $('toast')
  };

  const isVideo = (f) => f.type.startsWith('video/') || /\.(mp4|mov|mkv|webm|m4v)$/i.test(f.name);

  /* ---------- UI helpers ---------- */
  function setStatus(text) { el.status.textContent = text; }
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.toast.classList.remove('show'), 3200);
  }
  function setProgress(pct, label) {
    el.progressWrap.hidden = pct == null;
    if (pct == null) return;
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    el.progressFill.style.width = p + '%';
    el.progressLabel.textContent = (label || p + '%');
  }
  function setInfo(node, text) {
    node.textContent = text;
    node.classList.toggle('empty', !text || text === '—');
  }
  function chips(container, items, current, onPick) {
    container.innerHTML = '';
    items.forEach((item) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (String(item.value) === String(current) ? ' active' : '');
      b.textContent = item.label;
      b.addEventListener('click', () => onPick(item.value));
      container.appendChild(b);
    });
  }
  function rebuildChips() {
    const offered = state.showAllQuality ? [720, 1080, 2048, 3840] : [state.quality];
    const items = offered.map((q) => ({ value: q, label: QUALITY_LABELS[QUALITIES.indexOf(q)] || String(q) }));
    if (!state.showAllQuality) items.push({ value: 'view', label: 'view all ›' });
    chips(el.qualityChips, items, state.quality, (v) => {
      if (v === 'view') state.showAllQuality = true;
      else { state.quality = +v; state.showAllQuality = false; persistConfig(); }
      rebuildChips();
    });
    chips(el.fpsChips, FPS_LIST.map((f) => ({ value: f, label: String(f) })),
      state.fps, (v) => { state.fps = +v; persistConfig(); rebuildChips(); });
    chips(el.codecChips, [
      { value: 'avc', label: 'H.264/AVC' },
      { value: 'hevc', label: 'H.265/HEVC' }
    ], state.codec, (v) => { state.codec = v; persistConfig(); rebuildChips(); });
    chips(el.formatChips, FORMATS.map((f) => ({ value: f, label: f.toUpperCase() })),
      state.imageFormat, (v) => { state.imageFormat = v; persistConfig(); rebuildChips(); });

    el.fpsGroup.hidden = state.kind !== 'video';
    el.formatGroup.hidden = state.kind !== 'photo';
    el.outputName.value = state.outputName;
    el.outputExt.textContent = state.kind === 'photo' ? '.' + state.imageFormat : '.mp4';
  }
  function sanitizeName(name) {
    return String(name || '').replace(/^@/, '').replace(/[^A-Za-z0-9._-]/g, '_')
      .replace(/^[._]+/, '').slice(0, 80) || 'zanixd0xzbfazk';
  }
  function formatDate(ms) {
    if (!ms || !isFinite(ms)) return '—';
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function qualityLabel(w, h) {
    if (!w || !h) return '—';
    const side = Math.min(w, h);
    const short = side >= 4320 ? 7680 : side >= 2160 ? 3840 : side >= 1440 ? 2048 : side;
    let best = 0;
    for (let i = 1; i < QUALITIES.length; i++) {
      if (Math.abs(QUALITIES[i] - short) < Math.abs(QUALITIES[best] - short)) best = i;
    }
    return `${QUALITY_LABELS[best]} (${w}x${h})`;
  }
  function nearest(values, target) {
    return values.reduce((a, b) => Math.abs(b - target) < Math.abs(a - target) ? b : a, values[0]);
  }
  function prettyCodec(raw) {
    const s = String(raw || '').toUpperCase();
    if (s.includes('HVC') || s.includes('HEVC') || s.includes('H265')) return 'H.265/HEVC';
    if (s.includes('AVC') || s.includes('H264')) return 'H.264/AVC';
    if (s.includes('VP09') || s.includes('VP9')) return 'VP9';
    if (s.includes('VP08') || s.includes('VP8')) return 'VP8';
    if (s.includes('AV01') || s.includes('AV1')) return 'AV1';
    return s || '—';
  }
  function targetDims(meta, quality) {
    const swap = meta.rotation === 90 || meta.rotation === 270;
    const dw = swap ? meta.height : meta.width;
    const dh = swap ? meta.width : meta.height;
    const short = { 2048: 1440, 3840: 2160, 7680: 4320 }[quality] || quality;
    const scale = quality >= 144 ? short / Math.min(dw, dh) : 1;
    const even = (n) => Math.max(2, Math.round(n / 2) * 2);
    return { width: even(dw * scale), height: even(dh * scale), swap };
  }

  /* ---------- Config file ---------- */
  function parseConfigText(text) {
    text.split(/\r?\n/).forEach((line) => {
      line = line.trim();
      if (!line || line.startsWith('#')) return;
      let sep = line.indexOf('=');
      if (sep < 0) sep = line.indexOf(':');
      if (sep < 0) sep = line.search(/\s/);
      const key = (sep < 0 ? line : line.slice(0, sep)).trim().toLowerCase();
      const val = (sep < 0 ? '' : line.slice(sep + 1)).trim();
      if (['config name file', 'config', 'name', 'output', 'filename', 'file'].includes(key)) {
        let clean = val.replace(/^@/, '').trim();
        const dot = clean.lastIndexOf('.');
        if (dot > 0 && /\.(mp4|mov|mkv|jpg|jpeg|png|webp)$/i.test(clean)) {
          const ext = clean.slice(dot + 1).toLowerCase() === 'jpeg' ? 'jpg' : clean.slice(dot + 1).toLowerCase();
          if (!['mp4', 'mov', 'mkv'].includes(ext)) state.imageFormat = ext;
          clean = clean.slice(0, dot);
        }
        if (clean) state.outputName = sanitizeName(clean);
      } else if (key === 'quality' || key === 'resolution') {
        const q = parseQuality(val);
        if (q > 0) state.quality = q;
      } else if (['frame rate', 'frame_rate', 'fps'].includes(key)) {
        const f = parseFloat(val);
        if (f >= 1 && f <= 240) state.fps = Math.round(f);
      } else if (key === 'codec') {
        state.codec = /265|hevc/i.test(val) ? 'hevc' : 'avc';
      } else if (['format', 'image format'].includes(key)) {
        const fmt = val.replace(/^\./, '').toLowerCase() === 'jpeg' ? 'jpg' : val.replace(/^\./, '').toLowerCase();
        if (FORMATS.includes(fmt)) state.imageFormat = fmt;
      }
    });
  }
  function parseQuality(v) {
    const raw = String(v || '').trim().toLowerCase().replace(/p$/, '');
    if (raw === '2k' || raw === '1440') return 2048;
    if (raw === '4k' || raw === '2160') return 3840;
    if (raw === '8k' || raw === '4320') return 7680;
    const n = parseFloat(raw);
    return n >= 144 && n <= 7680 ? Math.round(n) : -1;
  }
  function persistConfig() {
    try {
      localStorage.setItem(LS_CONFIG, [
        `config name file= @${state.outputName}.mp4`,
        `quality= ${state.quality}`,
        `frame rate= ${state.fps}`,
        `codec= ${state.codec === 'hevc' ? 'H.265/HEVC' : 'H.264/AVC'}`,
        `image format= ${state.imageFormat}`
      ].join('\n'));
    } catch (_) {}
  }
  function restoreConfig() {
    try {
      const saved = localStorage.getItem(LS_CONFIG);
      if (saved) parseConfigText(saved);
    } catch (_) {}
    rebuildChips();
  }

  /* ---------- EXIF (JPEG orientation + DateTimeOriginal) ---------- */
  async function readExif(file) {
    const out = { orientation: 0, date: '' };
    try {
      const buf = await file.slice(0, 131072).arrayBuffer();
      const u8 = new Uint8Array(buf);
      const dv = new DataView(buf);
      if (u8.length < 12 || u8[0] !== 0xff || u8[1] !== 0xd8) return out;
      let off = 2;
      while (off + 4 < u8.length) {
        if (u8[off] !== 0xff) { off++; continue; }
        const marker = u8[off + 1];
        if (marker === 0xda || marker === 0xd9) break;
        const size = dv.getUint16(off + 2, false);
        if (marker === 0xe1 && off + 10 < u8.length &&
            String.fromCharCode(...u8.slice(off + 4, off + 10)) === 'Exif\0\0') {
          const tiff = off + 10;
          const le = dv.getUint16(tiff, false) === 0x4949;
          const ifd0 = tiff + dv.getUint32(tiff + 4, le);
          const count = dv.getUint16(ifd0, le);
          let exifIfd = 0;
          for (let i = 0; i < count; i++) {
            const e = ifd0 + 2 + i * 12;
            if (e + 12 > u8.length) break;
            const tag = dv.getUint16(e, le);
            if (tag === 0x0112) out.orientation = dv.getUint16(e + 8, le) || 0;
            if (tag === 0x8769) exifIfd = tiff + dv.getUint32(e + 8, le);
          }
          if (exifIfd && exifIfd + 2 < u8.length) {
            const n = dv.getUint16(exifIfd, le);
            for (let i = 0; i < n; i++) {
              const e = exifIfd + 2 + i * 12;
              if (e + 12 > u8.length) break;
              if (dv.getUint16(e, le) === 0x9003) {
                const sizeTag = dv.getUint32(e + 4, le);
                const strOff = sizeTag <= 4 ? e + 8 : tiff + dv.getUint32(e + 8, le);
                if (strOff + 19 <= u8.length) {
                  const s = String.fromCharCode(...u8.slice(strOff, strOff + 19));
                  const m = s.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
                  if (m) out.date = `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
                }
              }
            }
          }
          break;
        }
        if (size < 2) break;
        off += 2 + size;
      }
    } catch (_) {}
    return out;
  }

  /* ---------- MP4 probing via mp4box ---------- */
  function makeMp4Box(arrayBuffer, fileStart) {
    const box = MP4Box.createFile();
    const buf = arrayBuffer;
    buf.fileStart = fileStart || 0;
    box.appendBuffer(buf);
    box.flush();
    return box;
  }
  async function probeMp4(file) {
    if (typeof MP4Box === 'undefined') return null;
    try {
      const headLen = Math.min(file.size, 8 * 1024 * 1024);
      const head = await file.slice(0, headLen).arrayBuffer();
      const box = makeMp4Box(head, 0);
      if (file.size > headLen) {
        const tailLen = Math.min(file.size - headLen, 8 * 1024 * 1024);
        const tail = await file.slice(file.size - tailLen, file.size).arrayBuffer();
        tail.fileStart = file.size - tailLen;
        box.appendBuffer(tail);
        box.flush();
      }
      const vt = box.info && box.info.videoTracks && box.info.videoTracks[0];
      if (!vt) return null;
      let fps = vt.fps || 0;
      const stts = vt.trak && vt.trak.mdia && vt.trak.mdia.minf && vt.trak.mdia.minf.stbl &&
        vt.trak.mdia.minf.stbl.stts;
      if (!fps && stts && stts.entries && stts.entries.length) {
        let samples = 0, dur = 0;
        stts.entries.forEach((e) => { samples += e.sample_count; dur += e.sample_delta * e.sample_count; });
        if (dur > 0) fps = samples * (vt.trak.mdia.mdhd.timescale || 1000) / dur;
      }
      let rotation = 0;
      const matrix = vt.trak && vt.trak.tkhd && vt.trak.tkhd.matrix;
      if (matrix && matrix.length >= 4) rotation = Math.round(Math.atan2(matrix[1], matrix[0]) * 180 / Math.PI);
      if (rotation < 0) rotation += 360;
      return {
        codec: vt.codec || '',
        fps: fps,
        timescale: (vt.trak && vt.trak.mdia && vt.trak.mdia.mdhd && vt.trak.mdia.mdhd.timescale) || 1000,
        rotation: [90, 180, 270].includes(rotation) ? rotation : 0,
        trackId: vt.id,
        hasAudio: !!(box.info.audioTracks && box.info.audioTracks.length)
      };
    } catch (_) {
      return null;
    }
  }

  async function probePhoto(file) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (_) {
      bitmap = await createImageBitmap(file);
    }
    const exif = await readExif(file);
    const w = bitmap.width, h = bitmap.height;
    if (bitmap.close) bitmap.close();
    const swap = [90, 270].includes(exif.orientation);
    const dw = swap ? h : w, dh = swap ? w : h;
    const ext = (file.type && file.type.split('/')[1]) || (file.name.split('.').pop() || 'IMAGE');
    return {
      kind: 'photo',
      width: w, height: h, rotation: exif.orientation,
      quality: qualityLabel(dw, dh),
      fps: '',
      codec: ext.toUpperCase(),
      date: exif.date || formatDate(file.lastModified),
      path: file.webkitRelativePath || file.name
    };
  }

  async function probeVideo(file) {
    const url = URL.createObjectURL(file);
    let vw = 0, vh = 0;
    try {
      await new Promise((resolve, reject) => {
        const v = document.createElement('video');
        v.preload = 'metadata';
        v.muted = true;
        v.onloadedmetadata = () => { vw = v.videoWidth; vh = v.videoHeight; resolve(); };
        v.onerror = () => reject(new Error('Cannot read video metadata'));
        v.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
    const mp4 = await probeMp4(file);
    let codec = prettyCodec(mp4 ? mp4.codec : '');
    if (codec === '—') {
      const ct = file.type && file.type.split('codecs=')[1];
      codec = ct ? prettyCodec(ct.replace(/["']/g, '')) : (file.name.split('.').pop() || 'VIDEO').toUpperCase();
    }
    const fps = mp4 && mp4.fps > 0
      ? (Math.abs(mp4.fps - Math.round(mp4.fps)) < 0.05 ? Math.round(mp4.fps) + ' fps' : mp4.fps.toFixed(2) + ' fps')
      : '';
    const rot = mp4 ? mp4.rotation : 0;
    const swap = [90, 270].includes(rot);
    return {
      kind: 'video',
      width: vw, height: vh, rotation: rot,
      quality: qualityLabel(swap ? vh : vw, swap ? vw : vh),
      fps: fps,
      codec: codec,
      date: formatDate(file.lastModified),
      path: file.webkitRelativePath || file.name,
      mp4: mp4
    };
  }

  async function selectFile(file) {
    if (!file) return;
    state.file = file;
    state.exportedBlob = null;
    state.exportedName = null;
    el.btnDownload.disabled = true;
    setProgress(null);
    setStatus('Reading file info...');
    el.filePill.hidden = false;
    el.fileKind.textContent = isVideo(file) ? 'VIDEO' : 'PHOTO';
    el.fileName.textContent = file.name;
    try {
      const meta = isVideo(file) ? await probeVideo(file) : await probePhoto(file);
      state.kind = meta.kind;
      state.meta = meta;
      if (meta.kind === 'video') {
        state.quality = 1080;
        state.showAllQuality = false;
        state.fps = meta.mp4 && meta.mp4.fps > 0 ? nearest(FPS_LIST, Math.round(meta.mp4.fps)) : 30;
        if (/hvc|hevc/i.test(meta.mp4 ? meta.mp4.codec : '')) state.codec = 'hevc';
      } else {
        state.quality = 1080;
      }
      setInfo(el.infoQuality, meta.quality);
      setInfo(el.infoFps, meta.kind === 'video' ? (meta.fps || '—') : '— (photo)');
      setInfo(el.infoPath, meta.path);
      setInfo(el.infoDate, meta.date);
      setInfo(el.infoCodec, meta.codec);
      rebuildChips();
      setStatus('Loaded: ' + file.name + ' (' + meta.kind + ')');
    } catch (err) {
      state.file = null;
      state.kind = null;
      state.meta = null;
      el.filePill.hidden = true;
      setStatus('Could not read file: ' + err.message);
      toast('Unsupported or unreadable file');
    }
  }

  /* ---------- Photo export ---------- */
  async function exportPhoto(file, onProgress) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (_) {
      bitmap = await createImageBitmap(file);
    }
    const rot = state.meta && state.meta.rotation ? state.meta.rotation : 0;
    let w = bitmap.width, h = bitmap.height;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    let ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    if (bitmap.close) bitmap.close();
    if (rot) {
      const rotated = document.createElement('canvas');
      rotated.width = [90, 270].includes(rot) ? h : w;
      rotated.height = [90, 270].includes(rot) ? w : h;
      const rctx = rotated.getContext('2d');
      rctx.translate(rotated.width / 2, rotated.height / 2);
      rctx.rotate(rot * Math.PI / 180);
      rctx.drawImage(canvas, -w / 2, -h / 2);
      canvas.width = rotated.width; canvas.height = rotated.height;
      ctx = canvas.getContext('2d');
      ctx.drawImage(rotated, 0, 0);
      w = canvas.width; h = canvas.height;
    }
    onProgress(35, 'Resizing...');
    const short = { 2048: 1440, 3840: 2160, 7680: 4320 }[state.quality] || state.quality;
    if (short >= 144 && Math.min(w, h) !== short) {
      const scale = short / Math.min(w, h);
      const nw = Math.max(1, Math.round(w * scale));
      const nh = Math.max(1, Math.round(h * scale));
      const scaled = document.createElement('canvas');
      scaled.width = nw; scaled.height = nh;
      scaled.getContext('2d').drawImage(canvas, 0, 0, nw, nh);
      canvas.width = nw; canvas.height = nh;
      ctx = canvas.getContext('2d');
      ctx.drawImage(scaled, 0, 0);
    }
    onProgress(70, 'Encoding ' + state.imageFormat.toUpperCase() + '...');
    const mime = state.imageFormat === 'png' ? 'image/png'
      : state.imageFormat === 'webp' ? 'image/webp' : 'image/jpeg';
    const blob = await new Promise((resolve, reject) =>
      canvas.toBlob((b) => b ? resolve(b) : reject(new Error('Image encoding failed')), mime, 0.92));
    return { blob, ext: state.imageFormat, note: `${canvas.width}x${canvas.height} · ${mime}` };
  }

  /* ---------- Video export: WebCodecs + mp4-muxer ---------- */
  function boxPayload(box) {
    const stream = new DataStream(1 << 20, 0, DataStream.BIG_ENDIAN);
    box.write(stream);
    const len = stream.getPosition();
    if (len <= 8) return null;
    return new Uint8Array(stream.buffer, 8, len - 8).slice();
  }
  function trackDescription(track) {
    try {
      const entry = track.trak.mdia.minf.stbl.stsd.entries[0];
      if (entry.avcC) return boxPayload(entry.avcC);
      if (entry.hvcC) return boxPayload(entry.hvcC);
      if (entry.esds && entry.esds.esd) {
        const dcd = entry.esds.esd.findDescriptor(4);
        const dsi = dcd && dcd.findDescriptor(5);
        if (dsi && dsi.data) return new Uint8Array(dsi.data);
      }
    } catch (_) {}
    return null;
  }
  function collectSamples(box, trackId) {
    return new Promise((resolve) => {
      const samples = [];
      box.setExtractionOptions(trackId, null, { nbSamples: 2000 });
      box.onSamples = (id, user, list) => { list.forEach((s) => samples.push(s)); };
      box.start();
      setTimeout(() => { box.stop(); resolve(samples); }, 0);
    });
  }
  function pickAvcCodec(w, h, fps) {
    const px = w * h * fps;
    const level = px > 8847360 ? '34' : px > 3676416 ? '31' : px > 2073600 ? '28' :
      px > 921600 ? '22' : px > 372960 ? '15' : '13';
    return 'avc1.6400' + level;
  }
  function pickHevcCodec() { return 'hvc1.1.6.L120.90'; }
  function bitrateFor(w, h, fps, hevc) {
    return Math.max(300000, Math.min(25000000, Math.round(w * h * fps * (hevc ? 0.09 : 0.14))));
  }
  const tick = () => new Promise((r) => setTimeout(r, 0));

  async function exportVideoWebCodecs(file, dims, onProgress) {
    if (!('VideoDecoder' in window) || !('VideoEncoder' in window) || !('VideoFrame' in window) ||
        !('EncodedVideoChunk' in window) || typeof MP4Box === 'undefined' || typeof Mp4Muxer === 'undefined') {
      throw new Error('WebCodecs unavailable');
    }
    onProgress(4, 'Reading container...');
    const buf = await file.arrayBuffer();
    const mp4 = makeMp4Box(buf, 0);
    const vt = mp4.info && mp4.info.videoTracks && mp4.info.videoTracks[0];
    if (!vt) throw new Error('No video track found');

    let wantHevc = state.codec === 'hevc';
    let encCodec = wantHevc ? pickHevcCodec() : pickAvcCodec(dims.width, dims.height, state.fps);
    let encConfig = {
      codec: encCodec,
      width: dims.width,
      height: dims.height,
      bitrate: bitrateFor(dims.width, dims.height, state.fps, wantHevc),
      framerate: state.fps,
      ...(wantHevc ? { hevc: { format: 'hev' } } : { avc: { format: 'avc' } })
    };
    let encSupport = await VideoEncoder.isConfigSupported(encConfig).catch(() => ({ supported: false }));
    let note = '';
    if (!encSupport.supported && wantHevc) {
      wantHevc = false;
      encCodec = pickAvcCodec(dims.width, dims.height, state.fps);
      encConfig = {
        codec: encCodec, width: dims.width, height: dims.height,
        bitrate: bitrateFor(dims.width, dims.height, state.fps, false),
        framerate: state.fps, avc: { format: 'avc' }
      };
      encSupport = await VideoEncoder.isConfigSupported(encConfig).catch(() => ({ supported: false }));
      note = 'HEVC unavailable in this browser; used H.264/AVC';
    }
    if (!encSupport.supported) throw new Error('No supported hardware video encoder');

    const srcCodec = vt.codec;
    const srcDesc = trackDescription(vt);
    let decConfig = {
      codec: srcCodec,
      codedWidth: vt.video.width,
      codedHeight: vt.video.height,
      ...(srcDesc && /avc|hvc|hev/i.test(srcCodec) ? { description: srcDesc } : {})
    };
    const decSupport = await VideoDecoder.isConfigSupported(decConfig).catch(() => ({ supported: false }));
    if (!decSupport.supported) throw new Error('Source codec cannot be decoded by WebCodecs (' + srcCodec + ')');

    const at = mp4.info.audioTracks && mp4.info.audioTracks[0];
    const useAudio = at && /^mp4a/i.test(at.codec || '');
    let audioDesc = useAudio ? trackDescription(at) : null;

    const muxer = new Mp4Muxer.Muxer({
      target: new Mp4Muxer.ArrayBufferTarget(),
      video: {
        codec: wantHevc ? 'hev' : 'avc',
        width: dims.width, height: dims.height,
        frameRate: state.fps
      },
      ...(useAudio && audioDesc ? {
        audio: {
          codec: 'aac',
          numberOfChannels: at.audio.channel_count || 2,
          sampleRate: at.audio.sample_rate || 48000,
          description: audioDesc
        }
      } : {}),
      fastStart: 'in-memory'
    });
    if (useAudio && !audioDesc) note = note || 'Audio omitted (no AAC config)';

    const canvas = document.createElement('canvas');
    canvas.width = dims.width; canvas.height = dims.height;
    const ctx = canvas.getContext('2d');
    const slotUs = 1e6 / state.fps;
    let nextEmitUs = null;
    let fatal = null;
    let encoded = 0;

    const encoder = new VideoEncoder({
      output(chunk, meta) {
        muxer.addVideoChunk(chunk, meta);
        encoded++;
      },
      error(e) { fatal = e; }
    });
    encoder.configure(encConfig);

    const decoder = new VideoDecoder({
      output(frame) {
        if (nextEmitUs === null) nextEmitUs = frame.timestamp || 0;
        if (frame.timestamp + slotUs * 0.5 >= nextEmitUs) {
          ctx.drawImage(frame, 0, 0, dims.width, dims.height);
          const vf = new VideoFrame(canvas, {
            timestamp: Math.max(0, Math.round(nextEmitUs)),
            duration: Math.round(slotUs)
          });
          try {
            encoder.encode(vf, { keyFrame: encoded % (state.fps * 2) === 0 });
          } finally {
            vf.close();
          }
          nextEmitUs += slotUs;
        }
        frame.close();
      },
      error(e) { fatal = e; }
    });
    decoder.configure(decConfig);

    const samples = await collectSamples(mp4, vt.id);
    if (!samples.length) throw new Error('No video samples found');
    const timescale = vt.trak.mdia.mdhd.timescale || 1000;
    let audioSamples = [];
    if (useAudio && audioDesc) audioSamples = await collectSamples(mp4, at.id);

    let ai = 0;
    for (let i = 0; i < samples.length; i++) {
      if (fatal) throw fatal;
      while (decoder.decodeQueueSize > 12 || encoder.encodeQueueSize > 12) {
        if (fatal) throw fatal;
        await tick();
      }
      const s = samples[i];
      decoder.decode(new EncodedVideoChunk({
        type: s.is_sync ? 'key' : 'delta',
        timestamp: Math.round(s.cts * 1e6 / timescale),
        duration: Math.round(s.duration * 1e6 / timescale),
        data: s.data
      }));
      while (ai < audioSamples.length && audioSamples[ai].cts <= s.cts) {
        const a = audioSamples[ai++];
        muxer.addAudioChunk(new EncodedAudioChunk({
          type: 'delta',
          timestamp: Math.round(a.cts * 1e6 / (at.trak.mdia.mdhd.timescale || timescale)),
          duration: Math.round(a.duration * 1e6 / (at.trak.mdia.mdhd.timescale || timescale)),
          data: a.data
        }), { decoderConfig: { codec: at.codec, description: audioDesc } });
      }
      if (i % 10 === 0) onProgress(5 + 85 * i / samples.length, 'Transcoding ' + dims.width + 'x' + dims.height + ' @ ' + state.fps + ' fps...');
    }
    await decoder.flush();
    await encoder.flush();
    if (fatal) throw fatal;
    muxer.finalize();
    const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
    return { blob, ext: 'mp4', note: note || `${dims.width}x${dims.height} · ${wantHevc ? 'H.265/HEVC' : 'H.264/AVC'}` };
  }

  /* ---------- Video export: MediaRecorder fallback ---------- */
  function pickRecorderMime(hevc) {
    const candidates = hevc
      ? ['video/mp4;codecs=hvc1', 'video/mp4;codecs=hev1', 'video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm']
      : ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    if (typeof MediaRecorder === 'undefined') return '';
    return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  }
  async function exportVideoFallback(file, dims, onProgress) {
    const mime = pickRecorderMime(state.codec === 'hevc');
    if (!mime) throw new Error('No browser video encoder available');
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.src = url; video.muted = true; video.playsInline = true; video.preload = 'auto';
    try {
      await new Promise((resolve, reject) => {
        video.onloadeddata = resolve;
        video.onerror = () => reject(new Error('Could not load video'));
      });
      const canvas = document.createElement('canvas');
      canvas.width = dims.width; canvas.height = dims.height;
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(state.fps);
      const rec = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: bitrateFor(dims.width, dims.height, state.fps, false)
      });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const stopped = new Promise((r) => rec.onstop = r);
      rec.start();
      await video.play();
      const slot = 1000 / state.fps;
      let last = -Infinity;
      await new Promise((resolve) => {
        const step = (ts) => {
          if (video.ended || video.error) return resolve();
          if (ts - last >= slot - 2) {
            ctx.drawImage(video, 0, 0, dims.width, dims.height);
            last = ts;
          }
          onProgress(5 + 90 * (video.currentTime / (video.duration || 1)), 'Re-encoding (real-time fallback)...');
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
        video.onended = resolve;
      });
      rec.stop();
      await stopped;
      const ext = mime.includes('mp4') ? 'mp4' : 'webm';
      return {
        blob: new Blob(chunks, { type: mime.split(';')[0] }),
        ext,
        note: `${dims.width}x${dims.height} · real-time fallback`
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /* ---------- Orchestration ---------- */
  async function runExport() {
    if (!state.file || !state.meta || state.busy) {
      toast(!state.file ? '>>> choose file <<<< first' : 'Export in progress');
      return;
    }
    state.busy = true;
    el.btnExport.disabled = true;
    el.btnDownload.disabled = true;
    setProgress(2, 'Preparing...');
    const onProgress = (p, label) => setProgress(p, label);
    try {
      let result;
      if (state.kind === 'photo') {
        result = await exportPhoto(state.file, onProgress);
      } else {
        const dims = targetDims(state.meta, state.quality);
        if (state.file.size <= MAX_WEBCODECS_BYTES) {
          try {
            result = await exportVideoWebCodecs(state.file, dims, onProgress);
          } catch (e) {
            console.warn('WebCodecs export failed, falling back:', e);
            result = await exportVideoFallback(state.file, dims, onProgress);
            result.note = 'Fallback: ' + result.note;
          }
        } else {
          result = await exportVideoFallback(state.file, dims, onProgress);
          result.note = 'Large file · ' + result.note;
        }
      }
      const base = sanitizeName(el.outputName.value);
      state.outputName = base;
      persistConfig();
      state.exportedBlob = result.blob;
      state.exportedName = `@${base}.${result.ext}`;
      state.exportedNote = result.note;
      el.btnDownload.disabled = false;
      if (window.xzbUsed) window.xzbUsed();
      setProgress(100, '100%');
      setStatus(`Exported ${state.exportedName} — ${result.note}`);
      toast('Export ready — ' + state.exportedName);
    } catch (err) {
      console.error(err);
      setProgress(null);
      setStatus('Export failed: ' + err.message);
      toast('Export failed: ' + err.message);
    } finally {
      state.busy = false;
      el.btnExport.disabled = false;
    }
  }

  function downloadExport() {
    if (!state.exportedBlob) { toast('>>>>>> export <<<<< first'); return; }
    const url = URL.createObjectURL(state.exportedBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = state.exportedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    setStatus('Downloaded ' + state.exportedName + ' — ' + state.exportedNote);
  }

  /* ---------- Events ---------- */
  el.btnChoose.addEventListener('click', () => el.fileInput.click());
  el.fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) selectFile(e.target.files[0]);
    e.target.value = '';
  });
  el.btnConfig.addEventListener('click', () => el.configInput.click());
  el.configInput.addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) {
      parseConfigText(await f.text());
      persistConfig();
      rebuildChips();
      toast('Loaded config: ' + f.name);
    }
    e.target.value = '';
  });
  el.btnClear.addEventListener('click', () => {
    state.file = null; state.kind = null; state.meta = null;
    state.exportedBlob = null; state.exportedName = null;
    el.filePill.hidden = true; el.btnDownload.disabled = true;
    setProgress(null);
    ['infoQuality', 'infoFps', 'infoPath', 'infoDate', 'infoCodec'].forEach((k) => setInfo(el[k], '—'));
    rebuildChips();
    setStatus('Ready — choose file');
  });
  el.btnSaveConfig.addEventListener('click', () => {
    state.outputName = sanitizeName(el.outputName.value);
    persistConfig();
    rebuildChips();
    const text = [
      '# ' + CONFIG_NAME + ' | Xzb - fazk',
      'config name file= @' + state.outputName + '.mp4',
      'quality= ' + state.quality,
      'frame rate= ' + state.fps,
      'codec= ' + (state.codec === 'hevc' ? 'H.265/HEVC' : 'H.264/AVC'),
      'image format= ' + state.imageFormat
    ].join('\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url; a.download = CONFIG_NAME;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast('Saved ' + CONFIG_NAME);
  });
  el.outputName.addEventListener('input', () => {
    state.outputName = sanitizeName(el.outputName.value);
    persistConfig();
  });
  el.btnExport.addEventListener('click', runExport);
  el.btnDownload.addEventListener('click', downloadExport);

  ['dragenter', 'dragover'].forEach((ev) => el.dropZone.addEventListener(ev, (e) => {
    e.preventDefault(); el.dropZone.classList.add('drag-over');
  }));
  ['dragleave', 'drop'].forEach((ev) => el.dropZone.addEventListener(ev, (e) => {
    e.preventDefault(); el.dropZone.classList.remove('drag-over');
  }));
  el.dropZone.addEventListener('drop', (e) => {
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) selectFile(f);
  });

  restoreConfig();
})();
