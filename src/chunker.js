const CHUNK_SIZE = 800;
const CHUNK_OVERLAP = 100;


function findLastMatch(str, regex, minIndex, maxIndex, afterMatch = false) {
  let last = -1;
  let match;
  while ((match = regex.exec(str)) !== null) {
    const pos = afterMatch ? match.index + match[0].length : match.index;
    if (pos >= minIndex && pos <= maxIndex) {
      last = pos;
    }
  }
  return last;
}

function findBreakPoint(text, start, maxEnd) {
  const maxLen = maxEnd - start;
  const minBreak = Math.floor(CHUNK_SIZE * 0.4);
  const paraWindow = text.slice(start, Math.min(text.length, maxEnd + 20));
  const paraPos = findLastMatch(paraWindow, /\n[ \t]*\n/g, minBreak, maxLen);
  if (paraPos !== -1) return start + paraPos;
  const sentenceWindow = text.slice(start, Math.min(text.length, maxEnd + 1));
  const sentencePos = findLastMatch(sentenceWindow, /[.!?](?=\s)/g, minBreak, maxLen, true);
  if (sentencePos !== -1) return start + sentencePos;
  if (/\s/.test(text[maxEnd])) {
    return maxEnd;
  }
  const window = text.slice(start, maxEnd);
  const spacePos = findLastMatch(window, /\s/g, 1, maxLen);
  if (spacePos !== -1 && text.slice(start, start + spacePos).trim().length > 0) {
    return start + spacePos;
  }
  return maxEnd;
}


function findNextStart(text, start, end, overlap) {
  const rawNext = end - overlap;
  if (rawNext <= start) return end;
  if (/\s/.test(text[rawNext - 1])) {
    return rawNext;
  }
  let cursor = rawNext;
  while (cursor < end && !/\s/.test(text[cursor])) {
    cursor++;
  }
  if (cursor < end) {
    while (cursor < end && /\s/.test(text[cursor])) {
      cursor++;
    }
    return cursor < end ? cursor : end;
  }
  const hasSpaceInChunk = /\s/.test(text.slice(start, end));
  return hasSpaceInChunk ? end : rawNext;
}


function chunkText(text) {
  if (typeof text !== 'string') return [];
  const clean = text.replace(/\r\n/g, '\n').replace(/\0/g, '').trim();
  if (!clean) return [];
  if (clean.length <= CHUNK_SIZE) return [clean];
  const chunks = [];
  let start = 0;
  while (start < clean.length) {
    while (start < clean.length && /\s/.test(clean[start])) {
      start++;
    }
    if (start >= clean.length) break;
    const maxEnd = start + CHUNK_SIZE;
    if (maxEnd >= clean.length) {
      const lastChunk = clean.slice(start).trim();
      if (lastChunk) chunks.push(lastChunk);
      break;
    }
    const end = findBreakPoint(clean, start, maxEnd);
    const chunk = clean.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= clean.length) break;
    const nextStart = findNextStart(clean, start, end, CHUNK_OVERLAP);
    start = nextStart > start ? nextStart : end;
  }
  return chunks;
}


module.exports = { chunkText, CHUNK_SIZE, CHUNK_OVERLAP };