/* Upload preparation runs locally in the editor. The public player never loads this module.
 * Video module: Mediabunny 1.65.2, MPL 2.0. Source and licence:
 * https://registry.npmjs.org/mediabunny/-/mediabunny-1.65.2.tgz
 */
(() => {
  'use strict';

  const MiB = 1024 * 1024;
  const stem = file => file.name.replace(/\.[^.]+$/, '') || 'media';
  const movieError = 'Could not prepare this video. Try a current desktop browser or export an H.264 MP4 with AAC for sound.';
  class MediaError extends Error {}

  function encode(canvas, quality) {
    if (canvas.convertToBlob) return canvas.convertToBlob({type:'image/webp', quality});
    return new Promise((resolve, reject) => canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('Image export failed.')), 'image/webp', quality
    ));
  }

  function imageFile(blob, name) {
    const ext = {'image/webp':'webp', 'image/png':'png', 'image/jpeg':'jpg'}[blob.type];
    if (!ext || !blob.size) throw new MediaError('Could not export this image. Try a JPG, PNG or WebP.');
    return new File([blob], name + '.' + ext, {type:blob.type});
  }

  // Never flatten animated artwork to a single frame. Look before the first PNG image chunk.
  async function preserveAnimation(file) {
    const bytes = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    const tag = offset => String.fromCharCode(...bytes.subarray(offset, offset + 4));
    if (tag(0).startsWith('GIF')) return true;
    if (tag(8) === 'WEBP') return tag(12) === 'VP8X' && !!(bytes[20] & 2);
    if (tag(4) === 'ftyp') return String.fromCharCode(...bytes).includes('avis');
    if (tag(1) !== 'PNG\r') return false;
    let offset = 8;
    for (let i = 0; i < 128 && offset + 8 <= file.size; i++) {
      const chunk = new DataView(await file.slice(offset, offset + 8).arrayBuffer());
      const name = chunk.getUint32(4);
      if (name === 0x6163544c) return true; // acTL
      if (name === 0x49444154) return false; // IDAT
      offset += 12 + chunk.getUint32(0);
    }
    return true;
  }

  async function photo(file, role) {
    const edge = role === 'cover' ? 1600 : role === 'loop' ? 960 : 2560;
    const limit = (role === 'loop' ? 2 : 4) * MiB;
    if (await preserveAnimation(file)) {
      if (file.size > (role === 'loop' ? 2 : 8) * MiB) {
        throw new MediaError('This animation is too large. Use an MP4 to create a lightweight loop.');
      }
      return {file};
    }
    if (file.size > 64 * MiB) throw new MediaError('Export an image below 64 MiB first.');
    const bitmap = await createImageBitmap(file);
    try {
      const {width, height} = bitmap;
      const scale = Math.min(1, edge / Math.max(width, height));
      if (scale === 1 && file.size <= 400 * 1024) return {file};
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d', {alpha:true});
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let result = await encode(canvas, .88);
      if (result.size > limit) result = await encode(canvas, .76);
      if (scale === 1 && result.size >= file.size && file.size <= limit) return {file};
      if (result.size > limit) throw new MediaError('This image is still too large. Export a smaller WebP or JPG.');
      return {file:imageFile(result, stem(file))};
    } finally { bitmap.close(); }
  }

  function plan({width, height, duration, fps, size, codec, audioRate = 0}, loop) {
    const long = Math.max(width, height), short = Math.min(width, height);
    const scale = Math.min(1, (loop ? 720 : 1920) / long, (loop ? 720 : 1080) / short);
    const even = n => Math.max(2, Math.round(n * scale / 2) * 2);
    const w = even(width), h = even(height);
    const limit = (loop ? 2 : 96) * MiB;
    const maxFps = loop ? 24 : 30;
    const target = loop ? 1200000 : Math.min(5000000, Math.max(1000000, w * h * 2.5));
    const budget = limit * 8 * .88 / (loop ? Math.min(duration, 6) : duration);
    const bitrate = Math.floor(Math.min(target, budget - (loop ? 0 : audioRate)));
    const transcode = !/^avc[13]\.(42|4d|64)[0-9a-f]{4}$/i.test(codec) || scale < 1 || fps > maxFps + .1 ||
      size > limit || size * 8 / duration > target * 1.25 || (loop && duration > 6);
    if (transcode && bitrate < 600000) {
      throw new MediaError('This film is too long to compress well. Use a web export under 96 MiB or a hosted video link.');
    }
    const video = {codec:'avc'};
    if (transcode) {
      Object.assign(video, {width:w, height:h, fit:'contain', bitrate, forceTranscode:true, keyFrameInterval:2});
      if (fps > maxFps + .1) video.frameRate = maxFps;
    }
    return {video, limit};
  }

  function open(m, file) {
    return new m.Input({formats:[m.MP4, m.QTFF, m.WEBM, m.MATROSKA], source:new m.BlobSource(file)});
  }

  // Compare track end timestamps (computeDuration) with the intended movie and edit timeline.
  async function verifyEdits(file, videoSeconds, audioSeconds = 0) {
    const fail = () => { throw new MediaError('Export the finished timeline as a new MP4 first. Hidden edits could reappear.'); };
    const tracks = [];
    let scale, movie, fragmented = false, remaining = 2048;
    async function scan(from, end, parent, track) {
      for (let pos = from; pos < end;) {
        if (--remaining < 0 || end - pos < 8) fail();
        const bytes = await file.slice(pos, Math.min(pos + 64, end)).arrayBuffer();
        const header = new DataView(bytes);
        const size = header.getUint32(0);
        if (!pos && size === 0x1a45dfa3) return false; // WebM or Matroska
        const type = String.fromCharCode(...new Uint8Array(bytes, 4, 4));
        const head = size === 1 ? 16 : 8;
        const next = size === 0 ? end : pos + (head === 16 ? Number(header.getBigUint64(8)) : size);
        if (next < pos + head || next > end) fail();
        const d = new DataView(bytes, head, Math.min(next - pos, bytes.byteLength) - head);
        if (!parent && type === 'moov') {
          await scan(pos + head, next, type);
          return true;
        }
        if (parent === 'moov' && type === 'mvex') fragmented = true;
        if (parent === 'moov' && type === 'trak') {
          const item = {};
          await scan(pos + head, next, type, item);
          tracks.push(item);
        } else if (parent === 'trak' && (type === 'mdia' || type === 'edts')) {
          await scan(pos + head, next, type, track);
        } else if (parent === 'mdia' && type === 'hdlr') {
          track.kind = d.getUint32(8);
        } else if ((parent === 'moov' && type === 'mvhd') || (parent === 'trak' && type === 'tkhd') ||
                   (parent === 'edts' && type === 'elst')) {
          const v = d.getUint8(0);
          if (v > 1) fail();
          const uint = i => v ? Number(d.getBigUint64(i)) : d.getUint32(i);
          if (type === 'mvhd') {
            if (movie !== undefined) fail();
            scale = d.getUint32(v ? 20 : 12);
            movie = uint(v ? 24 : 16);
          } else if (type === 'tkhd') {
            track.length = uint(v ? 28 : 20);
          } else {
            // A single normal-speed edit, optionally preceded by an empty delay.
            const count = d.getUint32(4), n = v ? 8 : 4;
            if (!count || count > 2 || track.edit !== undefined) fail();
            track.edit = 0;
            for (let j = 0, i = 8; j < count; j++, i += 2 * n + 4) {
              const time = v ? Number(d.getBigInt64(i + n)) : d.getInt32(i + n);
              if ((j < count - 1 ? time !== -1 : time < 0) || d.getInt32(i + 2 * n) !== 65536) fail();
              track.edit += uint(i);
            }
          }
        }
        pos = next;
      }
      if (!parent) fail();
    }
    try {
      if (!await scan(0, file.size)) return;
      if (!scale || (!movie && !fragmented)) fail();
      const check = (ticks, seconds) => {
        if (!ticks || !Number.isFinite(seconds) || Math.abs(ticks / scale - seconds) > .15) fail();
      };
      if (movie) check(movie, Math.max(videoSeconds, audioSeconds));
      for (const {kind, length, edit = length} of tracks) {
        if (!edit && fragmented) continue;
        if (kind === 0x76696465) check(edit, videoSeconds); // vide
        if (kind === 0x736f756e) check(edit, audioSeconds); // soun
      }
    } catch { fail(); }
  }

  async function inspect(input) {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new MediaError('Choose a file with a video track.');
    const audio = await input.getPrimaryAudioTrack();
    const width = await video.getDisplayWidth(), height = await video.getDisplayHeight();
    const first = await video.getFirstTimestamp();
    const start = Math.max(0, first);
    const end = await video.computeDuration();
    const duration = end - start;
    const audioStart = audio ? await audio.getFirstTimestamp() : 0;
    const audioEnd = audio ? await audio.computeDuration() : 0;
    const audioSeconds = audioEnd - Math.max(0, audioStart);
    if (audio && (!Number.isFinite(audioSeconds) || audioSeconds <= 0)) {
      throw new MediaError('This soundtrack is empty or damaged. Export the film again.');
    }
    if (!Number.isFinite(duration) || duration <= 0 || !width || !height || width * height > 36000000) {
      throw new MediaError('Check the length and dimensions of this video.');
    }
    return {video, audio, width, height, first, start, end, duration, audioSeconds, audioStart, audioEnd, hasAudio:!!audio};
  }

  async function poster({video, width, height, start, duration}, m, file) {
    try {
      const sink = new m.CanvasSink(video, {width:Math.max(1, Math.round(width * Math.min(1, 1280 / Math.max(width,height))))});
      const frame = await sink.getCanvas(start + Math.min(.5, duration * .15));
      if (frame) {
        const blob = await encode(frame.canvas, .83);
        if (blob.size <= MiB) return imageFile(blob, stem(file) + '-poster');
      }
    } catch { /* A poster is optional when a browser can remux but cannot decode the video. */ }
  }

  async function movie(file, loop, report) {
    const m = await import('./mediabunny-1.65.2.js');
    const input = open(m, file);
    let result;
    try {
      const original = await inspect(input);
      const {video, audio, duration} = original;
      await verifyEdits(file, original.end, original.audioEnd);
      const fps = (await video.computePacketStats(120)).averagePacketRate;
      // Reserve space for the actual soundtrack. Copy AAC where possible to avoid
      // extra encoding and to keep sound on browsers without an AAC encoder.
      let audioRate = 0, audioOptions = {discard:true};
      if (audio && !loop) {
        const copy = original.audioStart >= -.1 && await audio.getCodec() === 'aac';
        audioRate = copy ? (await audio.computePacketStats(240)).averageBitrate : 160000;
        if (!Number.isFinite(audioRate)) audioRate = 192000;
        audioOptions = copy ? {codec:'aac'} : {codec:'aac', bitrate:audioRate, numberOfChannels:2};
      }
      // A leading edit must never copy the keyframe from before the cut.
      const codec = original.first < -.01 ? null : await video.getCodecParameterString();
      const options = plan({...original, size:file.size, codec, audioRate, fps}, loop);
      const target = new m.BufferTarget();
      const output = new m.Output({format:new m.Mp4OutputFormat({fastStart:'in-memory'}), target});
      const conversion = await m.Conversion.init({
        input, output, tracks:'primary', tags:{}, showWarnings:false,
        video:options.video,
        audio:audioOptions,
        trim:loop && duration > 6 ? {end:original.start + 6} : undefined
      });
      if (!conversion.isValid || !conversion.utilizedTracks.includes(video) ||
          (!loop && audio && !conversion.utilizedTracks.includes(audio))) {
        throw new MediaError(movieError);
      }
      conversion.onProgress = fraction => report((loop ? 'Making silent loop' : 'Preparing film') +
        ' · ' + Math.round(fraction * 100) + '%');
      await conversion.execute();
      if (!target.buffer?.byteLength || target.buffer.byteLength > options.limit) {
        throw new MediaError(loop ? 'Export a smaller clip under 2 MiB.' : 'Export a smaller film under 96 MiB or use a hosted link.');
      }
      const name = loop ? stem(file).replace(/-loop$/i, '') + '-loop' : stem(file);
      const copy = new File([target.buffer], name + '.mp4', {type:'video/mp4'});
      result = open(m, copy);
      const check = await inspect(result);
      const expected = loop ? Math.min(6, duration) : duration;
      if (Math.abs(check.duration - expected) > .15 || check.hasAudio !== (!loop && !!audio) ||
          (!loop && Math.abs(check.audioSeconds - original.audioSeconds) > .15) ||
          Math.max(check.width, check.height) > (loop ? 720 : 1920) ||
          Math.min(check.width, check.height) > (loop ? 720 : 1080)) {
        throw new MediaError('Video verification failed. Export an H.264 MP4 and try again.');
      }
      const meta = {width:check.width, height:check.height, duration:check.duration, hasAudio:check.hasAudio, loop};
      return {file:copy, meta, poster:loop ? undefined : await poster(check, m, file)};
    } finally {
      result?.dispose();
      input.dispose();
    }
  }

  async function prepare(file, role = 'film', report = () => {}) {
    if (!file?.size || file.size > 1024 * MiB) throw new MediaError('Choose a non-empty file up to 1 GiB.');
    const video = /\.(mp4|m4v|mov|webm)$/i.test(file.name);
    report(video ? 'Checking video…' : 'Preparing image…');
    try {
      return video ? await movie(file, role === 'loop', report) : await photo(file, role);
    } catch (error) {
      if (error instanceof MediaError) throw error;
      throw new MediaError(video ? movieError : 'Could not prepare this image. Try a JPG, PNG or WebP.', {cause:error});
    }
  }

  globalThis.PortfolioMedia = {prepare, plan};
})();
