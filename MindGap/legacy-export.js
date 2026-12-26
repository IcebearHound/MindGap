/* Offline one-way transfer. Do not open storage or collect anything on page load. */
(() => {
  'use strict';
  const maxPayload = 1536 * 1024 * 1024;
  const maxIndex = 48 * 1024 * 1024;
  const encoder = new TextEncoder();

  async function build(state, read, progress = () => {}) {
    const snapshot = structuredClone(state);
    delete snapshot.profile.model;
    const names = new Map();
    for (const lesson of snapshot.lessons) {
      const timeline = window.MGLecture.align(lesson.slides, lesson.cues, {
        duration: lesson.duration,
        anchors: lesson.anchors,
      });
      lesson.pageStarts = timeline.map((page) => page.start);
      for (const file of lesson.files) names.set(file.id, file.name);
      if (lesson.audio && lesson.audio !== 'demo' && !names.has(lesson.audio))
        names.set(lesson.audio, '课堂录音');
      // v1 stores photos on notes rather than in the lesson's attachment list.
      for (const note of lesson.notes) {
        note.legacyPage = Math.max(0, window.MGLecture.pageAt(timeline, note.time));
        if (note.file && !names.has(note.file)) names.set(note.file, '');
      }
    }

    const attachments = [];
    const bodies = [];
    let bytes = 0;
    for (const [id, name] of names) {
      progress(attachments.length, names.size);
      const blob = await read(id);
      if (!(blob instanceof Blob)) {
        throw Error('未找到“' + (name || '课堂照片') + '”的原件。请先确认旧版资料完整，尚未导出。');
      }
      bytes += blob.size;
      if (bytes > maxPayload) throw Error('原件总量超过 1.5 GiB，无法一次迁移。请保留旧版数据。');
      attachments.push({ id, name: name || blob.name || '课堂照片', size: blob.size, type: blob.type });
      bodies.push(blob);
    }
    const index = encoder.encode(JSON.stringify({ state: snapshot, attachments }));
    if (index.byteLength > maxIndex) throw Error('记录目录超过 48 MiB，无法导出。请保留旧版数据。');
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, index.byteLength, true);
    progress(names.size, names.size);
    // Blob parts are concatenated by the browser. Large recordings stay binary.
    return new Blob(['MINDGAP/LEGACY/1\n', length, index, ...bodies], { type: 'application/octet-stream' });
  }

  window.MGLegacy = Object.freeze({ build });
})();
